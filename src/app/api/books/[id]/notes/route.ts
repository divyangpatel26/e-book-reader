import { z } from "zod";
import { badRequest, ok, parseJson, route } from "@/lib/api";
import { db } from "@/lib/db";
import { getOwnedBook } from "@/lib/server/books";

type P = { id: string };

export const GET = route<P>(async (_req, { user, params }) => {
  await getOwnedBook(user.id, params.id);
  const notes = await db.note.findMany({
    where: { userId: user.id, bookId: params.id },
    orderBy: [{ pageNumber: "asc" }, { createdAt: "asc" }],
  });
  return ok(notes);
});

const schema = z.object({
  id: z.string().uuid().optional(),
  pageNumber: z.number().int().min(1),
  content: z.string().trim().min(1).max(10_000),
  highlightId: z.string().uuid().nullish(),
});

/** POST /api/books/:id/notes — a note on a page, or attached to one of the user's highlights. */
export const POST = route<P>(async (req, { user, params }) => {
  const book = await getOwnedBook(user.id, params.id);
  const body = await parseJson(req, schema);
  if (body.highlightId) {
    const h = await db.highlight.findFirst({ where: { id: body.highlightId, userId: user.id, bookId: book.id } });
    if (!h) throw badRequest("Unknown highlight");
  }
  if (body.id) {
    const existing = await db.note.findFirst({ where: { id: body.id, userId: user.id } });
    if (existing) return ok(existing, { status: 201 });
  }
  const note = await db.note.create({
    data: {
      ...(body.id && { id: body.id }),
      userId: user.id,
      bookId: book.id,
      highlightId: body.highlightId ?? null,
      pageNumber: Math.min(body.pageNumber, Math.max(book.totalPages, 1)),
      content: body.content,
    },
  });
  return ok(note, { status: 201 });
});
