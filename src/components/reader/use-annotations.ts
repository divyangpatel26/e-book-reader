"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiClientError, errorMessage } from "@/lib/client/api";
import { keys, type Bookmark, type Highlight, type HighlightColor, type Note } from "@/lib/client/hooks";
import { cacheGet, cacheSet } from "@/lib/client/local-db";
import { mutate } from "@/lib/client/outbox";
import type { NRect } from "@/lib/reader/geometry";

/** Fetch with an IndexedDB fallback so annotations are visible offline. */
async function cachedFetch<T>(userId: string, url: string, cacheKey: string): Promise<T> {
  try {
    const data = await api<T>(url);
    void cacheSet(userId, cacheKey, data);
    return data;
  } catch (e) {
    if (e instanceof ApiClientError && e.isNetwork) {
      const cached = await cacheGet<T>(userId, cacheKey);
      if (cached) return cached;
    }
    throw e;
  }
}

const queued = (r: { queued: boolean }) => {
  if (r.queued) toast.info("Saved offline — will sync when you reconnect.");
};

export function useBookmarks(userId: string, bookId: string) {
  const qc = useQueryClient();
  const key = keys.bookmarks(bookId);
  const query = useQuery({ queryKey: key, queryFn: () => cachedFetch<Bookmark[]>(userId, `/api/books/${bookId}/bookmarks`, `bookmarks:${bookId}`) });
  const set = (fn: (b: Bookmark[]) => Bookmark[]) => {
    const next = fn(qc.getQueryData<Bookmark[]>(key) ?? []);
    qc.setQueryData(key, next);
    void cacheSet(userId, `bookmarks:${bookId}`, next);
  };

  const add = useMutation({
    mutationFn: async (b: { pageNumber: number; normalizedPosition: number; title?: string; description?: string | null }) => {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      set((list) => [...list, { id, bookId, pageNumber: b.pageNumber, normalizedPosition: b.normalizedPosition, title: b.title || `Page ${b.pageNumber}`, description: b.description ?? null, createdAt: now, updatedAt: now }].sort((x, y) => x.pageNumber - y.pageNumber));
      queued(await mutate(userId, `/api/books/${bookId}/bookmarks`, "POST", { id, ...b }));
      return id;
    },
    onError: (e) => {
      toast.error(errorMessage(e));
      void qc.invalidateQueries({ queryKey: key });
    },
  });
  const edit = useMutation({
    mutationFn: async ({ id, ...patch }: { id: string; title?: string; description?: string | null }) => {
      set((list) => list.map((b) => (b.id === id ? { ...b, ...patch, title: patch.title ?? b.title } : b)));
      queued(await mutate(userId, `/api/bookmarks/${id}`, "PATCH", patch));
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      set((list) => list.filter((b) => b.id !== id));
      queued(await mutate(userId, `/api/bookmarks/${id}`, "DELETE"));
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return { ...query, add, edit, remove };
}

export function useHighlights(userId: string, bookId: string) {
  const qc = useQueryClient();
  const key = keys.highlights(bookId);
  const query = useQuery({ queryKey: key, queryFn: () => cachedFetch<Highlight[]>(userId, `/api/books/${bookId}/highlights`, `highlights:${bookId}`) });
  const notesQuery = useQuery({
    queryKey: ["notes", bookId],
    queryFn: () => cachedFetch<Note[]>(userId, `/api/books/${bookId}/notes`, `notes:${bookId}`),
  });
  const set = (fn: (h: Highlight[]) => Highlight[]) => {
    const next = fn(qc.getQueryData<Highlight[]>(key) ?? []);
    qc.setQueryData(key, next);
    void cacheSet(userId, `highlights:${bookId}`, next);
  };
  const setNotes = (fn: (n: Note[]) => Note[]) => {
    const next = fn(qc.getQueryData<Note[]>(["notes", bookId]) ?? []);
    qc.setQueryData(["notes", bookId], next);
    void cacheSet(userId, `notes:${bookId}`, next);
  };

  const add = useMutation({
    mutationFn: async (h: { pageNumber: number; highlightedText: string; highlightColor: HighlightColor; rects: NRect[]; kind: "text" | "area"; note?: string }) => {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const positionData = { kind: h.kind, rects: h.rects };
      const notes: Note[] = h.note ? [{ id: crypto.randomUUID(), bookId, highlightId: id, pageNumber: h.pageNumber, content: h.note, createdAt: now, updatedAt: now }] : [];
      set((list) => [...list, { id, bookId, pageNumber: h.pageNumber, highlightedText: h.highlightedText, highlightColor: h.highlightColor, positionData, createdAt: now, notes }]);
      queued(await mutate(userId, `/api/books/${bookId}/highlights`, "POST", { id, pageNumber: h.pageNumber, highlightedText: h.highlightedText, highlightColor: h.highlightColor, positionData, note: h.note }));
      if (navigator.onLine) void qc.invalidateQueries({ queryKey: key });
      return id;
    },
    onError: (e) => {
      toast.error(errorMessage(e));
      void qc.invalidateQueries({ queryKey: key });
    },
  });
  const recolor = useMutation({
    mutationFn: async ({ id, color }: { id: string; color: HighlightColor }) => {
      set((list) => list.map((h) => (h.id === id ? { ...h, highlightColor: color } : h)));
      queued(await mutate(userId, `/api/highlights/${id}`, "PATCH", { highlightColor: color }));
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      set((list) => list.filter((h) => h.id !== id));
      queued(await mutate(userId, `/api/highlights/${id}`, "DELETE"));
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const addNote = useMutation({
    mutationFn: async (n: { pageNumber: number; content: string; highlightId?: string | null }) => {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const note: Note = { id, bookId, highlightId: n.highlightId ?? null, pageNumber: n.pageNumber, content: n.content, createdAt: now, updatedAt: now };
      if (n.highlightId) set((list) => list.map((h) => (h.id === n.highlightId ? { ...h, notes: [...h.notes, note] } : h)));
      else setNotes((list) => [...list, note]);
      queued(await mutate(userId, `/api/books/${bookId}/notes`, "POST", { id, ...n }));
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const editNote = useMutation({
    mutationFn: async ({ id, content }: { id: string; content: string }) => {
      set((list) => list.map((h) => ({ ...h, notes: h.notes.map((n) => (n.id === id ? { ...n, content } : n)) })));
      setNotes((list) => list.map((n) => (n.id === id ? { ...n, content } : n)));
      queued(await mutate(userId, `/api/notes/${id}`, "PATCH", { content }));
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const removeNote = useMutation({
    mutationFn: async (id: string) => {
      set((list) => list.map((h) => ({ ...h, notes: h.notes.filter((n) => n.id !== id) })));
      setNotes((list) => list.filter((n) => n.id !== id));
      queued(await mutate(userId, `/api/notes/${id}`, "DELETE"));
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const pageNotes = (notesQuery.data ?? []).filter((n) => !n.highlightId);
  return { ...query, pageNotes, add, recolor, remove, addNote, editNote, removeNote };
}
