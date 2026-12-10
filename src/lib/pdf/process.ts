import "server-only";
import { createHash } from "node:crypto";
import { readFile, unlink, writeFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { db } from "../db";
import { env } from "../env";
import { sanitizePageText, sanitizeText } from "../sanitize";
import { storage, storageKeys } from "../storage";

type PdfjsModule = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
type PDFDocumentProxy = Awaited<ReturnType<PdfjsModule["getDocument"]>["promise"]>;

export interface TocItem {
  title: string;
  page: number | null;
  children: TocItem[];
}

const pdfjsAssets = path.join(process.cwd(), "node_modules", "pdfjs-dist");

async function loadPdfjs(): Promise<PdfjsModule> {
  return import("pdfjs-dist/legacy/build/pdf.mjs");
}

export async function openPdf(data: Uint8Array) {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({
    data,
    disableFontFace: true,
    useSystemFonts: false,
    stopAtErrors: false,
    standardFontDataUrl: path.join(pdfjsAssets, "standard_fonts") + path.sep,
    cMapUrl: path.join(pdfjsAssets, "cmaps") + path.sep,
    cMapPacked: true,
    wasmUrl: path.join(pdfjsAssets, "wasm") + path.sep,
    iccUrl: path.join(pdfjsAssets, "iccs") + path.sep,
  });
  return { task, doc: await task.promise };
}

async function setStep(bookId: string, step: string) {
  await db.book.update({ where: { id: bookId }, data: { processingStep: step } });
}

/**
 * Full processing pipeline for an uploaded PDF (steps 3–10 of the upload workflow).
 * `localPath` is a temp copy of the original; it is deleted when processing ends.
 */
export async function processBook(bookId: string, localPath: string, { deleteLocal = true } = {}) {
  let doc: PDFDocumentProxy | null = null;
  let task: { destroy(): Promise<void> } | null = null;
  try {
    await db.book.update({
      where: { id: bookId },
      data: { processingStatus: "PROCESSING", processingStep: "Reading PDF", processingError: null },
    });
    const book = await db.book.findUniqueOrThrow({ where: { id: bookId } });
    const data = new Uint8Array(await readFile(localPath));

    try {
      const opened = await openPdf(data);
      doc = opened.doc;
      task = opened.task;
    } catch (e) {
      const name = (e as { name?: string }).name;
      if (name === "PasswordException") {
        throw new UserFacingError("This PDF is password-protected. Remove the password and upload it again.");
      }
      throw new UserFacingError("This file could not be read as a PDF. It may be damaged.");
    }

    if (doc.numPages > env.MAX_PDF_PAGES) {
      throw new UserFacingError(`This PDF has ${doc.numPages} pages; the limit is ${env.MAX_PDF_PAGES}.`);
    }

    // 3. Metadata
    await setStep(bookId, "Extracting metadata");
    const meta = await doc.getMetadata().catch(() => null);
    const info = (meta?.info ?? {}) as Record<string, unknown>;
    const metaTitle = sanitizeText(info.Title, 300);
    const metaAuthor = sanitizeText(info.Author, 200);
    const metaSubject = sanitizeText(info.Subject, 2000);
    const metaLang = sanitizeText(info.Language, 20);

    // 4 + 6. Page sizes and text, page by page (bounded memory for huge books)
    const pageSizes: [number, number][] = [];
    let textChars = 0;
    let batch: { bookId: string; pageNumber: number; text: string }[] = [];
    await db.bookPage.deleteMany({ where: { bookId } });
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const vp = page.getViewport({ scale: 1 });
      pageSizes.push([Math.round(vp.width * 100) / 100, Math.round(vp.height * 100) / 100]);
      let text = "";
      try {
        const tc = await page.getTextContent();
        for (const item of tc.items) {
          if ("str" in item) {
            text += item.str;
            if (item.hasEOL) text += "\n";
            else if (item.str && !item.str.endsWith(" ")) text += " ";
          }
        }
      } catch {
        text = "";
      }
      text = sanitizePageText(text).trim();
      textChars += text.length;
      batch.push({ bookId, pageNumber: i, text });
      page.cleanup();
      if (batch.length >= 50 || i === doc.numPages) {
        await db.bookPage.createMany({ data: batch });
        batch = [];
        await setStep(bookId, `Extracting text (${i}/${doc.numPages})`);
      }
    }

    // 7. Table of contents
    await setStep(bookId, "Reading table of contents");
    const toc = await extractToc(doc).catch(() => [] as TocItem[]);

    // 5. Cover thumbnail
    await setStep(bookId, "Generating cover");
    let coverImageKey: string | null = null;
    try {
      const jpeg = await renderPageJpeg(doc, 1, 480);
      coverImageKey = storageKeys.cover(book.userId, bookId);
      await storage().putBuffer(coverImageKey, jpeg, "image/jpeg");
    } catch (e) {
      console.warn("[process] cover generation failed", e);
    }

    // 8–10. Finalize the book record; it now appears as readable in the library
    await db.book.update({
      where: { id: bookId },
      data: {
        title: metaTitle && !looksLikeJunkTitle(metaTitle) ? metaTitle : book.title,
        author: metaAuthor || book.author,
        description: metaSubject || book.description,
        language: metaLang || null,
        totalPages: doc.numPages,
        pageSizes,
        toc: toc as unknown as object,
        hasTextLayer: textChars > doc.numPages * 20,
        coverImageKey,
        processingStatus: "READY",
        processingStep: null,
        processingError: null,
      },
    });
  } catch (e) {
    console.error(`[process] book ${bookId} failed`, e);
    await db.book
      .update({
        where: { id: bookId },
        data: {
          processingStatus: "FAILED",
          processingStep: null,
          processingError: e instanceof UserFacingError ? e.message : "Processing failed. Try again.",
        },
      })
      .catch(() => undefined);
  } finally {
    await task?.destroy().catch(() => undefined);
    if (deleteLocal) await unlink(localPath).catch(() => undefined);
  }
}

/**
 * Processes from the stored original: used for retries, crash recovery and
 * presigned (direct-to-storage) uploads. For direct uploads the real content
 * hash is computed here, enforcing duplicate detection server-side.
 */
export async function reprocessBook(bookId: string) {
  const book = await db.book.findUniqueOrThrow({ where: { id: bookId } });
  const obj = await storage().get(book.storageKey);
  if (!obj) {
    await db.book.update({ where: { id: bookId }, data: { processingStatus: "FAILED", processingError: "The uploaded file is missing. Please upload it again." } });
    return;
  }
  const dir = await mkdtemp(path.join(os.tmpdir(), "folio-"));
  try {
    const tmp = path.join(dir, "book.pdf");
    const buf = Buffer.from(await new Response(obj.body).arrayBuffer());
    if (book.fileHash.startsWith("pending:")) {
      const fileHash = createHash("sha256").update(buf).digest("hex");
      const dup = await db.book.findFirst({ where: { userId: book.userId, fileHash, NOT: { id: bookId } }, select: { title: true } });
      if (dup) {
        await storage().delete(book.storageKey).catch(() => undefined);
        await db.book.update({ where: { id: bookId }, data: { processingStatus: "FAILED", processingError: `Duplicate: "${dup.title}" is already in your library.` } });
        return;
      }
      await db.book.update({ where: { id: bookId }, data: { fileHash, fileSize: buf.length } });
    }
    await writeFile(tmp, buf);
    await processBook(bookId, tmp);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export class UserFacingError extends Error {}

function looksLikeJunkTitle(t: string) {
  return /^(untitled|microsoft word|document\d*|\s*)$/i.test(t) || /\.(docx?|pdf|tex)$/i.test(t);
}

async function extractToc(doc: PDFDocumentProxy): Promise<TocItem[]> {
  const outline = await doc.getOutline();
  if (!outline) return [];
  let count = 0;
  const resolve = async (items: typeof outline, depth: number): Promise<TocItem[]> => {
    const out: TocItem[] = [];
    for (const item of items) {
      if (++count > 2000 || depth > 6) break;
      let page: number | null = null;
      try {
        let dest = item.dest;
        if (typeof dest === "string") dest = await doc.getDestination(dest);
        if (Array.isArray(dest) && dest[0]) {
          const ref = dest[0];
          page = typeof ref === "number" ? ref + 1 : (await doc.getPageIndex(ref as { num: number; gen: number })) + 1;
        }
      } catch {
        page = null;
      }
      out.push({
        title: sanitizeText(item.title, 300) || "Untitled section",
        page,
        children: item.items?.length ? await resolve(item.items, depth + 1) : [],
      });
    }
    return out;
  };
  return resolve(outline, 0);
}

export async function renderPageJpeg(doc: PDFDocumentProxy, pageNumber: number, targetWidth: number) {
  const { createCanvas } = await import("@napi-rs/canvas");
  const page = await doc.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: targetWidth / base.width });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport }).promise;
  page.cleanup();
  return canvas.toBuffer("image/jpeg", 82);
}
