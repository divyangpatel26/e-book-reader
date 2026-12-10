import { z } from "zod";
import { ApiError, parseQuery, route } from "@/lib/api";
import { db } from "@/lib/db";
import { getOwnedBook } from "@/lib/server/books";
import { annotatedCopy, toMarkdown, toPdf, toText, type ExportBook } from "@/lib/server/export";
import { storage } from "@/lib/storage";

const query = z.object({
  format: z.enum(["md", "txt", "pdf", "annotated"]),
  bookId: z.string().uuid().optional(),
});

function attachment(name: string) {
  return `attachment; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/**
 * GET /api/export?format=md|txt|pdf[&bookId=] — highlights, notes and bookmarks.
 * GET /api/export?format=annotated&bookId= — a copy of the PDF with highlights drawn in.
 */
export const GET = route(
  async (req, { user }) => {
    const q = parseQuery(req, query);

    if (q.format === "annotated") {
      if (!q.bookId) throw new ApiError(400, "bad_request", "bookId is required");
      const book = await getOwnedBook(user.id, q.bookId);
      const obj = await storage().get(book.storageKey);
      if (!obj) throw new ApiError(404, "not_found", "Original file missing");
      const original = new Uint8Array(await new Response(obj.body).arrayBuffer());
      const highlights = await db.highlight.findMany({ where: { userId: user.id, bookId: book.id } });
      try {
        const pdf = await annotatedCopy(original, highlights);
        return new Response(new Uint8Array(pdf), {
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": attachment(book.fileName.replace(/\.pdf$/i, "") + " (annotated).pdf"),
          },
        });
      } catch {
        throw new ApiError(422, "unsupported", "This PDF can't be re-saved with annotations (it may be encrypted).");
      }
    }

    if (q.bookId) await getOwnedBook(user.id, q.bookId);
    const books = await db.book.findMany({
      where: {
        userId: user.id,
        ...(q.bookId ? { id: q.bookId } : { OR: [{ highlights: { some: {} } }, { notes: { some: {} } }, { bookmarks: { some: {} } }] }),
      },
      orderBy: { title: "asc" },
      select: {
        title: true,
        author: true,
        highlights: { include: { notes: true }, orderBy: { pageNumber: "asc" } },
        notes: { where: { highlightId: null }, orderBy: { pageNumber: "asc" } },
        bookmarks: { orderBy: { pageNumber: "asc" } },
      },
    });
    const data: ExportBook[] = books;
    const base = q.bookId && books[0] ? `${books[0].title} — notes` : "folio-highlights-notes";

    if (q.format === "md") {
      return new Response(toMarkdown(data), {
        headers: { "Content-Type": "text/markdown; charset=utf-8", "Content-Disposition": attachment(`${base}.md`) },
      });
    }
    if (q.format === "txt") {
      return new Response(toText(data), {
        headers: { "Content-Type": "text/plain; charset=utf-8", "Content-Disposition": attachment(`${base}.txt`) },
      });
    }
    const pdf = await toPdf(data);
    return new Response(new Uint8Array(pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": attachment(`${base}.pdf`) },
    });
  },
  { rateLimit: 20 },
);
