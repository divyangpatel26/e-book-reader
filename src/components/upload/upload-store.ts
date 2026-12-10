"use client";
import { useSyncExternalStore } from "react";
import { DEFAULT_MAX_UPLOAD_MB, validateUploadMeta } from "@/lib/pdf/validate";

export type UploadState = "checking" | "uploading" | "processing" | "done" | "failed" | "cancelled" | "duplicate";

export interface UploadItem {
  id: string;
  file: File;
  state: UploadState;
  progress: number; // 0..1 upload progress
  error?: string;
  bookId?: string;
  xhr?: XMLHttpRequest;
}

/** Tiny global store so uploads keep running while the user navigates around the app. */
let items: UploadItem[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function set(id: string, patch: Partial<UploadItem>) {
  items = items.map((i) => (i.id === id ? { ...i, ...patch } : i));
  emit();
}

export const uploads = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  get: () => items,
  maxBytes: DEFAULT_MAX_UPLOAD_MB * 1024 * 1024,

  add(files: File[], onUploaded?: () => void) {
    for (const file of files) {
      const item: UploadItem = { id: crypto.randomUUID(), file, state: "checking", progress: 0 };
      items = [item, ...items];
      emit();
      void start(item.id, onUploaded);
    }
  },
  cancel(id: string) {
    const it = items.find((i) => i.id === id);
    it?.xhr?.abort();
    set(id, { state: "cancelled", xhr: undefined });
  },
  retry(id: string, onUploaded?: () => void) {
    set(id, { state: "checking", progress: 0, error: undefined });
    void start(id, onUploaded);
  },
  dismiss(id: string) {
    items = items.filter((i) => i.id !== id);
    emit();
  },
  clearFinished() {
    items = items.filter((i) => i.state === "uploading" || i.state === "checking");
    emit();
  },
  markProcessed(bookId: string, ok: boolean, error?: string) {
    const it = items.find((i) => i.bookId === bookId && i.state === "processing");
    if (it) set(it.id, { state: ok ? "done" : "failed", error });
  },
};

const EMPTY: UploadItem[] = [];
const getServerSnapshot = () => EMPTY;

export function useUploads() {
  return useSyncExternalStore(uploads.subscribe, uploads.get, getServerSnapshot);
}

async function sha256(file: File) {
  const buf = await file.arrayBuffer();
  const hash = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

let config: Promise<{ mode: "stream" | "presigned" | "blob"; maxBytes: number }> | null = null;
function uploadConfig() {
  config ??= fetch("/api/uploads")
    .then((r) => r.json())
    .then((b) => {
      uploads.maxBytes = b.data.maxBytes;
      return b.data;
    })
    .catch(() => {
      config = null;
      return { mode: "stream" as const, maxBytes: uploads.maxBytes };
    });
  return config;
}

async function start(id: string, onUploaded?: () => void) {
  const item = items.find((i) => i.id === id);
  if (!item) return;
  const cfg = await uploadConfig();
  const invalid = validateUploadMeta({ name: item.file.name, size: item.file.size, type: item.file.type }, uploads.maxBytes);
  if (invalid) return set(id, { state: "failed", error: invalid.message });

  // Duplicate detection before spending bandwidth (skipped for very large files to save memory).
  let hash: string | undefined;
  if (item.file.size < 120 * 1024 * 1024) {
    try {
      hash = await sha256(item.file);
      const res = await fetch(`/api/books/check-duplicate?hash=${hash}`);
      const body = await res.json();
      if (body.data?.duplicate) {
        return set(id, { state: "duplicate", bookId: body.data.book.id, error: `"${body.data.book.title}" is already in your library.` });
      }
    } catch {
      // the server also detects duplicates after upload
    }
  }
  if (items.find((i) => i.id === id)?.state === "cancelled") return;
  if (cfg.mode === "presigned") return startDirect(id, item.file, hash, onUploaded);

  const xhr = new XMLHttpRequest();
  set(id, { state: "uploading", xhr, progress: 0 });
  xhr.open("POST", "/api/books/upload");
  xhr.setRequestHeader("Content-Type", "application/pdf");
  xhr.setRequestHeader("X-File-Name", encodeURIComponent(item.file.name));
  xhr.upload.onprogress = (e) => {
    if (e.lengthComputable) set(id, { progress: e.loaded / e.total });
  };
  xhr.onload = () => {
    let body: { data?: { id: string }; error?: { message: string; code: string; details?: { bookId?: string } } } = {};
    try {
      body = JSON.parse(xhr.responseText);
    } catch {
      // ignore
    }
    if (xhr.status === 201 && body.data) {
      set(id, { state: "processing", progress: 1, bookId: body.data.id, xhr: undefined });
      onUploaded?.();
    } else if (xhr.status === 409 && body.error?.code === "duplicate") {
      set(id, { state: "duplicate", error: body.error.message, bookId: body.error.details?.bookId, xhr: undefined });
    } else {
      set(id, { state: "failed", error: body.error?.message ?? `Upload failed (${xhr.status})`, xhr: undefined });
    }
  };
  xhr.onerror = () => set(id, { state: "failed", error: "Network error — check your connection and retry.", xhr: undefined });
  xhr.onabort = () => set(id, { state: "cancelled", xhr: undefined });
  xhr.send(item.file);
}

/** Direct-to-storage upload (S3/Supabase): reserve → PUT to presigned URL → complete. */
async function startDirect(id: string, file: File, hash: string | undefined, onUploaded?: () => void) {
  let reservation: { bookId: string; mode: "presigned" | "blob"; pathname?: string; url?: string; headers?: Record<string, string> };
  try {
    const res = await fetch("/api/uploads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileName: file.name, size: file.size, contentType: file.type || "application/pdf", hash }),
    });
    const body = await res.json();
    if (res.status === 409) return set(id, { state: "duplicate", error: body.error.message, bookId: body.error.details?.bookId });
    if (!res.ok) return set(id, { state: "failed", error: body.error?.message ?? "Upload failed" });
    reservation = body.data;
  } catch {
    return set(id, { state: "failed", error: "Network error — check your connection and retry." });
  }
  const discard = () => void fetch(`/api/books/${reservation.bookId}`, { method: "DELETE" }).catch(() => undefined);
  if (reservation.mode === "blob") return uploadToBlob(id, file, reservation.bookId, reservation.pathname!, discard, onUploaded);
  const xhr = new XMLHttpRequest();
  set(id, { state: "uploading", xhr, progress: 0 });
  xhr.open("PUT", reservation.url!);
  for (const [k, v] of Object.entries(reservation.headers ?? {})) xhr.setRequestHeader(k, v);
  xhr.upload.onprogress = (e) => e.lengthComputable && set(id, { progress: e.loaded / e.total });
  xhr.onload = async () => {
    if (xhr.status < 200 || xhr.status >= 300) {
      discard();
      return set(id, { state: "failed", error: `Storage rejected the upload (${xhr.status}).`, xhr: undefined });
    }
    const res = await fetch(`/api/books/${reservation.bookId}/complete`, { method: "POST" }).catch(() => null);
    const body = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok) return set(id, { state: "failed", error: body.error?.message ?? "Could not finish the upload.", xhr: undefined });
    set(id, { state: "processing", progress: 1, bookId: reservation.bookId, xhr: undefined });
    onUploaded?.();
  };
  xhr.onerror = () => {
    discard();
    set(id, { state: "failed", error: "Network error — check your connection and retry.", xhr: undefined });
  };
  xhr.onabort = () => {
    discard();
    set(id, { state: "cancelled", xhr: undefined });
  };
  xhr.send(file);
}

/** Vercel Blob: upload straight into the private store with a server-issued, path-scoped token. */
async function uploadToBlob(id: string, file: File, bookId: string, pathname: string, discard: () => void, onUploaded?: () => void) {
  const controller = new AbortController();
  const fakeXhr = { abort: () => controller.abort() } as unknown as XMLHttpRequest;
  set(id, { state: "uploading", progress: 0, xhr: fakeXhr });
  try {
    const { uploadPresigned } = await import("@vercel/blob/client");
    await uploadPresigned(pathname, file, {
      access: "private",
      handleUploadUrl: "/api/uploads/blob",
      clientPayload: bookId,
      contentType: "application/pdf",
      multipart: file.size > 50 * 1024 * 1024,
      abortSignal: controller.signal,
      onUploadProgress: (e) => set(id, { progress: e.percentage / 100 }),
    });
  } catch (e) {
    discard();
    if (controller.signal.aborted) return set(id, { state: "cancelled", xhr: undefined });
    return set(id, { state: "failed", error: e instanceof Error ? e.message : "Upload failed", xhr: undefined });
  }
  const res = await fetch(`/api/books/${bookId}/complete`, { method: "POST" }).catch(() => null);
  const body = res ? await res.json().catch(() => ({})) : {};
  if (!res?.ok) return set(id, { state: "failed", error: body.error?.message ?? "Could not finish the upload.", xhr: undefined });
  set(id, { state: "processing", progress: 1, bookId, xhr: undefined });
  onUploaded?.();
}
