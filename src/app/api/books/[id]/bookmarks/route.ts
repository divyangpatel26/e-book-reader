import { z } from "zod";
import { ok, parseJson, route } from "@/lib/api";
import { db } from "@/lib/db";
import { sanitizeText } from "@/lib/sanitize";
import { getOwnedBook } from "@/lib/server/books";

type P = { id: string };

export const GET = route<P>(async (_req, { user, params }) => {
  await getOwnedBook(user.id, params.id);
  const items = await db.bookmark.findMany({
    where: { userId: user.id, bookId: params.id },
    orderBy: [{ pageNumber: "asc" }, { createdAt: "asc" }],
  });
  return ok(items);
});

const createSchema = z.object({
  id: z.string().uuid().optional(), // client-generated id makes offline replays idempotent
  pageNumber: z.number().int().min(1),
  normalizedPosition: z.number().min(0).max(1).default(0),
  title: z.string().trim().max(200).optional(),
  description: z.string().trim().max(2000).nullish(),
});

export const POST = route<P>(async (req, { user, params }) => {
  const book = await getOwnedBook(user.id, params.id);
  const body = await parseJson(req, createSchema);
  const page = Math.min(body.pageNumber, Math.max(book.totalPages, 1));
  const data = {
    userId: user.id,
    bookId: book.id,
    pageNumber: page,
    normalizedPosition: body.normalizedPosition,
    title: sanitizeText(body.title || `Page ${page}`, 200),
    description: body.description ? sanitizeText(body.description, 2000) : null,
  };
  const bookmark = body.id
    ? await db.bookmark.upsert({ where: { id: body.id, userId: user.id }, create: { id: body.id, ...data }, update: {} })
    : await db.bookmark.create({ data });
  return ok(bookmark, { status: 201 });
});
