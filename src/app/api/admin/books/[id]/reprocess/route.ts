import { after } from "next/server";
import { z } from "zod";
import { notFound, ok, route } from "@/lib/api";
import { db } from "@/lib/db";
import { reprocessBook } from "@/lib/pdf/process";

/** POST /api/admin/books/:id/reprocess — retry processing for any user's book. */
export const POST = route<{ id: string }>(
  async (_req, { params }) => {
    if (!z.string().uuid().safeParse(params.id).success) throw notFound("Book");
    const book = await db.book.findUnique({ where: { id: params.id }, select: { id: true } });
    if (!book) throw notFound("Book");
    await db.book.update({ where: { id: book.id }, data: { processingStatus: "PENDING", processingStep: "Queued", processingError: null } });
    after(() => reprocessBook(book.id).catch((e) => console.error("[admin reprocess]", e)));
    return ok({ queued: true });
  },
  { admin: true, rateLimit: 30 },
);
