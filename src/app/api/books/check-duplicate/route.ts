import { z } from "zod";
import { ok, parseQuery, route } from "@/lib/api";
import { db } from "@/lib/db";

/** GET /api/books/check-duplicate?hash=<sha256> — lets the client skip uploading a file it already has. */
export const GET = route(async (req, { user }) => {
  const { hash } = parseQuery(req, z.object({ hash: z.string().regex(/^[a-f0-9]{64}$/) }));
  const book = await db.book.findUnique({
    where: { userId_fileHash: { userId: user.id, fileHash: hash } },
    select: { id: true, title: true },
  });
  return ok({ duplicate: Boolean(book), book });
});
