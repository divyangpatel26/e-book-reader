import { z } from "zod";
import { ok, parseJson, route } from "@/lib/api";
import { db } from "@/lib/db";
import { sanitizeText } from "@/lib/sanitize";
import { bookCardSelect, getOwnedBook, serializeBook } from "@/lib/server/books";
import { deleteBookFiles } from "@/lib/storage/cleanup";

type P = { id: string };

/** GET /api/books/:id — book details incl. reader layout data (page sizes, TOC). */
export const GET = route<P>(async (_req, { user, params }) => {
  await getOwnedBook(user.id, params.id);
  const b = await db.book.findUniqueOrThrow({
    where: { id: params.id },
    select: {
      ...bookCardSelect,
      progress: { ...bookCardSelect.progress, where: { userId: user.id } },
      pageSizes: true,
      toc: true,
      language: true,
      _count: { select: { bookmarks: true, highlights: true, notes: true } },
    },
  });
  const sessions = await db.readingSession.aggregate({
    where: { userId: user.id, bookId: params.id },
    _sum: { activeDurationSeconds: true },
  });
  return ok({
    ...serializeBook(b),
    language: b.language,
    pageSizes: b.pageSizes as [number, number][] | null,
    toc: b.toc,
    counts: b._count,
    totalReadingSeconds: sessions._sum.activeDurationSeconds ?? 0,
  });
});

const patchSchema = z
  .object({
    title: z.string().trim().min(1).max(300),
    author: z.string().trim().max(200).nullable(),
    description: z.string().trim().max(5000).nullable(),
    category: z.string().trim().max(80).nullable(),
    tags: z.array(z.string().trim().toLowerCase().min(1).max(40)).max(30),
    isFavorite: z.boolean(),
    isArchived: z.boolean(),
    readingStatus: z.enum(["NOT_STARTED", "READING", "COMPLETED"]),
  })
  .partial();

/** PATCH /api/books/:id — rename, edit metadata, favorite, archive, mark status. */
export const PATCH = route<P>(async (req, { user, params }) => {
  await getOwnedBook(user.id, params.id);
  const body = await parseJson(req, patchSchema);
  const data = {
    ...body,
    ...(body.title !== undefined && { title: sanitizeText(body.title, 300) }),
    ...(body.author !== undefined && { author: body.author ? sanitizeText(body.author, 200) : null }),
    ...(body.tags && { tags: [...new Set(body.tags.map((t) => sanitizeText(t, 40)).filter(Boolean))] }),
  };
  const b = await db.book.update({
    where: { id: params.id },
    data,
    select: { ...bookCardSelect, progress: { ...bookCardSelect.progress, where: { userId: user.id } } },
  });
  if (body.readingStatus === "COMPLETED") {
    await db.readingProgress.updateMany({
      where: { userId: user.id, bookId: params.id, completedAt: null },
      data: { completedAt: new Date() },
    });
  }
  return ok(serializeBook(b));
});

/** DELETE /api/books/:id — removes the record (cascades annotations) and stored files. */
export const DELETE = route<P>(async (_req, { user, params }) => {
  await getOwnedBook(user.id, params.id);
  await db.book.delete({ where: { id: params.id } });
  await deleteBookFiles(user.id, params.id).catch((e) => console.error("[delete] storage cleanup failed", e));
  return ok({ deleted: true });
});
