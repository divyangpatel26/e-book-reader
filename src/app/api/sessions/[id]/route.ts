import { z } from "zod";
import { notFound, ok, parseJson, route } from "@/lib/api";
import { db } from "@/lib/db";

const schema = z.object({
  /** Absolute totals for the session, so repeated heartbeats are idempotent. */
  activeDurationSeconds: z.number().int().min(0).max(24 * 3600),
  pagesVisited: z.array(z.number().int().min(1)).max(10_000),
});

/** PATCH /api/sessions/:id — heartbeat with active (not idle, visible) reading time and pages actually read. */
async function heartbeat(req: Request, { user, params }: { user: { id: string }; params: { id: string } }) {
  if (!z.string().uuid().safeParse(params.id).success) throw notFound("Session");
  const s = await db.readingSession.findFirst({ where: { id: params.id, userId: user.id } });
  if (!s) throw notFound("Session");
  const body = await parseJson(req, schema);
  const now = new Date();
  // Active time can never exceed wall-clock time since the session started.
  const maxSeconds = Math.ceil((now.getTime() - s.sessionStart.getTime()) / 1000) + 5;
  const duration = Math.max(s.activeDurationSeconds, Math.min(body.activeDurationSeconds, maxSeconds));
  const pages = [...new Set([...s.pagesVisited, ...body.pagesVisited])].sort((a, b) => a - b);
  const updated = await db.readingSession.update({
    where: { id: s.id },
    data: { activeDurationSeconds: duration, pagesVisited: pages, sessionEnd: now },
  });
  return ok({ id: updated.id, activeDurationSeconds: updated.activeDurationSeconds, pagesRead: pages.length });
}

export const PATCH = route<{ id: string }>(heartbeat, { rateLimit: 300 });
// POST alias so navigator.sendBeacon can deliver the final heartbeat on unload.
export const POST = route<{ id: string }>(heartbeat, { rateLimit: 300 });
