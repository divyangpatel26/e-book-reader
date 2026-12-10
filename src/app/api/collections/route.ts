import { z } from "zod";
import { ApiError, ok, parseJson, route } from "@/lib/api";
import { db } from "@/lib/db";
import { sanitizeText } from "@/lib/sanitize";
import { COLLECTION_COLORS, COLLECTION_ICONS } from "@/lib/collections";

export const GET = route(async (_req, { user }) => {
  const cols = await db.collection.findMany({
    where: { userId: user.id },
    orderBy: { name: "asc" },
    include: {
      _count: { select: { books: true } },
      books: {
        take: 4,
        orderBy: { addedAt: "desc" },
        select: { book: { select: { id: true, coverImageKey: true, updatedAt: true } } },
      },
    },
  });
  return ok(
    cols.map(({ books, _count, ...c }) => ({
      ...c,
      bookCount: _count.books,
      covers: books
        .filter((b) => b.book.coverImageKey)
        .map((b) => `/api/books/${b.book.id}/cover?v=${b.book.updatedAt.getTime()}`),
    })),
  );
});

const collectionSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).nullish(),
  color: z.enum(COLLECTION_COLORS).default("slate"),
  icon: z.enum(COLLECTION_ICONS).default("folder"),
});

export const POST = route(async (req, { user }) => {
  const body = await parseJson(req, collectionSchema);
  try {
    const col = await db.collection.create({
      data: {
        userId: user.id,
        name: sanitizeText(body.name, 80),
        description: body.description ? sanitizeText(body.description, 500) : null,
        color: body.color,
        icon: body.icon,
      },
    });
    return ok({ ...col, bookCount: 0, covers: [] }, { status: 201 });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") throw new ApiError(409, "duplicate", "A collection with that name already exists.");
    throw e;
  }
});
