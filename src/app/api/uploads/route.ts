import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ApiError, ok, parseJson, route } from "@/lib/api";
import { db } from "@/lib/db";
import { maxUploadBytes, uploadMode } from "@/lib/env";
import { validateUploadMeta } from "@/lib/pdf/validate";
import { safeFileName, titleFromFileName } from "@/lib/sanitize";
import { storage, storageKeys } from "@/lib/storage";

/** GET /api/uploads — how the client should upload ("stream" via the app, or "presigned" direct to storage). */
export const GET = route(async () => ok({ mode: uploadMode, maxBytes: maxUploadBytes }));

const schema = z.object({
  fileName: z.string().min(1).max(300),
  size: z.number().int().positive(),
  contentType: z.string().max(100).default("application/pdf"),
  /** advisory SHA-256 from the client for early duplicate detection; re-verified server-side */
  hash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
});

/**
 * POST /api/uploads — step 1 of a direct-to-storage upload: validates, reserves
 * a book record and returns a short-lived presigned PUT URL for the private bucket.
 * Step 2: browser PUTs the bytes. Step 3: POST /api/books/:id/complete.
 */
export const POST = route(
  async (req, { user }) => {
    if (uploadMode === "stream" || (uploadMode === "presigned" && !storage().presignUpload)) {
      throw new ApiError(400, "unsupported", "Direct uploads are not enabled; use POST /api/books/upload.");
    }
    const body = await parseJson(req, schema);
    const fileName = safeFileName(body.fileName);
    const invalid = validateUploadMeta({ name: fileName, size: body.size, type: body.contentType }, maxUploadBytes);
    if (invalid) throw new ApiError(invalid.code === "too_large" ? 413 : 415, invalid.code, invalid.message);
    if (body.hash) {
      const dup = await db.book.findUnique({ where: { userId_fileHash: { userId: user.id, fileHash: body.hash } }, select: { id: true, title: true } });
      if (dup) throw new ApiError(409, "duplicate", `"${dup.title}" is already in your library.`, { bookId: dup.id });
    }
    const bookId = randomUUID();
    const storageKey = storageKeys.original(user.id, bookId);
    await db.book.create({
      data: {
        id: bookId,
        userId: user.id,
        title: titleFromFileName(fileName),
        fileName,
        storageKey,
        fileSize: body.size,
        fileHash: `pending:${bookId}`,
        processingStatus: "PENDING",
        processingStep: "Awaiting upload",
      },
    });
    if (uploadMode === "blob") {
      // The browser uploads with @vercel/blob's uploadPresigned(), authorized by /api/uploads/blob.
      return ok({ bookId, pathname: storageKey, mode: "blob" }, { status: 201 });
    }
    const url = await storage().presignUpload!(storageKey, { contentType: "application/pdf", contentLength: body.size, expiresInSeconds: 30 * 60 });
    return ok({ bookId, url, headers: { "Content-Type": "application/pdf" }, mode: "presigned" }, { status: 201 });
  },
  { rateLimit: 30 },
);
