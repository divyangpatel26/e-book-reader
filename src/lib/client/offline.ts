"use client";
import { toast } from "sonner";
import type { BookCard } from "../server/books";
import { api, errorMessage } from "./api";
import { cacheSet, saveOfflineBook } from "./local-db";

/** Downloads the original PDF into IndexedDB (plus book details) so it can be read offline. */
export async function downloadForOffline(userId: string, book: Pick<BookCard, "id" | "title" | "author">) {
  const id = toast.loading(`Downloading “${book.title}” for offline reading…`);
  try {
    const [{ url }, detail] = await Promise.all([
      api<{ url: string }>(`/api/books/${book.id}/file`),
      api(`/api/books/${book.id}`),
    ]);
    const res = await fetch(url, { credentials: "same-origin" });
    if (!res.ok) throw new Error(`Download failed (${res.status})`);
    const blob = await res.blob();
    await saveOfflineBook(userId, { bookId: book.id, title: book.title, author: book.author, size: blob.size, savedAt: Date.now(), data: blob });
    await cacheSet(userId, `book:${book.id}`, detail);
    await navigator.storage?.persist?.().catch(() => false);
    toast.success(`“${book.title}” is available offline`, { id });
  } catch (e) {
    toast.error(errorMessage(e), { id });
  }
}
