import { z } from "zod";
import { ok, parseQuery, route } from "@/lib/api";
import { db } from "@/lib/db";
import { getOwnedBook } from "@/lib/server/books";

/** GET /api/books/:id/text?from=1&to=20 — extracted page text for reflowable reading mode. */
export const GET = route<{ id: string }>(async (req, { user, params }) => {
  const book = await getOwnedBook(user.id, params.id);
  const q = parseQuery(
    req,
    z.object({ from: z.coerce.number().int().min(1).default(1), to: z.coerce.number().int().min(1).optional() }),
  );
  const to = Math.min(q.to ?? q.from + 19, q.from + 49, book.totalPages);
  const pages = await db.bookPage.findMany({
    where: { bookId: book.id, pageNumber: { gte: q.from, lte: to } },
    orderBy: { pageNumber: "asc" },
    select: { pageNumber: true, text: true },
  });
  return ok({ pages, totalPages: book.totalPages, hasTextLayer: book.hasTextLayer });
});
