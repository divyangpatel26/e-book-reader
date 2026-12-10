import { z } from "zod";
import { notFound, ok, parseJson, route } from "@/lib/api";
import { db } from "@/lib/db";

type P = { id: string };

export const PATCH = route<P>(async (req, { user, params }) => {
  if (!z.string().uuid().safeParse(params.id).success) throw notFound("Note");
  const note = await db.note.findFirst({ where: { id: params.id, userId: user.id } });
  if (!note) throw notFound("Note");
  const { content } = await parseJson(req, z.object({ content: z.string().trim().min(1).max(10_000) }));
  return ok(await db.note.update({ where: { id: note.id }, data: { content } }));
});

export const DELETE = route<P>(async (_req, { user, params }) => {
  if (z.string().uuid().safeParse(params.id).success) {
    await db.note.deleteMany({ where: { id: params.id, userId: user.id } });
  }
  return ok({ deleted: true });
});
