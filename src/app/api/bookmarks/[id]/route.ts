import { z } from "zod";
import { notFound, ok, parseJson, route } from "@/lib/api";
import { db } from "@/lib/db";
import { sanitizeText } from "@/lib/sanitize";

type P = { id: string };

async function owned(userId: string, id: string) {
  if (!z.string().uuid().safeParse(id).success) throw notFound("Bookmark");
  const b = await db.bookmark.findFirst({ where: { id, userId } });
  if (!b) throw notFound("Bookmark");
  return b;
}

const patchSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
});

export const PATCH = route<P>(async (req, { user, params }) => {
  await owned(user.id, params.id);
  const body = await parseJson(req, patchSchema);
  const updated = await db.bookmark.update({
    where: { id: params.id },
    data: {
      ...(body.title !== undefined && { title: sanitizeText(body.title, 200) }),
      ...(body.description !== undefined && {
        description: body.description ? sanitizeText(body.description, 2000) : null,
      }),
    },
  });
  return ok(updated);
});

export const DELETE = route<P>(async (_req, { user, params }) => {
  // Idempotent: deleting an already-deleted bookmark (e.g. offline replay) succeeds.
  if (z.string().uuid().safeParse(params.id).success) {
    await db.bookmark.deleteMany({ where: { id: params.id, userId: user.id } });
  }
  return ok({ deleted: true });
});
