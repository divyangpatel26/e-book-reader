import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProgressSync, type ProgressStore, type SyncStatus } from "@/lib/client/progress-sync";
import type { LocalProgressRecord, ServerProgress } from "@/lib/progress/core";

function memoryStore() {
  const data = new Map<string, LocalProgressRecord>();
  const store: ProgressStore = {
    get: async (id) => data.get(id) ?? null,
    put: async (r) => void data.set(r.bookId, r),
    putSync: (r) => void data.set(r.bookId, r),
    getSync: (id) => data.get(id) ?? null,
  };
  return { store, data };
}

/** A fake progress API implementing the same version rules as the server. */
function fakeServer() {
  let record: ServerProgress | null = null;
  let online = true;
  const calls: { body: Record<string, unknown>; keepalive?: boolean }[] = [];
  const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
    if (!online) throw new TypeError("Failed to fetch");
    const body = JSON.parse(String(init.body));
    calls.push({ body, keepalive: init.keepalive });
    const json = (status: number, payload: unknown) =>
      new Response(JSON.stringify(payload), { status, headers: { "Content-Type": "application/json" } });
    if (record && body.baseVersion !== record.version && record.deviceId !== body.deviceId) {
      return json(409, {
        error: {
          code: "progress_conflict",
          message: "conflict",
          details: { reason: Date.parse(body.clientUpdatedAt) <= Date.parse(String(record.lastReadAt)) ? "stale" : "diverged", server: record },
        },
      });
    }
    record = {
      currentPage: body.currentPage,
      normalizedScrollPosition: body.normalizedScrollPosition,
      progressPercentage: 0,
      zoomLevel: body.zoomLevel,
      readingMode: body.readingMode,
      textAnchor: body.textAnchor,
      version: (record?.version ?? 0) + 1,
      lastReadAt: body.clientUpdatedAt,
      deviceId: body.deviceId,
      completedAt: null,
    };
    return json(200, { data: record });
  });
  return {
    fetchImpl: fetchImpl as unknown as typeof fetch,
    calls,
    get record() {
      return record;
    },
    set record(r: ServerProgress | null) {
      record = r;
    },
    setOnline: (v: boolean) => (online = v),
    isOnline: () => online,
  };
}

const pos = (page: number, offset = 0) => ({ page, offset, zoom: 1, mode: "continuous" as const });

describe("ProgressSync", () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date("2026-12-10T10:00:00Z") }));
  afterEach(() => vi.useRealTimers());

  it("saves locally immediately and debounces scroll updates into one request", async () => {
    const srv = fakeServer();
    const { store, data } = memoryStore();
    const sync = new ProgressSync({ bookId: "b1", deviceId: "mac", store, fetchImpl: srv.fetchImpl, isOnline: srv.isOnline });
    sync.start(null, null);
    for (let i = 0; i < 50; i++) {
      sync.update(pos(10, i / 100));
      expect(data.get("b1")?.position.offset).toBeCloseTo(i / 100); // persisted synchronously
      await vi.advanceTimersByTimeAsync(50);
    }
    expect(srv.calls.length).toBe(0); // no request per scroll event
    await vi.advanceTimersByTimeAsync(1600);
    expect(srv.calls.length).toBe(1);
    expect(srv.record?.currentPage).toBe(10);
    expect(srv.record?.normalizedScrollPosition).toBeCloseTo(0.49);
    expect(data.get("b1")?.synced).toBe(true);
    sync.destroy();
  });

  it("syncs immediately (throttled) on page change", async () => {
    const srv = fakeServer();
    const { store } = memoryStore();
    const statuses: SyncStatus[] = [];
    const sync = new ProgressSync({ bookId: "b1", deviceId: "mac", store, fetchImpl: srv.fetchImpl, isOnline: srv.isOnline, onStatus: (s) => statuses.push(s) });
    sync.start(null, null);
    sync.update(pos(1));
    await vi.advanceTimersByTimeAsync(2000);
    sync.update(pos(2));
    // well before the 1.5s debounce: page changes sync within the 1s throttle window
    await vi.advanceTimersByTimeAsync(600);
    expect(srv.record?.currentPage).toBe(2);
    expect(statuses).toContain("saved");
    sync.destroy();
  });

  it("keeps changes locally while offline and syncs after reconnecting", async () => {
    const srv = fakeServer();
    const { store, data } = memoryStore();
    const statuses: SyncStatus[] = [];
    const sync = new ProgressSync({ bookId: "b1", deviceId: "mac", store, fetchImpl: srv.fetchImpl, isOnline: srv.isOnline, onStatus: (s) => statuses.push(s) });
    sync.start(null, null);
    srv.setOnline(false);
    sync.update(pos(42, 0.3));
    await vi.advanceTimersByTimeAsync(5000);
    expect(statuses.at(-1)).toBe("offline");
    expect(data.get("b1")?.synced).toBe(false);
    srv.setOnline(true);
    sync.onOnline();
    await vi.advanceTimersByTimeAsync(10);
    expect(srv.record?.currentPage).toBe(42);
    expect(data.get("b1")?.synced).toBe(true);
    sync.destroy();
  });

  it("retries with backoff after a failed request", async () => {
    const srv = fakeServer();
    let fail = 2;
    const flaky = (async (u: string, i: RequestInit) => {
      if (fail-- > 0) return new Response("{}", { status: 503 });
      return srv.fetchImpl(u, i);
    }) as typeof fetch;
    const { store } = memoryStore();
    const sync = new ProgressSync({ bookId: "b1", deviceId: "mac", store, fetchImpl: flaky, isOnline: () => true });
    sync.start(null, null);
    sync.update(pos(7));
    await vi.advanceTimersByTimeAsync(1600);
    expect(srv.record).toBeNull();
    await vi.advanceTimersByTimeAsync(2000 + 4000 + 100);
    expect(srv.record?.currentPage).toBe(7);
    sync.destroy();
  });

  it("does not let a stale offline device overwrite newer progress; surfaces a conflict", async () => {
    const srv = fakeServer();
    // MacBook reached page 150 at 11:00 (version 5)
    srv.record = {
      currentPage: 150, normalizedScrollPosition: 0, progressPercentage: 0, zoomLevel: 1, readingMode: "continuous",
      textAnchor: null, version: 5, lastReadAt: "2026-12-10T11:00:00Z", deviceId: "mac", completedAt: null,
    };
    const { store } = memoryStore();
    const onConflict = vi.fn();
    // Phone read offline at 10:00 based on version 3
    const phone = new ProgressSync({ bookId: "b1", deviceId: "phone", store, fetchImpl: srv.fetchImpl, isOnline: srv.isOnline, onConflict });
    phone.start(null, { bookId: "b1", position: pos(50), updatedAt: "2026-12-10T10:00:00Z", baseVersion: 3, synced: false });
    await vi.advanceTimersByTimeAsync(10);
    expect(srv.record?.currentPage).toBe(150); // not overwritten
    expect(onConflict).toHaveBeenCalledOnce();
    expect(onConflict.mock.calls[0][0].reason).toBe("stale");
    expect(phone.status).toBe("conflict");

    // User chooses to keep reading here → explicit write on top of the latest version
    phone.resolveConflict("local", srv.record!);
    await vi.advanceTimersByTimeAsync(10);
    expect(srv.record?.currentPage).toBe(50);
    expect(srv.record?.version).toBe(6);
    phone.destroy();
  });

  it("adopting the other device's position stops pending local writes", async () => {
    const srv = fakeServer();
    srv.record = {
      currentPage: 150, normalizedScrollPosition: 0.4, progressPercentage: 0, zoomLevel: 1, readingMode: "continuous",
      textAnchor: null, version: 5, lastReadAt: "2026-12-10T11:00:00Z", deviceId: "mac", completedAt: null,
    };
    const { store, data } = memoryStore();
    let conflictServer: ServerProgress | null = null;
    const phone = new ProgressSync({ bookId: "b1", deviceId: "phone", store, fetchImpl: srv.fetchImpl, isOnline: srv.isOnline, onConflict: (c) => (conflictServer = c.server) });
    phone.start(null, { bookId: "b1", position: pos(50), updatedAt: "2026-12-10T10:00:00Z", baseVersion: 3, synced: false });
    await vi.advanceTimersByTimeAsync(10);
    phone.resolveConflict("server", conflictServer!);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(srv.record?.currentPage).toBe(150);
    expect(data.get("b1")?.position.page).toBe(150);
    // further reading continues normally from the adopted version
    phone.update(pos(151));
    await vi.advanceTimersByTimeAsync(2000);
    expect(srv.record?.currentPage).toBe(151);
    phone.destroy();
  });

  it("sends a keepalive request on exit", async () => {
    const srv = fakeServer();
    const { store } = memoryStore();
    const sync = new ProgressSync({ bookId: "b1", deviceId: "mac", store, fetchImpl: srv.fetchImpl, isOnline: srv.isOnline });
    sync.start(null, null);
    sync.update(pos(124, 0.5));
    sync.flushOnExit();
    await vi.advanceTimersByTimeAsync(1);
    expect(srv.calls[0].keepalive).toBe(true);
    expect(srv.record?.currentPage).toBe(124);
    sync.destroy();
  });
});
