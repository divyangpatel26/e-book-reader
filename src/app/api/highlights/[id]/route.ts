import { z } from "zod";
import { notFound, ok, parseJson, route } from "@/lib/api";
import { db } from "@/lib/db";
import { HIGHLIGHT_COLORS, highlightInclude } from "@/lib/server/annotations";

type P = { id: string };

const patchSchema = z.object({ highlightColor: z.enum(HIGHLIGHT_COLORS) });

export const PATCH = route<P>(async (req, { user, params }) => {
  if (!z.string().uuid().safeParse(params.id).success) throw notFound("Highlight");
  const h = await db.highlight.findFirst({ where: { id: params.id, userId: user.id } });
  if (!h) throw notFound("Highlight");
  const body = await parseJson(req, patchSchema);
  const updated = await db.highlight.update({ where: { id: h.id }, data: body, include: highlightInclude });
  return ok(updated);
});

export const DELETE = route<P>(async (_req, { user, params }) => {
  if (z.string().uuid().safeParse(params.id).success) {
    await db.highlight.deleteMany({ where: { id: params.id, userId: user.id } });
  }
  return ok({ deleted: true });
});
