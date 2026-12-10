"use client";
import { ApiClientError, api } from "./api";
import { localDb, type OutboxItem } from "./local-db";

/**
 * Offline-tolerant mutations for annotations and activity. A request that fails
 * because the network is down is persisted in IndexedDB and replayed in order
 * when connectivity returns. Creates carry client-generated UUIDs, so replays
 * are idempotent on the server.
 */
export async function mutate<T>(
  userId: string,
  url: string,
  method: OutboxItem["method"],
  body?: unknown,
  opts: { dedupeKey?: string } = {},
): Promise<{ queued: false; data: T } | { queued: true }> {
  try {
    const data = await api<T>(url, { method, json: body });
    return { queued: false, data };
  } catch (e) {
    if (e instanceof ApiClientError && e.isNetwork) {
      await enqueue(userId, { url, method, body, createdAt: Date.now(), attempts: 0, dedupeKey: opts.dedupeKey });
      requestBackgroundSync();
      return { queued: true };
    }
    throw e;
  }
}

async function enqueue(userId: string, item: OutboxItem) {
  const db = await localDb(userId);
  if (item.dedupeKey) {
    const all = await db.getAll("outbox");
    for (const existing of all) if (existing.dedupeKey === item.dedupeKey) await db.delete("outbox", existing.id!);
  }
  await db.add("outbox", item);
  window.dispatchEvent(new CustomEvent("folio:outbox-changed"));
}

export async function pendingCount(userId: string) {
  return (await localDb(userId)).count("outbox");
}

let flushing = false;

/** Replays queued mutations in creation order. Stops at the first network failure. */
export async function flushOutbox(userId: string) {
  if (flushing || !navigator.onLine) return;
  flushing = true;
  try {
    const db = await localDb(userId);
    const items = await db.getAllFromIndex("outbox", "byCreated");
    for (const item of items) {
      try {
        await api(item.url, { method: item.method, json: item.body });
        await db.delete("outbox", item.id!);
      } catch (e) {
        if (e instanceof ApiClientError && e.isNetwork) break;
        // Permanent failure (404 deleted book, 422…): drop after a few attempts.
        if (++item.attempts >= 3 || (e instanceof ApiClientError && e.status >= 400 && e.status < 500 && e.status !== 429)) {
          await db.delete("outbox", item.id!);
        } else {
          await db.put("outbox", item);
        }
      }
    }
  } finally {
    flushing = false;
    window.dispatchEvent(new CustomEvent("folio:outbox-changed"));
  }
}

function requestBackgroundSync() {
  navigator.serviceWorker?.ready
    .then((reg) => (reg as ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } }).sync?.register("folio-outbox"))
    .catch(() => undefined);
}
