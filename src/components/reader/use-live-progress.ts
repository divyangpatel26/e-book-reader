"use client";
import { useEffect, useLayoutEffect, useRef } from "react";
import type { RealtimeClient, SealedLiveQuery } from "@neon/realtime/client";
import type { LiveProgressRow } from "@/lib/server/realtime";

const RENEW_EARLY_MS = 10_000;
const RETRY_MS = 1_000;

type SealResponse = { data?: { sealed: SealedLiveQuery<LiveProgressRow>; url: string } };

async function fetchSealed(bookId: string) {
  const res = await fetch(`/api/books/${bookId}/progress/live`, { method: "POST", credentials: "same-origin" });
  if (res.status === 404) return null; // Realtime not configured → feature off
  if (!res.ok) throw new Error(`seal failed (${res.status})`);
  return ((await res.json()) as SealResponse).data ?? null;
}

/**
 * Subscribes to this user's reading_progress row for the book via Neon Realtime.
 * Calls `onRemote` whenever a write from *another device* lands, so the reader can
 * offer to jump there immediately (instead of only when the tab regains focus).
 */
export function useLiveProgress(
  bookId: string,
  deviceId: string,
  enabled: boolean,
  onRemote: (row: LiveProgressRow) => void,
  onStatus?: (status: string) => void,
) {
  const cb = useRef(onRemote);
  const statusCb = useRef(onStatus);
  // Keep the latest callbacks without resubscribing when they change.
  useLayoutEffect(() => {
    cb.current = onRemote;
    statusCb.current = onStatus;
  });

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let client: RealtimeClient | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let unsubscribe = () => {};
    let lastVersion = -1; // -1 = no authoritative result seen yet

    (async () => {
      let first;
      try {
        first = await fetchSealed(bookId);
      } catch {
        return;
      }
      if (!first || stopped) return;
      const { createRealtimeClient } = await import("@neon/realtime/client");
      if (stopped) return;
      client = createRealtimeClient({ url: first.url });
      const sub = client.subscribe(first.sealed);
      unsubscribe = () => sub.unsubscribe();

      sub.onChange((snap) => {
        statusCb.current?.(snap.status);
        if (snap.data === undefined) return; // no result yet
        const row = snap.data[0];
        if (lastVersion === -1) {
          // First authoritative result (possibly empty: no progress saved yet) is the baseline.
          lastVersion = row?.version ?? 0;
          return;
        }
        if (row && row.version > lastVersion) {
          lastVersion = row.version;
          if (row.device_id && row.device_id !== deviceId) cb.current(row);
        }
      });

      // Sealed queries live ~60 s: renew the same query before it expires.
      const schedule = (delay: number) => {
        clearTimeout(timer);
        if (!stopped) timer = setTimeout(renew, delay);
      };
      const renew = async () => {
        try {
          const next = await fetchSealed(bookId);
          if (!next || stopped) return;
          schedule(Math.max(0, next.sealed.expiresAt - Date.now() - RENEW_EARLY_MS));
          await sub.renew(next.sealed).catch(() => (stopped = true));
        } catch {
          schedule(RETRY_MS);
        }
      };
      schedule(Math.max(0, first.sealed.expiresAt - Date.now() - RENEW_EARLY_MS));
    })();

    return () => {
      stopped = true;
      clearTimeout(timer);
      unsubscribe();
      client?.close();
    };
  }, [bookId, deviceId, enabled]);
}
