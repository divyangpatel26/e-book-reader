import { describe, expect, it } from "vitest";
import {
  computePercentage,
  decideProgressWrite,
  resolveInitialPosition,
  type LocalProgressRecord,
  type ServerProgress,
} from "@/lib/progress/core";

const server = (over: Partial<ServerProgress> = {}): ServerProgress => ({
  currentPage: 150,
  normalizedScrollPosition: 0.2,
  progressPercentage: 42.8,
  zoomLevel: 1,
  readingMode: "continuous",
  textAnchor: null,
  version: 5,
  lastReadAt: "2026-12-10T11:00:00.000Z",
  deviceId: "macbook",
  completedAt: null,
  ...over,
});

const local = (over: Partial<LocalProgressRecord> = {}): LocalProgressRecord => ({
  bookId: "b1",
  position: { page: 50, offset: 0.5, zoom: 1, mode: "continuous" },
  updatedAt: "2026-12-10T10:00:00.000Z",
  baseVersion: 3,
  synced: false,
  ...over,
});

describe("decideProgressWrite", () => {
  it("creates when no server record exists", () => {
    expect(decideProgressWrite(null, { baseVersion: 0, clientUpdatedAt: "2026-01-01T00:00:00Z", deviceId: "a" })).toEqual({ kind: "create" });
  });

  it("accepts a fast-forward write (base version matches)", () => {
    expect(decideProgressWrite(server(), { baseVersion: 5, clientUpdatedAt: "2026-12-10T09:00:00Z", deviceId: "phone" })).toEqual({ kind: "accept" });
  });

  it("rejects a stale offline session from another device (never overwrites newer progress)", () => {
    const d = decideProgressWrite(server(), { baseVersion: 3, clientUpdatedAt: "2026-12-10T10:00:00Z", deviceId: "phone" });
    expect(d).toEqual({ kind: "conflict", reason: "stale" });
  });

  it("flags divergence when another device wrote but this change is newer", () => {
    const d = decideProgressWrite(server(), { baseVersion: 3, clientUpdatedAt: "2026-12-10T12:00:00Z", deviceId: "phone" });
    expect(d).toEqual({ kind: "conflict", reason: "diverged" });
  });

  it("same device out-of-order delivery: newest timestamp wins", () => {
    expect(decideProgressWrite(server(), { baseVersion: 4, clientUpdatedAt: "2026-12-10T11:00:05Z", deviceId: "macbook" })).toEqual({ kind: "accept" });
    expect(decideProgressWrite(server(), { baseVersion: 4, clientUpdatedAt: "2026-12-10T10:59:00Z", deviceId: "macbook" })).toEqual({
      kind: "conflict",
      reason: "stale",
    });
  });

  it("does not use 'highest page wins' — going back to an earlier page is a normal write", () => {
    expect(decideProgressWrite(server({ currentPage: 300 }), { baseVersion: 5, clientUpdatedAt: "2026-12-10T12:00:00Z", deviceId: "macbook" })).toEqual({
      kind: "accept",
    });
  });
});

describe("computePercentage", () => {
  it("uses page and in-page offset", () => {
    expect(computePercentage(124, 0.5, 350)).toBeCloseTo(35.3, 1);
    expect(computePercentage(1, 0, 350)).toBe(0);
  });
  it("counts the last page as complete", () => {
    expect(computePercentage(350, 0, 350)).toBe(100);
  });
  it("clamps garbage input", () => {
    expect(computePercentage(999, 5, 10)).toBe(100);
    expect(computePercentage(-3, NaN, 10)).toBe(0);
  });
});

describe("resolveInitialPosition", () => {
  it("opens at the server position when there is no pending local change", () => {
    const r = resolveInitialPosition(server(), local({ synced: true, baseVersion: 5 }), "phone");
    expect(r.source).toBe("server");
    expect(r.position).toMatchObject({ page: 150, offset: 0.2 });
    expect(r.conflict).toBeNull();
  });

  it("uses a pending local change that fast-forwards the server", () => {
    const r = resolveInitialPosition(server(), local({ baseVersion: 5, updatedAt: "2026-12-10T12:00:00Z" }), "phone");
    expect(r.source).toBe("local");
    expect(r.position?.page).toBe(50);
  });

  it("surfaces a conflict and prefers the newer side", () => {
    const stale = resolveInitialPosition(server(), local(), "phone");
    expect(stale.conflict).not.toBeNull();
    expect(stale.source).toBe("server");
    const newer = resolveInitialPosition(server(), local({ updatedAt: "2026-12-10T13:00:00Z" }), "phone");
    expect(newer.source).toBe("local");
    expect(newer.conflict).not.toBeNull();
  });

  it("works offline with only local data", () => {
    expect(resolveInitialPosition(null, local(), "phone").position?.page).toBe(50);
    expect(resolveInitialPosition(null, null, "phone").source).toBe("none");
  });
});
