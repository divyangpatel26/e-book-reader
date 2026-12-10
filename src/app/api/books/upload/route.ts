import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after } from "next/server";
import { ApiError, ok, route } from "@/lib/api";
import { db } from "@/lib/db";
import { maxUploadBytes } from "@/lib/env";
import { processBook } from "@/lib/pdf/process";
import { hasPdfSignature, validateUploadMeta } from "@/lib/pdf/validate";
import { safeFileName, titleFromFileName } from "@/lib/sanitize";
import { bookCardSelect, serializeBook } from "@/lib/server/books";
import { storage, storageKeys } from "@/lib/storage";

/**
 * POST /api/books/upload
 * Body: the raw PDF bytes (streamed, never buffered whole in memory).
 * Headers: Content-Type: application/pdf, X-File-Name: <uri-encoded name>
 */
export const POST = route(
  async (req, { user }) => {
    const fileName = safeFileName(decodeURIComponent(req.headers.get("x-file-name") ?? "book.pdf"));
    const contentType = (req.headers.get("content-type") ?? "").split(";")[0].trim();
    const declared = Number(req.headers.get("content-length") ?? 0);

    const metaError = validateUploadMeta({ name: fileName, size: declared || 1, type: contentType }, maxUploadBytes);
    if (metaError) throw new ApiError(metaError.code === "too_large" ? 413 : 415, metaError.code, metaError.message);
    if (!req.body) throw new ApiError(400, "empty", "No file received.");

    const dir = await mkdtemp(path.join(os.tmpdir(), "folio-upload-"));
    const tmpPath = path.join(dir, "upload.pdf");
    let keepTemp = false;

    try {
      // Stream to disk while hashing, enforcing size and the %PDF- signature.
      const hash = createHash("sha256");
      const out = createWriteStream(tmpPath);
      let size = 0;
      let head = new Uint8Array(0);
      const reader = req.body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > maxUploadBytes) {
            throw new ApiError(413, "too_large", `File exceeds the ${Math.round(maxUploadBytes / 1048576)} MB limit.`);
          }
          if (head.length < 1024) {
            const merged = new Uint8Array(head.length + value.length);
            merged.set(head);
            merged.set(value, head.length);
            head = merged.slice(0, 1024);
            if (head.length >= 8 && size >= 1024 && !hasPdfSignature(head)) {
              throw new ApiError(415, "not_pdf", "This file is not a valid PDF.");
            }
          }
          hash.update(value);
          if (!out.write(value)) await new Promise<void>((r) => out.once("drain", () => r()));
        }
      } finally {
        await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())));
      }
      if (size === 0) throw new ApiError(400, "empty", "The file is empty.");
      if (!hasPdfSignature(head)) throw new ApiError(415, "not_pdf", "This file is not a valid PDF.");

      const fileHash = hash.digest("hex");
      const existing = await db.book.findUnique({
        where: { userId_fileHash: { userId: user.id, fileHash } },
        select: { id: true, title: true },
      });
      if (existing) {
        throw new ApiError(409, "duplicate", `"${existing.title}" is already in your library.`, { bookId: existing.id });
      }

      const bookId = randomUUID();
      const storageKey = storageKeys.original(user.id, bookId);
      await storage().putFile(storageKey, tmpPath, "application/pdf");

      const book = await db.book.create({
        data: {
          id: bookId,
          userId: user.id,
          title: titleFromFileName(fileName),
          fileName,
          storageKey,
          fileSize: size,
          fileHash,
          processingStatus: "PENDING",
          processingStep: "Queued",
        },
        select: bookCardSelect,
      });

      keepTemp = true;
      after(async () => {
        await processBook(bookId, tmpPath);
        await rm(dir, { recursive: true, force: true });
      });

      return ok(serializeBook(book), { status: 201 });
    } finally {
      if (!keepTemp) await rm(dir, { recursive: true, force: true });
    }
  },
  { rateLimit: 30 },
);
