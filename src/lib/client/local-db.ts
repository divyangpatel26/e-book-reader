"use client";
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { LocalProgressRecord } from "../progress/core";

/**
 * Per-account IndexedDB database ("folio-<userId>"). Holds the immediate copy of
 * reading progress, the offline mutation outbox, downloaded books and cached
 * API data. Cleared entirely on logout or account switch.
 */
interface FolioDB extends DBSchema {
  progress: { key: string; value: LocalProgressRecord };
  outbox: {
    key: number;
    value: OutboxItem;
    indexes: { byCreated: number };
  };
  offlineBooks: { key: string; value: OfflineBook };
  cache: { key: string; value: { key: string; value: unknown; savedAt: number } };
}

export interface OutboxItem {
  id?: number;
  url: string;
  method: "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  createdAt: number;
  attempts: number;
  /** items with the same dedupeKey replace each other (e.g. session heartbeats) */
  dedupeKey?: string;
}

export interface OfflineBook {
  bookId: string;
  title: string;
  author: string | null;
  size: number;
  savedAt: number;
  data: Blob;
}

const dbs = new Map<string, Promise<IDBPDatabase<FolioDB>>>();
const PREFIX = "folio-";
const CURRENT_USER_KEY = "folio:current-user";

export function localDb(userId: string) {
  let p = dbs.get(userId);
  if (!p) {
    p = openDB<FolioDB>(`${PREFIX}${userId}`, 1, {
      upgrade(db) {
        db.createObjectStore("progress", { keyPath: "bookId" });
        const outbox = db.createObjectStore("outbox", { keyPath: "id", autoIncrement: true });
        outbox.createIndex("byCreated", "createdAt");
        db.createObjectStore("offlineBooks", { keyPath: "bookId" });
        db.createObjectStore("cache", { keyPath: "key" });
      },
    });
    dbs.set(userId, p);
  }
  return p;
}

// ── progress ──
export async function getLocalProgress(userId: string, bookId: string) {
  return ((await (await localDb(userId)).get("progress", bookId)) ?? null) as LocalProgressRecord | null;
}
export async function putLocalProgress(userId: string, rec: LocalProgressRecord) {
  await (await localDb(userId)).put("progress", rec);
}

// ── cache ──
export async function cacheGet<T>(userId: string, key: string): Promise<T | null> {
  const row = await (await localDb(userId)).get("cache", key);
  return (row?.value as T) ?? null;
}
export async function cacheSet(userId: string, key: string, value: unknown) {
  await (await localDb(userId)).put("cache", { key, value, savedAt: Date.now() });
}

// ── offline books ──
export async function saveOfflineBook(userId: string, book: OfflineBook) {
  await (await localDb(userId)).put("offlineBooks", book);
}
export async function getOfflineBook(userId: string, bookId: string) {
  return (await (await localDb(userId)).get("offlineBooks", bookId)) ?? null;
}
export async function listOfflineBooks(userId: string) {
  const all = await (await localDb(userId)).getAll("offlineBooks");
  return all.map(({ data: _d, ...meta }) => meta);
}
export async function removeOfflineBook(userId: string, bookId: string) {
  await (await localDb(userId)).delete("offlineBooks", bookId);
}

/**
 * Remembers which account owns local data. When a different account signs in
 * on this browser, the previous account's local data is wiped.
 */
export async function claimLocalData(userId: string) {
  const prev = localStorage.getItem(CURRENT_USER_KEY);
  if (prev && prev !== userId) await clearLocalData();
  localStorage.setItem(CURRENT_USER_KEY, userId);
}

/** Deletes every account's local database, mirrored progress keys and offline caches. */
export async function clearLocalData() {
  for (const [, p] of dbs) (await p.catch(() => null))?.close();
  dbs.clear();
  const names = (await indexedDB.databases?.().catch(() => [])) ?? [];
  await Promise.all(
    names
      .filter((d) => d.name?.startsWith(PREFIX))
      .map(
        (d) =>
          new Promise<void>((resolve) => {
            const req = indexedDB.deleteDatabase(d.name!);
            req.onsuccess = req.onerror = req.onblocked = () => resolve();
          }),
      ),
  );
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i);
    if (k?.startsWith("folio:progress:") || k === CURRENT_USER_KEY) localStorage.removeItem(k);
  }
  if ("caches" in window) {
    for (const k of await caches.keys()) if (k.startsWith("folio-")) await caches.delete(k);
  }
  navigator.serviceWorker?.controller?.postMessage({ type: "CLEAR_CACHES" });
}
