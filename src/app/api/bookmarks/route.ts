import { ok, route } from "@/lib/api";
import { db } from "@/lib/db";

/** GET /api/bookmarks — every manual bookmark across the library. */
export const GET = route(async (_req, { user }) => {
  const items = await db.bookmark.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 1000,
    include: { book: { select: { id: true, title: true, author: true, coverImageKey: true, updatedAt: true, totalPages: true } } },
  });
  return ok(
    items.map(({ book, ...b }) => ({
      ...b,
      book: {
        id: book.id,
        title: book.title,
        author: book.author,
        totalPages: book.totalPages,
        coverUrl: book.coverImageKey ? `/api/books/${book.id}/cover?v=${book.updatedAt.getTime()}` : null,
      },
    })),
  );
});
