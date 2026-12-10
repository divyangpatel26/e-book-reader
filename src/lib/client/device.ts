"use client";

const DEVICE_KEY = "folio:device-id";

/** Stable per-browser id used to tell this device's writes apart from other devices'. */
export function getDeviceId(): string {
  if (typeof window === "undefined") return "server";
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

export function getDeviceType(): "desktop" | "tablet" | "mobile" {
  if (typeof window === "undefined") return "desktop";
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const w = Math.min(window.screen.width, window.screen.height);
  if (coarse && w < 600) return "mobile";
  if (coarse) return "tablet";
  return "desktop";
}
