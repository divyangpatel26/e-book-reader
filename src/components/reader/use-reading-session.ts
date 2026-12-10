"use client";
import { useEffect, useRef } from "react";
import { getDeviceType } from "@/lib/client/device";
import { mutate } from "@/lib/client/outbox";
import { ReadingTimer } from "@/lib/client/reading-timer";

const HEARTBEAT_MS = 30_000;

/**
 * Records a reading session for statistics: active time (pauses when the tab is
 * hidden or the reader is idle) and pages actually read. Heartbeats carry
 * absolute totals so retries/offline replays are idempotent.
 */
export function useReadingSession(userId: string, bookId: string, page: number, idleTimeoutSeconds: number, enabled: boolean) {
  const timer = useRef<ReadingTimer | null>(null);
  const sessionId = useRef<string>("");

  useEffect(() => {
    if (!enabled) return;
    const id = crypto.randomUUID();
    sessionId.current = id;
    const t = new ReadingTimer({ idleTimeoutMs: idleTimeoutSeconds * 1000 });
    timer.current = t;
    void mutate(userId, "/api/sessions", "POST", { id, bookId, deviceType: getDeviceType(), sessionStart: new Date().toISOString() }).catch(() => undefined);

    const payload = () => ({ activeDurationSeconds: t.activeSeconds, pagesVisited: [...t.pagesRead] });
    let lastSent = "";
    const beat = () => {
      const body = payload();
      const sig = JSON.stringify(body);
      if (sig === lastSent || body.activeDurationSeconds === 0) return;
      lastSent = sig;
      void mutate(userId, `/api/sessions/${id}`, "PATCH", body, { dedupeKey: `session:${id}` }).catch(() => undefined);
    };
    const interval = setInterval(beat, HEARTBEAT_MS);

    const activity = () => t.activity();
    const events = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;
    for (const e of events) window.addEventListener(e, activity, { passive: true, capture: true });
    const onVis = () => {
      t.setVisible(document.visibilityState === "visible");
      if (document.visibilityState === "hidden") finalBeat();
    };
    const finalBeat = () => {
      const body = payload();
      if (!body.activeDurationSeconds) return;
      try {
        void fetch(`/api/sessions/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: true });
      } catch {
        // offline: the periodic heartbeat is already queued in the outbox
      }
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", finalBeat);

    return () => {
      clearInterval(interval);
      beat();
      for (const e of events) window.removeEventListener(e, activity, { capture: true });
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", finalBeat);
    };
  }, [userId, bookId, enabled, idleTimeoutSeconds]);

  useEffect(() => {
    timer.current?.setPage(page);
  }, [page]);
}
