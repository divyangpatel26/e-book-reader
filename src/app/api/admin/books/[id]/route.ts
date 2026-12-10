import { z } from "zod";
import { notFound, ok, route } from "@/lib/api";
import { db } from "@/lib/db";
import { deleteBookFiles } from "@/lib/storage/cleanup";

/** DELETE /api/admin/books/:id — remove any user's book (record, annotations, files). */
export const DELETE = route<{ id: string }>(
  async (_req, { params }) => {
    if (!z.string().uuid().safeParse(params.id).success) throw notFound("Book");
    const book = await db.book.findUnique({ where: { id: params.id }, select: { id: true, userId: true } });
    if (!book) throw notFound("Book");
    await db.book.delete({ where: { id: book.id } });
    await deleteBookFiles(book.userId, book.id).catch((e) => console.error("[admin] file cleanup failed", e));
    return ok({ deleted: true });
  },
  { admin: true, rateLimit: 60 },
);
