import { after } from "next/server";
import { ApiError, ok, route } from "@/lib/api";
import { db } from "@/lib/db";
import { maxUploadBytes } from "@/lib/env";
import { reprocessBook } from "@/lib/pdf/process";
import { hasPdfSignature } from "@/lib/pdf/validate";
import { bookCardSelect, getOwnedBook, serializeBook } from "@/lib/server/books";
import { storage } from "@/lib/storage";

/**
 * POST /api/books/:id/complete — step 3 of a direct upload. Verifies the object
 * actually landed in storage with the declared size and a PDF signature, then
 * queues processing (which also computes the real content hash).
 */
export const POST = route<{ id: string }>(
  async (_req, { user, params }) => {
    const book = await getOwnedBook(user.id, params.id);
    if (book.processingStep !== "Awaiting upload") throw new ApiError(409, "already_completed", "This upload was already completed.");
    const s = storage();
    const size = await s.size(book.storageKey);
    if (size === null) throw new ApiError(400, "missing", "The file hasn't finished uploading.");
    const reject = async (status: number, code: string, message: string) => {
      await s.delete(book.storageKey).catch(() => undefined);
      await db.book.delete({ where: { id: book.id } });
      throw new ApiError(status, code, message);
    };
    if (size > maxUploadBytes) await reject(413, "too_large", "File exceeds the upload limit.");
    const head = await s.get(book.storageKey, { start: 0, end: Math.min(1023, size - 1) });
    const bytes = head ? new Uint8Array(await new Response(head.body).arrayBuffer()) : new Uint8Array();
    if (!hasPdfSignature(bytes)) await reject(415, "not_pdf", "This file is not a valid PDF.");

    const updated = await db.book.update({
      where: { id: book.id },
      data: { fileSize: size, processingStep: "Queued" },
      select: bookCardSelect,
    });
    after(() => reprocessBook(book.id).catch((e) => console.error("[complete] processing failed", e)));
    return ok(serializeBook(updated));
  },
  { rateLimit: 30 },
);
