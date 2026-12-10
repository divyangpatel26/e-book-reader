/**
 * Reading-progress model shared by client and server.
 *
 * A position is (page, offset) where offset ∈ [0,1) is how far down the page the
 * top of the viewport is. It is independent of zoom, screen size and reading mode,
 * so a position saved on a phone restores correctly on a 4K monitor.
 *
 * Concurrency: each server record has a monotonically increasing `version`.
 * Clients send the version their change was based on (`baseVersion`) and the
 * time the position was actually reached (`clientUpdatedAt`). A write is a
 * fast-forward only if nobody else wrote in between; otherwise it is a conflict,
 * so an old offline session can never silently overwrite newer progress.
 */

export type ReadingMode = "continuous" | "single" | "double" | "horizontal" | "reflow";
export const READING_MODES: ReadingMode[] = ["continuous", "single", "double", "horizontal", "reflow"];

export interface ReadingPosition {
  page: number;
  offset: number; // 0..1 within the page
  zoom: number;
  mode: ReadingMode;
  textAnchor?: string | null;
}

export interface ServerProgress {
  currentPage: number;
  normalizedScrollPosition: number;
  progressPercentage: number;
  zoomLevel: number;
  readingMode: string;
  textAnchor: string | null;
  version: number;
  lastReadAt: string | Date;
  deviceId: string | null;
  completedAt: string | Date | null;
}

export interface ProgressWrite {
  currentPage: number;
  normalizedScrollPosition: number;
  zoomLevel: number;
  readingMode: ReadingMode;
  textAnchor?: string | null;
  baseVersion: number;
  clientUpdatedAt: string; // ISO
  deviceId: string;
}

export type WriteDecision =
  | { kind: "create" }
  | { kind: "accept" }
  | { kind: "conflict"; reason: "stale" | "diverged" };

const time = (d: string | Date) => (typeof d === "string" ? Date.parse(d) : d.getTime());

export function decideProgressWrite(
  server: Pick<ServerProgress, "version" | "lastReadAt" | "deviceId"> | null,
  incoming: Pick<ProgressWrite, "baseVersion" | "clientUpdatedAt" | "deviceId">,
): WriteDecision {
  if (!server) return { kind: "create" };
  if (incoming.baseVersion === server.version) return { kind: "accept" };

  const incomingAt = time(incoming.clientUpdatedAt);
  const serverAt = time(server.lastReadAt);

  // Same device, delivered out of order (e.g. a keepalive flush raced a normal sync):
  // newest timestamp wins, older is dropped as stale.
  if (server.deviceId && server.deviceId === incoming.deviceId) {
    return incomingAt >= serverAt ? { kind: "accept" } : { kind: "conflict", reason: "stale" };
  }

  // Another device wrote since this client last synced.
  return incomingAt <= serverAt ? { kind: "conflict", reason: "stale" } : { kind: "conflict", reason: "diverged" };
}

export function computePercentage(page: number, offset: number, totalPages: number) {
  if (totalPages <= 0) return 0;
  const p = Math.min(Math.max(page, 1), totalPages);
  const pct = ((p - 1 + clamp01(offset)) / totalPages) * 100;
  // The last page counts as finished once it is reached.
  if (p === totalPages) return 100;
  return Math.round(pct * 10) / 10;
}

export function clamp01(n: number) {
  if (!Number.isFinite(n)) return 0;
  return Math.min(Math.max(n, 0), 0.9999);
}

export function clampPage(page: number, totalPages: number) {
  if (!Number.isFinite(page)) return 1;
  return Math.min(Math.max(Math.round(page), 1), Math.max(totalPages, 1));
}

export interface LocalProgressRecord {
  bookId: string;
  position: ReadingPosition;
  updatedAt: string; // when the user reached this position (ISO)
  baseVersion: number; // server version this local change was based on
  synced: boolean; // false = pending upload
}

export type InitialResolution =
  | { source: "server"; position: ReadingPosition; conflict: null }
  | { source: "local"; position: ReadingPosition; conflict: null }
  | { source: "local" | "server"; position: ReadingPosition; conflict: { server: ServerProgress; local: LocalProgressRecord } }
  | { source: "none"; position: null; conflict: null };

export function serverToPosition(s: ServerProgress): ReadingPosition {
  return {
    page: s.currentPage,
    offset: s.normalizedScrollPosition,
    zoom: s.zoomLevel,
    mode: (READING_MODES as string[]).includes(s.readingMode) ? (s.readingMode as ReadingMode) : "continuous",
    textAnchor: s.textAnchor,
  };
}

/**
 * Decides where to open a book given the server record and any locally stored
 * (possibly unsynced) position. Used when the reader opens — including after
 * offline reading — so the newest real position wins and divergence is surfaced.
 */
export function resolveInitialPosition(
  server: ServerProgress | null,
  local: LocalProgressRecord | null,
  myDeviceId: string,
): InitialResolution {
  if (!server && !local) return { source: "none", position: null, conflict: null };
  if (!server) return { source: "local", position: local!.position, conflict: null };
  if (!local || local.synced) {
    // Synced local copy is just a cache — the server is authoritative.
    if (local && local.synced && local.baseVersion > server.version) {
      return { source: "local", position: local.position, conflict: null };
    }
    return { source: "server", position: serverToPosition(server), conflict: null };
  }
  // Pending local change.
  const decision = decideProgressWrite(server, {
    baseVersion: local.baseVersion,
    clientUpdatedAt: local.updatedAt,
    deviceId: myDeviceId,
  });
  if (decision.kind === "accept" || decision.kind === "create") {
    return { source: "local", position: local.position, conflict: null };
  }
  const serverNewer = time(server.lastReadAt) >= time(local.updatedAt);
  return {
    source: serverNewer ? "server" : "local",
    position: serverNewer ? serverToPosition(server) : local.position,
    conflict: { server, local },
  };
}
