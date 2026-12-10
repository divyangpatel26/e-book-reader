import { z } from "zod";
import { ok, parseJson, route } from "@/lib/api";
import { db } from "@/lib/db";
import { getOwnedBook } from "@/lib/server/books";

const schema = z.object({
  id: z.string().uuid(),
  bookId: z.string().uuid(),
  deviceType: z.enum(["desktop", "tablet", "mobile"]).default("desktop"),
  sessionStart: z.string().datetime({ offset: true }).optional(),
});

/** POST /api/sessions — start (idempotently) a reading session when a book is opened. */
export const POST = route(async (req, { user }) => {
  const body = await parseJson(req, schema);
  const book = await getOwnedBook(user.id, body.bookId);
  const start = body.sessionStart ? new Date(Math.min(Date.parse(body.sessionStart), Date.now())) : new Date();
  const existing = await db.readingSession.findFirst({ where: { id: body.id, userId: user.id } });
  const session =
    existing ??
    (await db.readingSession.create({
      data: { id: body.id, userId: user.id, bookId: book.id, deviceType: body.deviceType, sessionStart: start, sessionEnd: start },
    }));
  await db.book.update({ where: { id: book.id }, data: { lastOpenedAt: new Date() } });
  return ok(session, { status: existing ? 200 : 201 });
});
