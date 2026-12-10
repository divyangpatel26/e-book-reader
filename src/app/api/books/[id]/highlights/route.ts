import { ok, parseJson, route } from "@/lib/api";
import { db } from "@/lib/db";
import { sanitizePageText } from "@/lib/sanitize";
import { highlightCreateSchema, highlightInclude } from "@/lib/server/annotations";
import { getOwnedBook } from "@/lib/server/books";

type P = { id: string };

export const GET = route<P>(async (_req, { user, params }) => {
  await getOwnedBook(user.id, params.id);
  const items = await db.highlight.findMany({
    where: { userId: user.id, bookId: params.id },
    orderBy: [{ pageNumber: "asc" }, { createdAt: "asc" }],
    include: highlightInclude,
  });
  return ok(items);
});

export const POST = route<P>(async (req, { user, params }) => {
  const book = await getOwnedBook(user.id, params.id);
  const body = await parseJson(req, highlightCreateSchema);
  const data = {
    userId: user.id,
    bookId: book.id,
    pageNumber: Math.min(body.pageNumber, Math.max(book.totalPages, 1)),
    highlightedText: sanitizePageText(body.highlightedText, 10_000).trim(),
    highlightColor: body.highlightColor,
    positionData: body.positionData,
  };
  const highlight = await db.$transaction(async (tx) => {
    const existing = body.id ? await tx.highlight.findFirst({ where: { id: body.id, userId: user.id } }) : null;
    if (existing) return existing; // idempotent offline replay
    const h = await tx.highlight.create({ data: body.id ? { id: body.id, ...data } : data });
    if (body.note) {
      await tx.note.create({
        data: { userId: user.id, bookId: book.id, highlightId: h.id, pageNumber: h.pageNumber, content: body.note },
      });
    }
    return h;
  });
  const full = await db.highlight.findUniqueOrThrow({ where: { id: highlight.id }, include: highlightInclude });
  return ok(full, { status: 201 });
});
