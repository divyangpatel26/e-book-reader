import { z } from "zod";
import { ok, parseQuery, route } from "@/lib/api";
import { db } from "@/lib/db";

/** GET /api/highlights — highlights + notes across the library (optionally one book / color / text query). */
export const GET = route(async (req, { user }) => {
  const q = parseQuery(
    req,
    z.object({
      bookId: z.string().uuid().optional(),
      color: z.enum(["YELLOW", "GREEN", "BLUE", "PINK", "ORANGE", "PURPLE"]).optional(),
      q: z.string().max(200).optional(),
    }),
  );
  const [highlights, notes] = await Promise.all([
    db.highlight.findMany({
      where: {
        userId: user.id,
        ...(q.bookId && { bookId: q.bookId }),
        ...(q.color && { highlightColor: q.color }),
        ...(q.q && {
          OR: [
            { highlightedText: { contains: q.q, mode: "insensitive" as const } },
            { notes: { some: { content: { contains: q.q, mode: "insensitive" as const } } } },
          ],
        }),
      },
      orderBy: { createdAt: "desc" },
      take: 2000,
      include: { notes: { orderBy: { createdAt: "asc" } }, book: { select: { id: true, title: true, author: true } } },
    }),
    // Page notes (not attached to a highlight)
    q.color
      ? Promise.resolve([])
      : db.note.findMany({
          where: {
            userId: user.id,
            highlightId: null,
            ...(q.bookId && { bookId: q.bookId }),
            ...(q.q && { content: { contains: q.q, mode: "insensitive" as const } }),
          },
          orderBy: { createdAt: "desc" },
          take: 2000,
          include: { book: { select: { id: true, title: true, author: true } } },
        }),
  ]);
  return ok({ highlights, notes });
});
