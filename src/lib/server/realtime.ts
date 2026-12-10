import "server-only";
import { createRealtime, rawSql } from "@neon/realtime/server";

/**
 * Neon Realtime: live SQL subscriptions. Used so an open reader learns the moment
 * another device moves ahead in the same book (no polling).
 * Disabled (null) when NEON_REALTIME_SECRET/NEON_REALTIME_URL aren't configured.
 */
let instance: ReturnType<typeof createRealtime> | null | undefined;

function databaseName() {
  try {
    return new URL(process.env.DATABASE_URL ?? "").pathname.replace(/^\//, "") || "neondb";
  } catch {
    return "neondb";
  }
}

export function realtime() {
  if (instance !== undefined) return instance;
  const secret = process.env.NEON_REALTIME_SECRET;
  instance = secret && process.env.NEON_REALTIME_URL ? createRealtime({ secret, db: databaseName() }) : null;
  return instance;
}

export const realtimeUrl = () => process.env.NEON_REALTIME_URL ?? null;

/** Row shape delivered to the browser (snake_case = column names). */
export interface LiveProgressRow {
  id: string;
  current_page: number;
  normalized_scroll_position: number;
  reading_mode: string;
  version: number;
  device_id: string | null;
  last_read_at: Date;
}

/**
 * The signed-in user's progress row for one book. Authorization lives in the query
 * itself (user_id is baked in from the session before sealing), per Neon guidance.
 */
export function progressLiveQuery(userId: string, bookId: string) {
  return rawSql<LiveProgressRow>(
    `SELECT id, current_page, normalized_scroll_position, reading_mode, version, device_id, last_read_at
     FROM reading_progress WHERE user_id = $1 AND book_id = $2::uuid`,
    [userId, bookId],
  );
}
