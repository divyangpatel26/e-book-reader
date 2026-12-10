import { after } from "next/server";
import { ApiError, ok, route } from "@/lib/api";
import { db } from "@/lib/db";
import { reprocessBook } from "@/lib/pdf/process";
import { getOwnedBook } from "@/lib/server/books";

/** POST /api/books/:id/reprocess — retry processing for a failed (or stuck) upload. */
export const POST = route<{ id: string }>(
  async (_req, { user, params }) => {
    const book = await getOwnedBook(user.id, params.id);
    if (book.processingStatus === "PROCESSING" && Date.now() - book.updatedAt.getTime() < 5 * 60_000) {
      throw new ApiError(409, "busy", "This book is already being processed.");
    }
    await db.book.update({
      where: { id: book.id },
      data: { processingStatus: "PENDING", processingStep: "Queued", processingError: null },
    });
    after(() => reprocessBook(book.id).catch((e) => console.error("[reprocess]", e)));
    return ok({ queued: true });
  },
  { rateLimit: 10 },
);
