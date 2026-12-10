import { z } from "zod";
import { notFound, ok, parseJson, route } from "@/lib/api";
import { db } from "@/lib/db";

type P = { id: string };

async function owned(userId: string, id: string) {
  if (!z.string().uuid().safeParse(id).success) throw notFound("Goal");
  const g = await db.readingGoal.findFirst({ where: { id, userId } });
  if (!g) throw notFound("Goal");
  return g;
}

const patchSchema = z.object({
  targetValue: z.number().int().min(1).max(100_000).optional(),
  status: z.enum(["ACTIVE", "COMPLETED", "ARCHIVED"]).optional(),
  endDate: z.string().datetime({ offset: true }).nullable().optional(),
});

export const PATCH = route<P>(async (req, { user, params }) => {
  await owned(user.id, params.id);
  const body = await parseJson(req, patchSchema);
  const goal = await db.readingGoal.update({
    where: { id: params.id },
    data: {
      ...body,
      ...(body.endDate !== undefined && { endDate: body.endDate ? new Date(body.endDate) : null }),
    },
  });
  return ok(goal);
});

export const DELETE = route<P>(async (_req, { user, params }) => {
  await owned(user.id, params.id);
  await db.readingGoal.delete({ where: { id: params.id } });
  return ok({ deleted: true });
});
