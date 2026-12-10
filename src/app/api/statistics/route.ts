import { z } from "zod";
import { ok, parseQuery, route } from "@/lib/api";
import { getStatistics } from "@/lib/server/statistics";
import { isValidTimeZone } from "@/lib/stats";

/** GET /api/statistics?tz=Europe/London — reading analytics bucketed in the user's timezone. */
export const GET = route(async (req, { user }) => {
  const { tz } = parseQuery(req, z.object({ tz: z.string().max(64).default("UTC") }));
  return ok(await getStatistics(user.id, isValidTimeZone(tz) ? tz : "UTC"));
});
