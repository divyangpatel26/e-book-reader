import {
  decideProgressWrite,
  type LocalProgressRecord,
  type ReadingPosition,
  type ServerProgress,
} from "../progress/core";

export type SyncStatus = "idle" | "saving" | "saved" | "offline" | "error" | "conflict";

export interface ProgressStore {
  get(bookId: string): Promise<LocalProgressRecord | null>;
  put(rec: LocalProgressRecord): Promise<void>;
  /** Synchronous mirror (localStorage) so the very last position survives an abrupt tab close. */
  putSync?(rec: LocalProgressRecord): void;
  getSync?(bookId: string): LocalProgressRecord | null;
}

export interface ConflictInfo {
  server: ServerProgress;
  local: LocalProgressRecord;
  reason: "stale" | "diverged";
}

export interface ProgressSyncOptions {
  bookId: string;
  deviceId: string;
  store: ProgressStore;
  fetchImpl?: typeof fetch;
  debounceMs?: number;
  periodicMs?: number;
  minIntervalMs?: number;
  now?: () => number;
  isOnline?: () => boolean;
  onStatus?: (s: SyncStatus, detail?: { lastSyncedAt?: number; error?: string }) => void;
  onConflict?: (c: ConflictInfo) => void;
  onServerUpdate?: (p: ServerProgress) => void;
}

/**
 * Automatic reading-position persistence.
 *
 * 1. Every position change is written to local storage immediately
 *    (IndexedDB + a synchronous localStorage mirror) — nothing is lost on crash.
 * 2. Server sync is debounced (scrolling within a page never sends a request per event),
 *    happens immediately (throttled) when the page number changes, periodically
 *    while reading, and as a keepalive request when the page is hidden/unloaded.
 * 3. Failures retry with exponential backoff; offline changes stay pending and
 *    sync when connectivity returns.
 * 4. Writes carry `baseVersion`; a 409 means another device moved ahead, and the
 *    conflict is surfaced instead of being silently overwritten.
 */
export class ProgressSync {
  private o: Required<Omit<ProgressSyncOptions, "onStatus" | "onConflict" | "onServerUpdate" | "fetchImpl">> &
    Pick<ProgressSyncOptions, "onStatus" | "onConflict" | "onServerUpdate"> & { fetchImpl: typeof fetch };
  private baseVersion = 0;
  private current: LocalProgressRecord | null = null;
  private lastSentPage: number | null = null;
  private lastSentAt = 0;
  private inflight: Promise<void> | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private periodicTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryDelay = 2000;
  private paused = false; // true while a conflict awaits the user's decision
  private destroyed = false;
  status: SyncStatus = "idle";

  constructor(opts: ProgressSyncOptions) {
    this.o = {
      debounceMs: 1500,
      periodicMs: 15000,
      minIntervalMs: 1000,
      now: () => Date.now(),
      isOnline: () => (typeof navigator === "undefined" ? true : navigator.onLine),
      fetchImpl: opts.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a)),
      ...opts,
    } as typeof this.o;
  }

  /** Server version the next write will be based on. */
  get version() {
    return this.baseVersion;
  }

  get url() {
    return `/api/books/${this.o.bookId}/progress`;
  }

  /** Must be called once with the server state (or null) before updates. */
  start(server: ServerProgress | null, local: LocalProgressRecord | null) {
    this.baseVersion = server?.version ?? 0;
    if (local && !local.synced) {
      this.current = local;
      // keep local's base version so conflict detection still works
      this.baseVersion = local.baseVersion;
    }
    this.periodicTimer = setInterval(() => void this.flush(), this.o.periodicMs);
    if (this.current && !this.current.synced) void this.flush();
  }

  /** Record a new reading position. `pageChanged` triggers an (throttled) immediate sync. */
  update(position: ReadingPosition) {
    if (this.destroyed) return;
    const prevPage = this.current?.position.page;
    const rec: LocalProgressRecord = {
      bookId: this.o.bookId,
      position,
      updatedAt: new Date(this.o.now()).toISOString(),
      baseVersion: this.baseVersion,
      synced: false,
    };
    this.current = rec;
    this.o.store.putSync?.(rec);
    void this.o.store.put(rec).catch(() => undefined);

    if (this.paused) return;
    if (!this.o.isOnline()) {
      this.setStatus("offline");
      return;
    }
    this.setStatus("saving");
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    const pageChanged = prevPage !== undefined && prevPage !== position.page && position.page !== this.lastSentPage;
    const sinceLast = this.o.now() - this.lastSentAt;
    const delay = pageChanged ? Math.max(0, this.o.minIntervalMs - sinceLast) : this.o.debounceMs;
    this.debounceTimer = setTimeout(() => void this.flush(), delay);
  }

  /** Sends the pending position (if any). Safe to call repeatedly. */
  async flush(): Promise<void> {
    if (this.destroyed && !this.current) return;
    if (this.inflight) {
      await this.inflight;
      if (this.current && !this.current.synced) return this.flush();
      return;
    }
    const rec = this.current;
    if (!rec || rec.synced || this.paused) return;
    if (!this.o.isOnline()) {
      this.setStatus("offline");
      return;
    }
    this.inflight = this.send(rec).finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private body(rec: LocalProgressRecord, deviceId = this.o.deviceId) {
    return JSON.stringify({
      currentPage: rec.position.page,
      normalizedScrollPosition: rec.position.offset,
      zoomLevel: rec.position.zoom,
      readingMode: rec.position.mode,
      textAnchor: rec.position.textAnchor ?? null,
      baseVersion: rec.baseVersion,
      clientUpdatedAt: rec.updatedAt,
      deviceId,
    });
  }

  private async send(rec: LocalProgressRecord) {
    this.setStatus("saving");
    this.lastSentAt = this.o.now();
    this.lastSentPage = rec.position.page;
    let res: Response;
    try {
      res = await this.o.fetchImpl(this.url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: this.body({ ...rec, baseVersion: this.baseVersion }),
        credentials: "same-origin",
      });
    } catch {
      this.setStatus(this.o.isOnline() ? "error" : "offline");
      this.scheduleRetry();
      return;
    }

    if (res.ok) {
      const { data } = (await res.json()) as { data: ServerProgress };
      this.baseVersion = data.version;
      this.retryDelay = 2000;
      // Only mark synced if no newer local change happened while the request was in flight.
      if (this.current === rec) {
        this.current = { ...rec, synced: true, baseVersion: data.version };
        this.o.store.putSync?.(this.current);
        await this.o.store.put(this.current).catch(() => undefined);
      } else if (this.current) {
        this.current = { ...this.current, baseVersion: data.version };
      }
      this.o.onServerUpdate?.(data);
      this.setStatus("saved", { lastSyncedAt: this.o.now() });
      if (this.current && !this.current.synced) {
        if (this.debounceTimer) clearTimeout(this.debounceTimer);
        this.debounceTimer = setTimeout(() => void this.flush(), this.o.debounceMs);
      }
      return;
    }

    if (res.status === 409) {
      const payload = (await res.json().catch(() => null)) as {
        error?: { code: string; details?: { reason: "stale" | "diverged"; server: ServerProgress } };
      } | null;
      const server = payload?.error?.details?.server;
      if (payload?.error?.code === "progress_conflict" && server) {
        this.handleConflict(server, payload.error.details!.reason);
        return;
      }
      this.scheduleRetry();
      return;
    }

    if (res.status === 401 || res.status === 404) {
      this.setStatus("error", { error: res.status === 401 ? "Signed out" : "Book not found" });
      return;
    }
    this.setStatus("error");
    this.scheduleRetry();
  }

  private handleConflict(server: ServerProgress, reason: "stale" | "diverged") {
    const local = this.current!;
    // Our own device wrote the newer value (e.g. an earlier keepalive): just rebase.
    if (server.deviceId === this.o.deviceId) {
      this.baseVersion = server.version;
      const d = decideProgressWrite(server, { baseVersion: server.version, clientUpdatedAt: local.updatedAt, deviceId: this.o.deviceId });
      if (d.kind === "accept" && Date.parse(local.updatedAt) >= Date.parse(String(server.lastReadAt))) {
        this.current = { ...local, baseVersion: server.version };
        void this.flush();
      } else {
        this.current = { ...local, synced: true, baseVersion: server.version };
        this.setStatus("saved", { lastSyncedAt: this.o.now() });
      }
      return;
    }
    this.paused = true;
    this.setStatus("conflict");
    this.o.onConflict?.({ server, local, reason });
  }

  /**
   * Resolve a conflict. "server": adopt the other device's position (the caller
   * navigates there). "local": keep this device's position and write it on top.
   */
  resolveConflict(choice: "server" | "local", server: ServerProgress) {
    this.paused = false;
    this.baseVersion = server.version;
    if (choice === "server") {
      this.current = {
        bookId: this.o.bookId,
        position: {
          page: server.currentPage,
          offset: server.normalizedScrollPosition,
          zoom: server.zoomLevel,
          mode: server.readingMode as ReadingPosition["mode"],
          textAnchor: server.textAnchor,
        },
        updatedAt: new Date(String(server.lastReadAt)).toISOString(),
        baseVersion: server.version,
        synced: true,
      };
      this.o.store.putSync?.(this.current);
      void this.o.store.put(this.current);
      this.setStatus("saved", { lastSyncedAt: this.o.now() });
    } else if (this.current) {
      this.current = { ...this.current, baseVersion: server.version, synced: false, updatedAt: new Date(this.o.now()).toISOString() };
      void this.flush();
    }
  }

  private scheduleRetry() {
    if (this.retryTimer || this.destroyed) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.flush();
    }, this.retryDelay);
    this.retryDelay = Math.min(this.retryDelay * 2, 60_000);
  }

  /** Call when connectivity returns. */
  onOnline() {
    this.retryDelay = 2000;
    void this.flush();
  }

  /**
   * Best-effort final sync on pagehide/visibilitychange(hidden). Uses fetch keepalive
   * so the request survives the page being torn down.
   */
  flushOnExit() {
    const rec = this.current;
    if (!rec || rec.synced || this.paused || !this.o.isOnline()) return;
    try {
      void this.o.fetchImpl(this.url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: this.body({ ...rec, baseVersion: this.baseVersion }),
        keepalive: true,
        credentials: "same-origin",
      }).then(
        async (res) => {
          if (res.ok) {
            const { data } = (await res.json()) as { data: ServerProgress };
            this.baseVersion = data.version;
            if (this.current === rec) this.current = { ...rec, synced: true, baseVersion: data.version };
          }
        },
        () => undefined,
      );
    } catch {
      // ignore — the local copy remains and syncs next time
    }
  }

  getCurrent() {
    return this.current;
  }

  private setStatus(s: SyncStatus, detail?: { lastSyncedAt?: number; error?: string }) {
    this.status = s;
    this.o.onStatus?.(s, detail);
  }

  destroy() {
    this.flushOnExit();
    this.destroyed = true;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    if (this.periodicTimer) clearInterval(this.periodicTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
  }
}

/** IndexedDB + localStorage-backed store used by the reader. */
export function createBrowserProgressStore(
  userId: string,
  idb: { get(userId: string, bookId: string): Promise<LocalProgressRecord | null>; put(userId: string, r: LocalProgressRecord): Promise<void> },
): ProgressStore {
  const lsKey = (bookId: string) => `folio:progress:${userId}:${bookId}`;
  return {
    get: (bookId) => idb.get(userId, bookId),
    put: (rec) => idb.put(userId, rec),
    putSync: (rec) => {
      try {
        localStorage.setItem(lsKey(rec.bookId), JSON.stringify(rec));
      } catch {
        // quota — IndexedDB copy still exists
      }
    },
    getSync: (bookId) => {
      try {
        const raw = localStorage.getItem(lsKey(bookId));
        return raw ? (JSON.parse(raw) as LocalProgressRecord) : null;
      } catch {
        return null;
      }
    },
  };
}

/** Picks the newer of the IndexedDB record and the synchronous localStorage mirror. */
export async function readBestLocal(store: ProgressStore, bookId: string) {
  const [a, b] = [await store.get(bookId).catch(() => null), store.getSync?.(bookId) ?? null];
  if (!a) return b;
  if (!b) return a;
  return Date.parse(b.updatedAt) > Date.parse(a.updatedAt) ? b : a;
}
