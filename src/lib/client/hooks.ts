"use client";
import { useMutation, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { toast } from "sonner";
import type { BookCard } from "../server/books";
import type { Statistics } from "../server/statistics";
import type { Preferences } from "../preferences";
import { api, errorMessage } from "./api";

export type { BookCard };

export interface BookList {
  items: BookCard[];
  total: number;
  page: number;
  pageSize: number;
}

export interface BookDetail extends BookCard {
  language: string | null;
  pageSizes: [number, number][] | null;
  toc: TocItem[] | null;
  counts: { bookmarks: number; highlights: number; notes: number };
  totalReadingSeconds: number;
}

export interface TocItem {
  title: string;
  page: number | null;
  children: TocItem[];
}

export interface Collection {
  id: string;
  name: string;
  description: string | null;
  color: string;
  icon: string;
  bookCount: number;
  covers: string[];
  createdAt: string;
}

export interface Bookmark {
  id: string;
  bookId: string;
  pageNumber: number;
  normalizedPosition: number;
  title: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export type HighlightColor = "YELLOW" | "GREEN" | "BLUE" | "PINK" | "ORANGE" | "PURPLE";

export interface Note {
  id: string;
  bookId: string;
  highlightId: string | null;
  pageNumber: number;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface Highlight {
  id: string;
  bookId: string;
  pageNumber: number;
  highlightedText: string;
  highlightColor: HighlightColor;
  positionData: { kind: "text" | "area"; rects: { x: number; y: number; w: number; h: number }[] };
  createdAt: string;
  notes: Note[];
}

export type BookFilters = {
  q?: string;
  sort?: string;
  dir?: string;
  status?: string;
  favorite?: string;
  archived?: string;
  collectionId?: string;
  tag?: string;
  page?: number;
  pageSize?: number;
};

function qs(params: Record<string, unknown>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "" && v !== null) sp.set(k, String(v));
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export const keys = {
  books: (f?: BookFilters) => ["books", f ?? {}] as QueryKey,
  book: (id: string) => ["book", id] as QueryKey,
  collections: ["collections"] as QueryKey,
  collection: (id: string) => ["collection", id] as QueryKey,
  bookmarks: (bookId?: string) => (bookId ? ["bookmarks", bookId] : ["bookmarks"]) as QueryKey,
  highlights: (bookId?: string) => (bookId ? ["highlights", bookId] : ["highlights"]) as QueryKey,
  stats: ["statistics"] as QueryKey,
  goals: ["goals"] as QueryKey,
  prefs: ["preferences"] as QueryKey,
  me: ["me"] as QueryKey,
};

const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function useBooks(filters: BookFilters = {}, opts: { refetchInterval?: number | false } = {}) {
  return useQuery({
    queryKey: keys.books(filters),
    queryFn: () => api<BookList>(`/api/books${qs(filters)}`),
    placeholderData: (prev) => prev,
    // Poll while any visible book is still being processed.
    refetchInterval: (q) =>
      opts.refetchInterval ??
      (q.state.data?.items.some((b) => b.processingStatus === "PENDING" || b.processingStatus === "PROCESSING") ? 2000 : false),
  });
}

export function useBook(id: string) {
  return useQuery({
    queryKey: keys.book(id),
    queryFn: () => api<BookDetail>(`/api/books/${id}`),
    refetchInterval: (q) => (q.state.data && q.state.data.processingStatus !== "READY" && q.state.data.processingStatus !== "FAILED" ? 2000 : false),
  });
}

export function useCollections() {
  return useQuery({ queryKey: keys.collections, queryFn: () => api<Collection[]>("/api/collections") });
}

export function useStatistics() {
  return useQuery({ queryKey: keys.stats, queryFn: () => api<Statistics>(`/api/statistics?tz=${encodeURIComponent(tz())}`) });
}

export interface Goal {
  id: string;
  goalType: "DAILY_MINUTES" | "DAILY_PAGES" | "MONTHLY_BOOKS" | "YEARLY_BOOKS";
  targetValue: number;
  status: "ACTIVE" | "COMPLETED" | "ARCHIVED";
  startDate: string;
  endDate: string | null;
  current: number;
  period: string;
  streak: number | null;
  history: { date: string; met: boolean }[];
  percentage: number;
  achieved: boolean;
}

export function useGoals() {
  return useQuery({ queryKey: keys.goals, queryFn: () => api<Goal[]>(`/api/goals?tz=${encodeURIComponent(tz())}`) });
}

export function usePreferences() {
  return useQuery({ queryKey: keys.prefs, queryFn: () => api<Preferences>("/api/preferences"), staleTime: 5 * 60_000 });
}

export function useUpdatePreferences() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<Preferences>) => api<Preferences>("/api/preferences", { method: "PATCH", json: patch }),
    onMutate: async (patch) => {
      await qc.cancelQueries({ queryKey: keys.prefs });
      const prev = qc.getQueryData<Preferences>(keys.prefs);
      if (prev) qc.setQueryData(keys.prefs, { ...prev, ...patch });
      return { prev };
    },
    onError: (e, _p, ctx) => {
      if (ctx?.prev) qc.setQueryData(keys.prefs, ctx.prev);
      toast.error(errorMessage(e));
    },
    onSuccess: (data) => qc.setQueryData(keys.prefs, data),
  });
}

/** Optimistic book update (rename, favorite, archive, status…). */
export function useUpdateBook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...patch }: { id: string } & Partial<Pick<BookCard, "title" | "author" | "description" | "category" | "tags" | "isFavorite" | "isArchived" | "readingStatus">>) =>
      api<BookCard>(`/api/books/${id}`, { method: "PATCH", json: patch }),
    onMutate: async ({ id, ...patch }) => {
      await qc.cancelQueries({ queryKey: ["books"] });
      const snapshots = qc.getQueriesData<BookList>({ queryKey: ["books"] });
      for (const [key, data] of snapshots) {
        if (data) qc.setQueryData<BookList>(key, { ...data, items: data.items.map((b) => (b.id === id ? { ...b, ...patch } : b)) });
      }
      return { snapshots };
    },
    onError: (e, _v, ctx) => {
      ctx?.snapshots.forEach(([k, d]) => qc.setQueryData(k, d));
      toast.error(errorMessage(e));
    },
    onSettled: (_d, _e, v) => {
      void qc.invalidateQueries({ queryKey: ["books"] });
      void qc.invalidateQueries({ queryKey: keys.book(v.id) });
      void qc.invalidateQueries({ queryKey: keys.stats });
    },
  });
}

export function useDeleteBook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/api/books/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Book deleted");
      void qc.invalidateQueries({ queryKey: ["books"] });
      void qc.invalidateQueries({ queryKey: keys.collections });
      void qc.invalidateQueries({ queryKey: keys.stats });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function useBulkBooks() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { bookIds: string[]; action: string; collectionId?: string }) =>
      api<{ affected: number }>("/api/books/bulk", { method: "POST", json: body }),
    onSuccess: (r) => {
      toast.success(`Updated ${r.affected} book${r.affected === 1 ? "" : "s"}`);
      void qc.invalidateQueries({ queryKey: ["books"] });
      void qc.invalidateQueries({ queryKey: keys.collections });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function formatDuration(seconds: number) {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function relativeTime(date: string | Date | null) {
  if (!date) return "Never";
  const d = typeof date === "string" ? new Date(date) : date;
  const diff = (Date.now() - d.getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  if (diff < 60) return "Just now";
  if (diff < 3600) return rtf.format(-Math.round(diff / 60), "minute");
  if (diff < 86400) return rtf.format(-Math.round(diff / 3600), "hour");
  if (diff < 86400 * 30) return rtf.format(-Math.round(diff / 86400), "day");
  return d.toLocaleDateString();
}
