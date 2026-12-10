import { ok, route } from "@/lib/api";
import { assertReady, getOwnedBook } from "@/lib/server/books";
import { storage } from "@/lib/storage";

const TTL_SECONDS = 2 * 60 * 60;

/** GET /api/books/:id/file — short-lived signed URL for the original PDF (supports HTTP range requests). */
export const GET = route<{ id: string }>(async (_req, { user, params }) => {
  const book = await getOwnedBook(user.id, params.id);
  assertReady(book);
  const url = await storage().signedUrl(book.storageKey, {
    expiresInSeconds: TTL_SECONDS,
    contentType: "application/pdf",
    fileName: book.fileName,
  });
  return ok({ url, expiresAt: new Date(Date.now() + TTL_SECONDS * 1000), size: book.fileSize });
});
