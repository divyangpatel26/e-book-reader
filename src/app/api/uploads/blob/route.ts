import { handleUploadPresigned, type HandleUploadPresignedBody } from "@vercel/blob/client";
import { issueSignedToken } from "@vercel/blob";
import { z } from "zod";
import { ApiError, route } from "@/lib/api";
import { db } from "@/lib/db";
import { maxUploadBytes, uploadMode } from "@/lib/env";

/**
 * POST /api/uploads/blob — issues a short-lived, single-pathname "put" token so the
 * browser can upload a reserved book straight into the private Vercel Blob store
 * (bypassing the 4.5 MB function request limit). Only the signed-in owner of a
 * reservation created by POST /api/uploads gets a token, and only for its pathname.
 */
export const POST = route(
  async (req, { user }) => {
    if (uploadMode !== "blob") throw new ApiError(400, "unsupported", "Vercel Blob uploads are not enabled.");
    const body = (await req.json()) as HandleUploadPresignedBody;
    const result = await handleUploadPresigned({
      body,
      request: req,
      getSignedToken: async (pathname, clientPayload) => {
        const bookId = z.string().uuid().safeParse(clientPayload);
        if (!bookId.success) throw new ApiError(400, "bad_request", "Missing upload reservation");
        const book = await db.book.findFirst({ where: { id: bookId.data, userId: user.id, processingStep: "Awaiting upload" } });
        if (!book || book.storageKey !== pathname) throw new ApiError(403, "forbidden", "Upload not allowed for this path");
        const validUntil = Date.now() + 30 * 60_000;
        const token = await issueSignedToken({
          pathname,
          operations: ["put"],
          allowedContentTypes: ["application/pdf"],
          maximumSizeInBytes: maxUploadBytes,
          validUntil,
        });
        return { token, urlOptions: { allowOverwrite: true, addRandomSuffix: false, validUntil, allowedContentTypes: ["application/pdf"], maximumSizeInBytes: maxUploadBytes } };
      },
    });
    // The Blob client SDK expects the raw result (not our { data } envelope).
    return Response.json(result);
  },
  { rateLimit: 60 },
);
