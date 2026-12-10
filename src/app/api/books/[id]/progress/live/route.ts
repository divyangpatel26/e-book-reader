import { errorResponse, ok, route } from "@/lib/api";
import { getOwnedBook } from "@/lib/server/books";
import { progressLiveQuery, realtime, realtimeUrl } from "@/lib/server/realtime";

/**
 * POST /api/books/:id/progress/live — returns a sealed (encrypted, ~60 s) Neon Realtime
 * live query over the caller's own progress row, plus the Realtime URL. The client
 * re-calls this to renew. 404 when Realtime isn't configured (feature degrades gracefully).
 */
export const POST = route<{ id: string }>(
  async (_req, { user, params }) => {
    const rt = realtime();
    if (!rt) return errorResponse(404, "realtime_disabled", "Realtime is not configured");
    await getOwnedBook(user.id, params.id); // ownership check before sealing
    const sealed = await rt.seal({ query: progressLiveQuery(user.id, params.id) });
    return ok({ sealed, url: realtimeUrl() });
  },
  { rateLimit: 240 },
);
