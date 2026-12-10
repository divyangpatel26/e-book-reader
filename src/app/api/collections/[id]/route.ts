import { z } from "zod";
import { ApiError, notFound, ok, parseJson, route } from "@/lib/api";
import { db } from "@/lib/db";
import { sanitizeText } from "@/lib/sanitize";
import { COLLECTION_COLORS, COLLECTION_ICONS } from "@/lib/collections";

type P = { id: string };

async function owned(userId: string, id: string) {
  if (!z.string().uuid().safeParse(id).success) throw notFound("Collection");
  const c = await db.collection.findFirst({ where: { id, userId } });
  if (!c) throw notFound("Collection");
  return c;
}

export const GET = route<P>(async (_req, { user, params }) => {
  const c = await owned(user.id, params.id);
  const count = await db.collectionBook.count({ where: { collectionId: c.id } });
  return ok({ ...c, bookCount: count });
});

const patchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  color: z.enum(COLLECTION_COLORS).optional(),
  icon: z.enum(COLLECTION_ICONS).optional(),
});

export const PATCH = route<P>(async (req, { user, params }) => {
  await owned(user.id, params.id);
  const body = await parseJson(req, patchSchema);
  try {
    const c = await db.collection.update({
      where: { id: params.id },
      data: {
        ...body,
        ...(body.name && { name: sanitizeText(body.name, 80) }),
        ...(body.description !== undefined && { description: body.description ? sanitizeText(body.description, 500) : null }),
      },
    });
    return ok(c);
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") throw new ApiError(409, "duplicate", "A collection with that name already exists.");
    throw e;
  }
});

/** Deleting a collection never deletes its books. */
export const DELETE = route<P>(async (_req, { user, params }) => {
  await owned(user.id, params.id);
  await db.collection.delete({ where: { id: params.id } });
  return ok({ deleted: true });
});
