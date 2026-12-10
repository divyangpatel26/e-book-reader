"use client";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft, Bookmark, BookmarkPlus, ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, CloudDownload, Eye, EyeOff, Highlighter,
  List, Loader2, Maximize, Minimize, Minus, MoreHorizontal, MoveHorizontal, Plus, RotateCw, Search, Settings2, StickyNote, Square,
} from "lucide-react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api, ApiClientError, errorMessage } from "@/lib/client/api";
import { getDeviceId } from "@/lib/client/device";
import { keys, type BookDetail, type Bookmark as BookmarkT, type Highlight, type HighlightColor } from "@/lib/client/hooks";
import { cacheGet, cacheSet, claimLocalData, getLocalProgress, getOfflineBook, putLocalProgress } from "@/lib/client/local-db";
import { downloadForOffline } from "@/lib/client/offline";
import { flushOutbox } from "@/lib/client/outbox";
import { createBrowserProgressStore, ProgressSync, readBestLocal, type ConflictInfo, type SyncStatus } from "@/lib/client/progress-sync";
import { DEFAULT_PREFERENCES, type Preferences } from "@/lib/preferences";
import { computePercentage, resolveInitialPosition, serverToPosition, type ReadingMode, type ServerProgress } from "@/lib/progress/core";
import { fitScale, mergeLineRects, normalizeRotation, unrotateRect, type NRect, type Rotation } from "@/lib/reader/geometry";
import { buildMatcher } from "@/lib/search";
import { cn } from "@/lib/utils";
import type { PageSearch } from "./pdf-page";
import { openDocument, type PDFDocumentProxy } from "./pdfjs";
import { HighlightPopover, SelectionPopover, SyncIndicator } from "./reader-chrome";
import { MODES, ReaderSettings } from "./reader-settings";
import { ReaderSidebar, type Panel, type SearchState } from "./reader-sidebar";
import { ReflowView } from "./reflow-view";
import { useBookmarks, useHighlights } from "./use-annotations";
import { useLiveProgress } from "./use-live-progress";
import { useReadingSession } from "./use-reading-session";
import { ContinuousView, PagedView, type ViewHandle } from "./views";

type LoadState =
  | { kind: "loading"; message: string }
  | { kind: "error"; message: string; retry?: boolean }
  | { kind: "ready" };

const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];

export function ReaderApp({ bookId, userId }: { bookId: string; userId: string }) {
  const qc = useQueryClient();
  const { setTheme } = useTheme();
  const deviceId = useMemo(() => getDeviceId(), []);
  const [state, setState] = useState<LoadState>({ kind: "loading", message: "Opening book…" });
  const [book, setBook] = useState<BookDetail | null>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [prefs, setPrefs] = useState<Preferences>(DEFAULT_PREFERENCES);
  const [initial, setInitial] = useState<{ page: number; offset: number } | null>(null);
  const [mode, setModeState] = useState<ReadingMode>("continuous");
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState<Rotation>(0);
  const [page, setPage] = useState(1);
  const [offset, setOffset] = useState(0);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [panel, setPanel] = useState<Panel | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [status, setStatus] = useState<SyncStatus>("idle");
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [conflict, setConflict] = useState<(ConflictInfo & { atPage: number }) | null>(null);
  const [areaMode, setAreaMode] = useState(false);
  const [selection, setSelection] = useState<{ anchor: { x: number; y: number }; items: { pageNumber: number; text: string; rects: NRect[] }[] } | null>(null);
  const [openHl, setOpenHl] = useState<{ h: Highlight; anchor: { x: number; y: number } } | null>(null);
  const [bookmarkDialog, setBookmarkDialog] = useState<{ edit?: BookmarkT } | null>(null);
  const [noteDialog, setNoteDialog] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [chromeVisible, setChromeVisible] = useState(true);
  const [isDesktop, setIsDesktop] = useState(true);
  const [search, setSearch] = useState<SearchState>({ query: "", caseSensitive: false, wholeWord: false, hits: [], active: 0, total: 0, loading: false, searchable: true, truncated: false });

  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<ViewHandle>(null);
  const syncRef = useRef<ProgressSync | null>(null);
  const loadTask = useRef<{ destroy(): Promise<void> } | null>(null);
  const posRef = useRef({ page: 1, offset: 0, anchor: null as string | null });
  const loadGen = useRef(0);

  const bookmarks = useBookmarks(userId, bookId);
  const highlights = useHighlights(userId, bookId);

  // ── Load book, preferences, position and the PDF ──
  const load = useCallback(async () => {
    const gen = ++loadGen.current;
    const stale = () => gen !== loadGen.current;
    setState({ kind: "loading", message: "Opening book…" });
    await claimLocalData(userId);
    let detail: BookDetail | null = null;
    let offline = false;
    try {
      detail = await api<BookDetail>(`/api/books/${bookId}`);
      void cacheSet(userId, `book:${bookId}`, detail);
    } catch (e) {
      if (e instanceof ApiClientError && e.isNetwork) {
        detail = await cacheGet<BookDetail>(userId, `book:${bookId}`);
        offline = true;
      } else if (e instanceof ApiClientError && e.status === 404) {
        return setState({ kind: "error", message: "This book doesn't exist or you don't have access to it." });
      } else {
        return setState({ kind: "error", message: errorMessage(e), retry: true });
      }
    }
    if (stale()) return;
    if (!detail) return setState({ kind: "error", message: "You're offline and this book hasn't been downloaded for offline reading.", retry: true });
    if (detail.processingStatus !== "READY") {
      return setState({ kind: "error", message: detail.processingStatus === "FAILED" ? detail.processingError ?? "Processing failed." : "This book is still being processed. It will open as soon as it's ready.", retry: true });
    }
    setBook(detail);

    // Preferences (synced, with offline cache)
    let p: Preferences = DEFAULT_PREFERENCES;
    try {
      p = await api<Preferences>("/api/preferences");
      void cacheSet(userId, "prefs", p);
    } catch {
      p = (await cacheGet<Preferences>(userId, "prefs")) ?? DEFAULT_PREFERENCES;
    }
    setPrefs(p);
    qc.setQueryData(keys.prefs, p);

    // Reading position: server record + local copy → newest wins, conflicts surfaced.
    let server: ServerProgress | null = null;
    if (!offline) server = await api<ServerProgress | null>(`/api/books/${bookId}/progress`).catch(() => null);
    const store = createBrowserProgressStore(userId, { get: getLocalProgress, put: putLocalProgress });
    const local = await readBestLocal(store, bookId);
    if (stale()) return;
    const resolution = resolveInitialPosition(server, local, deviceId);
    let startPos = resolution.position ?? { page: 1, offset: 0, zoom: p.defaultZoomLevel, mode: p.defaultReadingMode as ReadingMode };
    // Deep link from a bookmark/highlight (?page=&offset=) is an explicit navigation.
    const qs = new URLSearchParams(window.location.search);
    const linkPage = Number(qs.get("page"));
    const deepLinked = Number.isInteger(linkPage) && linkPage >= 1 && linkPage <= detail.totalPages;
    if (deepLinked) {
      startPos = { ...startPos, page: linkPage, offset: Math.min(Math.max(Number(qs.get("offset")) || 0, 0), 0.9999) };
      window.history.replaceState(null, "", window.location.pathname);
    }
    const m = (startPos.mode === "reflow" && !detail.hasTextLayer ? "continuous" : startPos.mode) as ReadingMode;
    setModeState(m);
    setZoom(startPos.zoom || 1);
    setPage(startPos.page);
    setOffset(startPos.offset);
    posRef.current = { page: startPos.page, offset: startPos.offset, anchor: startPos.textAnchor ?? null };

    syncRef.current?.destroy();
    const sync = new ProgressSync({
      bookId,
      deviceId,
      store,
      onStatus: (s, d) => {
        setStatus(s);
        if (d?.lastSyncedAt) setLastSyncedAt(d.lastSyncedAt);
      },
      onConflict: (c) => setConflict({ ...c, atPage: posRef.current.page }),
      onServerUpdate: () => void qc.invalidateQueries({ queryKey: ["books"] }),
    });
    syncRef.current = sync;
    if (resolution.conflict) {
      const { server: s, local: l } = resolution.conflict;
      sync.start(s, null);
      if (resolution.source === "local") {
        sync.update(l.position);
        toast.info(`On another device you were on page ${s.currentPage}.`, {
          duration: 12000,
          action: { label: `Go to page ${s.currentPage}`, onClick: () => viewRef.current?.goTo(s.currentPage, s.normalizedScrollPosition) },
        });
      } else {
        toast.info(`Opened at page ${s.currentPage}, your latest position from another device.`, {
          description: `This device had page ${l.position.page} saved.`,
          duration: 12000,
          action: { label: `Go to page ${l.position.page}`, onClick: () => viewRef.current?.goTo(l.position.page, l.position.offset) },
        });
      }
    } else {
      sync.start(server, local && !local.synced ? local : null);
    }
    if (deepLinked) sync.update(startPos);

    // PDF: offline copy if downloaded, otherwise stream via signed URL + range requests.
    setState({ kind: "loading", message: "Loading pages…" });
    try {
      const off = await getOfflineBook(userId, bookId);
      let opened;
      if (off) {
        opened = await openDocument({ data: new Uint8Array(await off.data.arrayBuffer()) });
      } else {
        if (offline) throw new Error("offline");
        const { url } = await api<{ url: string }>(`/api/books/${bookId}/file`);
        opened = await openDocument({ url });
      }
      if (stale()) {
        void opened.task.destroy();
        return;
      }
      loadTask.current = opened.task;
      setDoc(opened.doc);
      setInitial({ page: startPos.page, offset: startPos.offset });
      setState({ kind: "ready" });
    } catch (e) {
      setState({
        kind: "error",
        message: (e as Error).message === "offline" ? "You're offline and this book hasn't been downloaded for offline reading." : "The PDF couldn't be loaded. Check your connection and try again.",
        retry: true,
      });
    }
  }, [bookId, userId, deviceId, qc]);

  useEffect(() => {
    // Data loading effect; load() guards against stale runs with a generation counter.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    return () => {
      loadGen.current++;
      syncRef.current?.destroy();
      syncRef.current = null;
      const task = loadTask.current;
      loadTask.current = null;
      setDoc(null);
      void task?.destroy().catch(() => undefined);
    };
  }, [load]);

  // Apply the reading theme (synced preference).
  useEffect(() => {
    // next-themes is an external store; syncing it from synced preferences is intended.
    setTheme(prefs.theme);
  }, [prefs.theme, setTheme]);

  // ── Lifecycle: final sync on hide/close, resync on reconnect, check other devices on return ──
  useEffect(() => {
    const onHide = () => syncRef.current?.flushOnExit();
    const onVisible = async () => {
      if (document.visibilityState === "hidden") return onHide();
      const sync = syncRef.current;
      if (!sync || !navigator.onLine) return;
      const server = await api<ServerProgress | null>(`/api/books/${bookId}/progress`).catch(() => null);
      if (server && server.deviceId !== deviceId && server.version > sync.version && server.currentPage !== posRef.current.page) {
        toast.info(`You read up to page ${server.currentPage} on another device.`, {
          duration: 15000,
          action: {
            label: "Jump there",
            onClick: () => {
              sync.resolveConflict("server", server);
              viewRef.current?.goTo(server.currentPage, server.normalizedScrollPosition);
            },
          },
        });
      }
    };
    const onOnline = () => {
      syncRef.current?.onOnline();
      void flushOutbox(userId);
    };
    window.addEventListener("pagehide", onHide);
    window.addEventListener("beforeunload", onHide);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", () => setStatus("offline"));
    return () => {
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("beforeunload", onHide);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, [bookId, deviceId, userId]);

  // ── Stage size ──
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    const mq = window.matchMedia("(min-width: 1024px)");
    setIsDesktop(mq.matches);
    const onMq = () => setIsDesktop(mq.matches);
    mq.addEventListener("change", onMq);
    return () => {
      ro.disconnect();
      mq.removeEventListener("change", onMq);
    };
  }, [state.kind]);

  const totalPages = book?.totalPages ?? 0;
  const pageSizes = useMemo<[number, number][]>(() => book?.pageSizes ?? Array.from({ length: totalPages }, () => [612, 792]), [book, totalPages]);
  const fit = prefs.fitMode === "custom" ? "width" : prefs.fitMode;
  const baseScale = useMemo(
    () =>
      size.w
        ? fitScale({ pageSizes, rotation, containerWidth: size.w, containerHeight: size.h, maxWidth: prefs.readerWidth, fit: mode === "continuous" ? fit : fit === "width" && mode !== "double" ? "width" : "page", pagesPerRow: mode === "double" ? 2 : 1 })
        : 1,
    [size.w, size.h, pageSizes, rotation, prefs.readerWidth, fit, mode],
  );
  const scale = Math.max(0.1, baseScale * zoom);

  // ── Position updates from views ──
  const onPosition = useCallback(
    (p: number, off: number, anchor?: string) => {
      posRef.current = { page: p, offset: off, anchor: anchor ?? null };
      setPage((cur) => (cur === p ? cur : p));
      setOffset(Math.round(off * 100) / 100);
      syncRef.current?.update({ page: p, offset: off, zoom, mode, textAnchor: anchor ?? null });
      // Continuing to read on this device after a conflict prompt means "keep my position".
      setConflict((c) => {
        if (c && Math.abs(p - c.atPage) >= 2) {
          syncRef.current?.resolveConflict("local", c.server);
          return null;
        }
        return c;
      });
    },
    [zoom, mode],
  );

  // Persist zoom/mode changes as part of the position.
  useEffect(() => {
    if (state.kind !== "ready") return;
    syncRef.current?.update({ page: posRef.current.page, offset: posRef.current.offset, zoom, mode, textAnchor: posRef.current.anchor });
  }, [zoom, mode, state.kind]);

  useReadingSession(userId, bookId, page, prefs.idleTimeoutSeconds, state.kind === "ready");

  // Neon Realtime: hear about other devices' progress the moment it's saved.
  const [liveStatus, setLiveStatus] = useState<string>("off");
  useLiveProgress(
    bookId,
    deviceId,
    state.kind === "ready",
    (row) => {
      if (row.current_page === posRef.current.page) return;
      const server: ServerProgress = {
        currentPage: row.current_page,
        normalizedScrollPosition: row.normalized_scroll_position,
        progressPercentage: 0,
        zoomLevel: zoom,
        readingMode: row.reading_mode,
        textAnchor: null,
        version: row.version,
        lastReadAt: row.last_read_at,
        deviceId: row.device_id,
        completedAt: null,
      };
      toast.info(`You're on page ${row.current_page} on another device.`, {
        id: "live-progress",
        duration: 15000,
        action: {
          label: "Jump there",
          onClick: () => {
            syncRef.current?.resolveConflict("server", server);
            viewRef.current?.goTo(row.current_page, row.normalized_scroll_position);
          },
        },
      });
    },
    setLiveStatus,
  );

  // ── Preferences ──
  const updatePrefs = useCallback(
    (patch: Partial<Preferences>) => {
      setPrefs((p) => {
        const next = { ...p, ...patch };
        void cacheSet(userId, "prefs", next);
        qc.setQueryData(keys.prefs, next);
        return next;
      });
      void api("/api/preferences", { method: "PATCH", json: patch }).catch(() => undefined);
    },
    [qc, userId],
  );

  const setMode = (m: ReadingMode) => {
    initialFromCurrent();
    setModeState(m);
    updatePrefs({ defaultReadingMode: m });
  };
  const initialFromCurrent = () => setInitial({ page: posRef.current.page, offset: posRef.current.offset });

  // ── Navigation ──
  const goTo = useCallback(
    (p: number, off = 0) => {
      const target = Math.min(Math.max(1, Math.round(p)), totalPages || 1);
      viewRef.current?.goTo(target, off, { smooth: false });
      if (!isDesktop) setPanel(null);
    },
    [totalPages, isDesktop],
  );
  const next = () => (mode === "continuous" ? goTo(posRef.current.page + 1) : viewRef.current?.next());
  const prev = () => (mode === "continuous" ? goTo(posRef.current.page - 1) : viewRef.current?.prev());
  const zoomBy = (dir: 1 | -1) => {
    setZoom((z) => {
      const i = ZOOM_STEPS.findIndex((s) => s >= z - 0.001);
      const ni = Math.min(Math.max((i === -1 ? ZOOM_STEPS.length - 1 : i) + dir, 0), ZOOM_STEPS.length - 1);
      return ZOOM_STEPS[ni];
    });
  };
  const fitTo = (f: "width" | "page") => {
    updatePrefs({ fitMode: f });
    setZoom(1);
  };
  const rotate = () => setRotation((r) => normalizeRotation(r + 90));

  // ── Annotations ──
  const highlightsByPage = useMemo(() => {
    const m = new Map<number, Highlight[]>();
    for (const h of highlights.data ?? []) m.set(h.pageNumber, [...(m.get(h.pageNumber) ?? []), h]);
    return m;
  }, [highlights.data]);
  const bookmarkedHere = (bookmarks.data ?? []).find((b) => b.pageNumber === page);

  const quickBookmark = () => {
    if (bookmarkedHere) return setBookmarkDialog({ edit: bookmarkedHere });
    const chapter = findChapter(book?.toc ?? null, page);
    bookmarks.add.mutate({ pageNumber: page, normalizedPosition: posRef.current.offset, title: chapter ? `${chapter} — p. ${page}` : `Page ${page}` });
    toast.success(`Bookmarked page ${page}`, { action: { label: "Edit", onClick: () => setBookmarkDialog({}) } });
  };

  const captureSelection = useCallback(() => {
    const sel = window.getSelection();
    const root = stageRef.current;
    if (!sel || sel.isCollapsed || !sel.rangeCount || !root) return setSelection(null);
    const range = sel.getRangeAt(0);
    if (!root.contains(range.commonAncestorContainer)) return;
    const pageEls = Array.from(root.querySelectorAll<HTMLElement>("[data-page-number]")).filter((el) => range.intersectsNode(el) && el.closest(".pointer-events-none") === null);
    const items = pageEls
      .map((el) => {
        const tl = el.querySelector(".textLayer");
        if (!tl) return null;
        const r = document.createRange();
        r.selectNodeContents(tl);
        if (range.compareBoundaryPoints(Range.START_TO_START, r) > 0) r.setStart(range.startContainer, range.startOffset);
        if (range.compareBoundaryPoints(Range.END_TO_END, r) < 0) r.setEnd(range.endContainer, range.endOffset);
        const pr = el.getBoundingClientRect();
        const rects = Array.from(r.getClientRects())
          .filter((c) => c.width > 1 && c.height > 1 && c.right > pr.left && c.left < pr.right && c.bottom > pr.top && c.top < pr.bottom)
          .map((c) => unrotateRect({ x: (c.left - pr.left) / pr.width, y: (c.top - pr.top) / pr.height, w: c.width / pr.width, h: c.height / pr.height }, rotation));
        return { pageNumber: Number(el.dataset.pageNumber), text: r.toString().replace(/\s+/g, " ").trim(), rects: mergeLineRects(rects) };
      })
      .filter((x): x is { pageNumber: number; text: string; rects: NRect[] } => Boolean(x && x.text && x.rects.length));
    if (!items.length) return setSelection(null);
    const last = range.getClientRects();
    const lr = last[last.length - 1] ?? range.getBoundingClientRect();
    setSelection({ anchor: { x: lr.left + lr.width / 2, y: lr.bottom + 10 }, items });
  }, [rotation]);

  const createHighlight = (color: HighlightColor, note?: string) => {
    if (!selection) return;
    for (const it of selection.items) {
      highlights.add.mutate({ pageNumber: it.pageNumber, highlightedText: it.text, highlightColor: color, rects: it.rects, kind: "text", note });
    }
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  };

  const onAreaCreate = useCallback(
    (p: number, rect: NRect) => {
      highlights.add.mutate({ pageNumber: p, highlightedText: "", highlightColor: "YELLOW", rects: [rect], kind: "area" });
      toast.success(`Area highlighted on page ${p}`, { description: "Click it to change the colour or add a note." });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const onHighlightClick = useCallback((h: Highlight, r: DOMRect) => setOpenHl({ h, anchor: { x: r.left + r.width / 2, y: r.bottom + 8 } }), []);

  // ── Search ──
  const runSearch = async (query: string, opts: { caseSensitive: boolean; wholeWord: boolean }) => {
    setSearch((s) => ({ ...s, query, ...opts, loading: true }));
    try {
      const r = await api<{ hits: SearchState["hits"]; totalMatches: number; searchable: boolean; truncated: boolean }>(
        `/api/books/${bookId}/search?q=${encodeURIComponent(query)}&caseSensitive=${opts.caseSensitive}&wholeWord=${opts.wholeWord}`,
      );
      setSearch({ query, ...opts, hits: r.hits, total: r.totalMatches, active: 0, loading: false, searchable: r.searchable, truncated: r.truncated });
      if (r.hits[0]) goTo(r.hits[0].page);
    } catch (e) {
      setSearch((s) => ({ ...s, loading: false }));
      toast.error(errorMessage(e));
    }
  };
  const jumpToHit = (i: number) => {
    const h = search.hits[i];
    if (!h) return;
    setSearch((s) => ({ ...s, active: i }));
    goTo(h.page);
  };
  const searchRe = useMemo(() => (search.query ? buildMatcher(search.query, search) : null), [search]);
  const activeHit = search.hits[search.active];
  const searchCache = useRef(new Map<string, PageSearch>());
  const searchFor = useCallback(
    (p: number): PageSearch | null => {
      if (!searchRe) return null;
      const active = activeHit && activeHit.page === p ? activeHit.index : null;
      const k = `${searchRe.source}|${searchRe.flags}|${p}|${active}`;
      let v = searchCache.current.get(k);
      if (!v) {
        v = { re: searchRe, active };
        searchCache.current.set(k, v);
      }
      return v;
    },
    [searchRe, activeHit],
  );

  // ── Fullscreen + auto-hiding chrome ──
  useEffect(() => {
    const on = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void rootRef.current?.requestFullscreen?.().catch(() => toast.error("Full screen isn't available here."));
  };
  const autoHide = focusMode || (prefs.toolbarAutoHide && fullscreen);
  const chromeShown = !autoHide || chromeVisible;
  useEffect(() => {
    if (!autoHide) return;
    let t = setTimeout(() => setChromeVisible(false), 2500);
    const onMove = (e: PointerEvent) => {
      const nearEdge = e.clientY < 90 || e.clientY > window.innerHeight - 90;
      if (nearEdge || e.pointerType !== "mouse") {
        setChromeVisible(true);
        clearTimeout(t);
        t = setTimeout(() => setChromeVisible(false), 3000);
      }
    };
    window.addEventListener("pointermove", onMove);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pointermove", onMove);
    };
  }, [autoHide]);

  // ── Keyboard ──
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable=true], [role=dialog]")) return;
      const paged = mode !== "continuous" && mode !== "reflow";
      if ((e.metaKey || e.ctrlKey) && e.key === "f") {
        e.preventDefault();
        setPanel("search");
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      switch (e.key) {
        case "ArrowRight":
        case "PageDown":
          if (paged || e.key === "ArrowRight") { e.preventDefault(); next(); }
          break;
        case " ":
          if (paged) { e.preventDefault(); if (e.shiftKey) prev(); else next(); }
          break;
        case "ArrowLeft":
        case "PageUp":
          if (paged || e.key === "ArrowLeft") { e.preventDefault(); prev(); }
          break;
        case "Home": e.preventDefault(); goTo(1); break;
        case "End": e.preventDefault(); goTo(totalPages); break;
        case "+": case "=": e.preventDefault(); zoomBy(1); break;
        case "-": e.preventDefault(); zoomBy(-1); break;
        case "0": fitTo("width"); break;
        case "f": toggleFullscreen(); break;
        case "d": setFocusMode((v) => !v); break;
        case "b": quickBookmark(); break;
        case "r": rotate(); break;
        case "a": setAreaMode((v) => !v); break;
        case "t": setPanel((p) => (p === "contents" ? null : "contents")); break;
        case "/": e.preventDefault(); setPanel("search"); break;
        case "Escape":
          setSelection(null);
          setOpenHl(null);
          setAreaMode(false);
          if (panel) setPanel(null);
          else if (focusMode) setFocusMode(false);
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ── Render ──
  const pct = computePercentage(page, offset, totalPages);
  const exportBase = `/api/export?bookId=${bookId}`;

  if (state.kind !== "ready" || !book || !doc || !initial) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        {state.kind === "error" ? (
          <>
            <p className="max-w-md text-lg">{state.message}</p>
            <div className="flex gap-2">
              <Button asChild variant="outline">
                <Link href="/library">Back to library</Link>
              </Button>
              {state.retry && <Button onClick={() => void load()}>Try again</Button>}
            </div>
          </>
        ) : (
          <>
            <Loader2 className="size-6 animate-spin text-primary" />
            <p className="text-muted-foreground">{state.kind === "loading" ? state.message : ""}</p>
          </>
        )}
      </div>
    );
  }

  const viewProps = {
    doc,
    pageSizes,
    scale,
    rotation,
    gap: prefs.pageSpacing,
    initial,
    onPosition,
    highlightsByPage,
    searchFor,
    areaMode,
    onAreaCreate,
    onHighlightClick,
    transition: prefs.pageTransition,
  };

  const sidebar = panel && (
    <ReaderSidebar
      panel={panel}
      setPanel={setPanel}
      onClose={() => setPanel(null)}
      doc={doc}
      docKey={bookId}
      totalPages={totalPages}
      currentPage={page}
      toc={book.toc}
      goTo={goTo}
      bookmarks={bookmarks.data ?? []}
      onEditBookmark={(b) => setBookmarkDialog({ edit: b })}
      onDeleteBookmark={(id) => bookmarks.remove.mutate(id)}
      highlights={highlights.data ?? []}
      pageNotes={highlights.pageNotes}
      onEditNote={(id, content) => highlights.editNote.mutate({ id, content })}
      onDeleteNote={(id) => highlights.removeNote.mutate(id)}
      onDeleteHighlight={(id) => highlights.remove.mutate(id)}
      onAddNoteToHighlight={(h, content) => highlights.addNote.mutate({ pageNumber: h.pageNumber, content, highlightId: h.id })}
      exportBase={exportBase}
      search={search}
      onSearch={runSearch}
      onSearchJump={jumpToHit}
    />
  );


  return (
    <div ref={rootRef} className="reader-surface fixed inset-0 flex flex-col overflow-hidden" style={{ ["--reader-brightness" as string]: prefs.brightness }} data-testid="reader">
      {/* Top toolbar */}
      <header
        className={cn(
          "z-30 flex h-14 shrink-0 items-center gap-1 border-b bg-background/92 px-2 backdrop-blur transition-[margin,opacity] duration-300 sm:px-3",
          !chromeShown && "pointer-events-none -mt-14 opacity-0",
        )}
      >
        <Tool label="Back to library" onClick={() => (window.location.href = "/library")}>
          <ArrowLeft />
        </Tool>
        <div className="mr-2 ml-1 min-w-0 flex-1">
          <h1 className="truncate text-sm font-medium" title={book.title}>{book.title}</h1>
          <div className="flex items-center gap-2">
            {book.author && <p className="hidden truncate text-xs text-muted-foreground sm:block">{book.author}</p>}
            <SyncIndicator status={status} lastSyncedAt={lastSyncedAt} />
            <span className="sr-only" data-testid="live-status" data-status={liveStatus} />
          </div>
        </div>
        <Tool label="Contents & panels" kbd="T" onClick={() => setPanel((p) => (p ? null : "contents"))} active={Boolean(panel) && panel !== "search"}>
          <List />
        </Tool>
        <Tool label="Search in book" kbd="/" onClick={() => setPanel((p) => (p === "search" ? null : "search"))} active={panel === "search"}>
          <Search />
        </Tool>
        <Tool label={bookmarkedHere ? "Edit bookmark" : "Bookmark this page"} kbd="B" onClick={quickBookmark} active={Boolean(bookmarkedHere)}>
          {bookmarkedHere ? <Bookmark className="fill-current text-primary" /> : <BookmarkPlus />}
        </Tool>
        <div className="hidden items-center gap-1 md:flex">
          <Tool label="Area highlight (for scanned pages)" kbd="A" onClick={() => setAreaMode((v) => !v)} active={areaMode}>
            {areaMode ? <Square /> : <Highlighter />}
          </Tool>
          <Tool label="Add note to this page" onClick={() => setNoteDialog(true)}>
            <StickyNote />
          </Tool>
          <div className="mx-1 h-6 w-px bg-border" />
          {mode !== "reflow" && (
            <>
              <Tool label="Zoom out" kbd="−" onClick={() => zoomBy(-1)}>
                <Minus />
              </Tool>
              <button className="w-12 rounded text-center text-xs tabular-nums hover:bg-accent" onClick={() => fitTo("width")} aria-label="Reset zoom">
                {Math.round(zoom * 100)}%
              </button>
              <Tool label="Zoom in" kbd="+" onClick={() => zoomBy(1)}>
                <Plus />
              </Tool>
              <Tool label="Fit to width" kbd="0" onClick={() => fitTo("width")} active={prefs.fitMode !== "page" && zoom === 1}>
                <MoveHorizontal />
              </Tool>
              <Tool label="Fit to page" onClick={() => fitTo("page")} active={prefs.fitMode === "page" && zoom === 1}>
                <Maximize className="size-3.5" />
              </Tool>
              <Tool label="Rotate" kbd="R" onClick={rotate}>
                <RotateCw />
              </Tool>
            </>
          )}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="gap-1.5" aria-label="Reading mode">
              {(() => {
                const M = MODES.find((m) => m.id === mode)!;
                return (
                  <>
                    <M.icon className="size-4" /> <span className="hidden xl:inline">{M.label}</span>
                  </>
                );
              })()}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {MODES.map((m) => (
              <DropdownMenuItem key={m.id} disabled={m.id === "reflow" && !book.hasTextLayer} onSelect={() => setMode(m.id)}>
                <m.icon /> {m.label} {m.id === mode && "✓"}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Tool label="Reading settings" onClick={() => setSettingsOpen(true)}>
          <Settings2 />
        </Tool>
        <Tool label={focusMode ? "Exit distraction-free mode" : "Distraction-free mode"} kbd="D" onClick={() => setFocusMode((v) => !v)} active={focusMode} className="hidden sm:inline-flex">
          {focusMode ? <EyeOff /> : <Eye />}
        </Tool>
        <Tool label={fullscreen ? "Exit full screen" : "Full screen"} kbd="F" onClick={toggleFullscreen} className="hidden sm:inline-flex">
          {fullscreen ? <Minimize /> : <Maximize />}
        </Tool>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="More options">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuItem className="md:hidden" onSelect={() => setAreaMode((v) => !v)}><Highlighter /> {areaMode ? "Stop area highlight" : "Area highlight"}</DropdownMenuItem>
            <DropdownMenuItem className="md:hidden" onSelect={() => setNoteDialog(true)}><StickyNote /> Add page note</DropdownMenuItem>
            <DropdownMenuItem className="md:hidden" onSelect={() => zoomBy(1)}><Plus /> Zoom in</DropdownMenuItem>
            <DropdownMenuItem className="md:hidden" onSelect={() => zoomBy(-1)}><Minus /> Zoom out</DropdownMenuItem>
            <DropdownMenuItem className="md:hidden" onSelect={() => fitTo("page")}><Maximize /> Fit to page</DropdownMenuItem>
            <DropdownMenuItem className="md:hidden" onSelect={rotate}><RotateCw /> Rotate</DropdownMenuItem>
            <DropdownMenuItem className="sm:hidden" onSelect={() => setFocusMode((v) => !v)}><Eye /> Distraction-free</DropdownMenuItem>
            <DropdownMenuItem className="sm:hidden" onSelect={toggleFullscreen}><Maximize /> Full screen</DropdownMenuItem>
            <DropdownMenuSeparator className="md:hidden" />
            <DropdownMenuItem onSelect={() => setPanel("pages")}><List /> Page thumbnails</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setPanel("highlights")}><Highlighter /> Highlights & notes</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void downloadForOffline(userId, book)}><CloudDownload /> Download for offline</DropdownMenuItem>
            <DropdownMenuItem asChild><Link href={`/books/${bookId}`}>Book details</Link></DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      {conflict && (
        <div role="alert" className="z-20 flex flex-wrap items-center gap-3 border-b bg-amber-500/12 px-4 py-2 text-sm">
          <span className="flex-1">
            You read up to <strong>page {conflict.server.currentPage}</strong> on another device ({new Date(String(conflict.server.lastReadAt)).toLocaleString()}). You&rsquo;re on page {page} here.
          </span>
          <Button size="sm" onClick={() => { syncRef.current?.resolveConflict("server", conflict.server); goTo(conflict.server.currentPage, conflict.server.normalizedScrollPosition); setConflict(null); }}>
            Go to page {conflict.server.currentPage}
          </Button>
          <Button size="sm" variant="outline" onClick={() => { syncRef.current?.resolveConflict("local", conflict.server); setConflict(null); }}>
            Stay on page {page}
          </Button>
        </div>
      )}

      <div className="relative flex min-h-0 flex-1">
        {panel && isDesktop && <aside className="w-80 shrink-0 border-r bg-background" aria-label="Reader panel">{sidebar}</aside>}
        {!isDesktop && (
          <Sheet open={Boolean(panel)} onOpenChange={(o) => !o && setPanel(null)}>
            <SheetContent side="left" className="w-[88vw] max-w-sm p-0">
              <SheetTitle className="sr-only">Reader panel</SheetTitle>
              {sidebar}
            </SheetContent>
          </Sheet>
        )}
        <div
          ref={stageRef}
          className={cn("relative min-w-0 flex-1", prefs.pageBackground === "theme" && "themed-pages", areaMode && "cursor-crosshair")}
          onPointerUp={() => setTimeout(captureSelection, 10)}
          onKeyUp={(e) => e.shiftKey && captureSelection()}
          onClick={(e) => {
            // Tap the middle of the page to toggle chrome in distraction-free mode (touch)
            if (autoHide && !window.getSelection()?.toString() && (e.target as HTMLElement).closest(".pdf-page, .reflow-article")) setChromeVisible((v) => !v);
          }}
        >
          {size.w > 0 &&
            (mode === "continuous" ? (
              <ContinuousView key={`c-${rotation}`} ref={viewRef} {...viewProps} />
            ) : mode === "reflow" ? (
              <ReflowView ref={viewRef} userId={userId} bookId={bookId} totalPages={totalPages} prefs={prefs} initial={initial} onPosition={onPosition} />
            ) : (
              <PagedView key={mode} ref={viewRef} mode={mode} {...viewProps} />
            ))}
          {areaMode && (
            <div className="pointer-events-none absolute top-3 left-1/2 z-20 -translate-x-1/2 rounded-full bg-primary px-3 py-1 text-xs text-primary-foreground shadow">
              Drag on a page to highlight an area · Esc to stop
            </div>
          )}
          {mode !== "continuous" && mode !== "reflow" && (
            <>
              <button className="absolute inset-y-0 left-0 z-10 hidden w-14 items-center justify-center text-muted-foreground/40 hover:text-foreground md:flex" onClick={prev} aria-label="Previous page">
                <ChevronLeft className="size-8" />
              </button>
              <button className="absolute inset-y-0 right-0 z-10 hidden w-14 items-center justify-center text-muted-foreground/40 hover:text-foreground md:flex" onClick={next} aria-label="Next page">
                <ChevronRight className="size-8" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Bottom bar: progress + navigation */}
      <footer className={cn("z-30 shrink-0 border-t bg-background/92 px-3 py-2 backdrop-blur transition-[margin,opacity] duration-300", !chromeShown && "pointer-events-none -mb-16 opacity-0")}>
        <div className="mx-auto flex max-w-5xl items-center gap-2">
          <Button variant="ghost" size="icon-sm" onClick={() => goTo(1)} aria-label="First page" className="hidden sm:inline-flex"><ChevronFirst /></Button>
          <Button variant="ghost" size="icon-sm" onClick={prev} aria-label="Previous page"><ChevronLeft /></Button>
          <Slider
            className="mx-2 flex-1"
            min={1}
            max={Math.max(totalPages, 1)}
            step={1}
            value={[page]}
            onValueChange={([v]) => setPage(v)}
            onValueCommit={([v]) => goTo(v)}
            aria-label="Book progress"
          />
          <Button variant="ghost" size="icon-sm" onClick={next} aria-label="Next page"><ChevronRight /></Button>
          <Button variant="ghost" size="icon-sm" onClick={() => goTo(totalPages)} aria-label="Last page" className="hidden sm:inline-flex"><ChevronLast /></Button>
          <form
            className="flex items-center gap-1.5 text-sm whitespace-nowrap tabular-nums"
            onSubmit={(e) => {
              e.preventDefault();
              const v = Number(new FormData(e.currentTarget).get("page"));
              if (v) goTo(v);
              (e.currentTarget.elements.namedItem("page") as HTMLInputElement).blur();
            }}
          >
            <span className="hidden sm:inline">Page</span>
            <Input key={page} name="page" defaultValue={page} inputMode="numeric" className="h-7 w-14 px-1.5 text-center" aria-label="Jump to page" data-testid="page-input" />
            <span data-testid="page-indicator">
              of {totalPages}
              <span className="hidden text-muted-foreground md:inline"> — {pct.toFixed(1)}% completed</span>
            </span>
          </form>
        </div>
      </footer>

      <Sheet open={settingsOpen} onOpenChange={setSettingsOpen}>
        <SheetContent side="right" className="w-[92vw] max-w-sm overflow-y-auto p-0">
          <SheetTitle className="px-5 pt-5 font-serif text-xl">Reading settings</SheetTitle>
          <ReaderSettings prefs={prefs} update={updatePrefs} mode={mode} setMode={setMode} hasText={book.hasTextLayer} />
        </SheetContent>
      </Sheet>

      {selection && (
        <SelectionPopover
          anchor={selection.anchor}
          onHighlight={createHighlight}
          onCopy={() => {
            void navigator.clipboard.writeText(selection.items.map((i) => i.text).join("\n"));
            toast.success("Copied");
            setSelection(null);
          }}
          onClose={() => setSelection(null)}
        />
      )}
      {openHl && (
        <HighlightPopover
          key={openHl.h.id}
          highlight={(highlights.data ?? []).find((h) => h.id === openHl.h.id) ?? openHl.h}
          anchor={openHl.anchor}
          onRecolor={(c) => highlights.recolor.mutate({ id: openHl.h.id, color: c })}
          onAddNote={(content) => highlights.addNote.mutate({ pageNumber: openHl.h.pageNumber, content, highlightId: openHl.h.id })}
          onEditNote={(id, content) => highlights.editNote.mutate({ id, content })}
          onDelete={() => {
            highlights.remove.mutate(openHl.h.id);
            setOpenHl(null);
          }}
          onClose={() => setOpenHl(null)}
        />
      )}

      <BookmarkDialog
        state={bookmarkDialog}
        page={page}
        defaultTitle={(() => {
          const ch = findChapter(book.toc, page);
          return ch ? `${ch} — p. ${page}` : `Page ${page}`;
        })()}
        onClose={() => setBookmarkDialog(null)}
        onSave={(title, description) => {
          const existing = bookmarkDialog?.edit ?? (bookmarks.data ?? []).find((b) => b.pageNumber === page);
          if (existing) bookmarks.edit.mutate({ id: existing.id, title, description: description || null });
          else bookmarks.add.mutate({ pageNumber: page, normalizedPosition: posRef.current.offset, title, description: description || null });
          setBookmarkDialog(null);
        }}
        onDelete={bookmarkDialog?.edit ? () => { bookmarks.remove.mutate(bookmarkDialog.edit!.id); setBookmarkDialog(null); } : undefined}
      />

      <Dialog open={noteDialog} onOpenChange={setNoteDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Note on page {page}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const content = String(new FormData(e.currentTarget).get("content")).trim();
              if (content) highlights.addNote.mutate({ pageNumber: page, content });
              setNoteDialog(false);
            }}
            className="space-y-4"
          >
            <Textarea name="content" rows={5} autoFocus placeholder="Your thoughts…" aria-label="Note" />
            <DialogFooter>
              <Button type="submit">Save note</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Tool({ label, onClick, children, active, kbd, className }: { label: string; onClick: () => void; children: React.ReactNode; active?: boolean; kbd?: string; className?: string }) {
return (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button variant={active ? "secondary" : "ghost"} size="icon" onClick={onClick} aria-label={label} aria-pressed={active} className={className}>
        {children}
      </Button>
    </TooltipTrigger>
    <TooltipContent>
      {label}
      {kbd && <kbd className="ml-2 rounded border px-1 text-[10px] opacity-70">{kbd}</kbd>}
    </TooltipContent>
  </Tooltip>
);
}

function BookmarkDialog({ state, page, defaultTitle, onClose, onSave, onDelete }: { state: { edit?: BookmarkT } | null; page: number; defaultTitle: string; onClose: () => void; onSave: (t: string, d: string) => void; onDelete?: () => void }) {
  return (
    <Dialog open={Boolean(state)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{state?.edit ? "Edit bookmark" : `Bookmark page ${page}`}</DialogTitle>
        </DialogHeader>
        <form
          key={state?.edit?.id ?? page}
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            onSave(String(fd.get("title")).trim() || defaultTitle, String(fd.get("description")).trim());
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="bm-title">Name</Label>
            <Input id="bm-title" name="title" defaultValue={state?.edit?.title ?? defaultTitle} maxLength={200} autoFocus />
          </div>
          <div className="space-y-2">
            <Label htmlFor="bm-desc">Description (optional)</Label>
            <Textarea id="bm-desc" name="description" defaultValue={state?.edit?.description ?? ""} maxLength={2000} rows={3} />
          </div>
          <DialogFooter className="gap-2">
            {onDelete && (
              <Button type="button" variant="ghost" className="mr-auto text-destructive" onClick={onDelete}>
                Delete
              </Button>
            )}
            <Button type="submit">Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function findChapter(toc: { title: string; page: number | null; children: unknown[] }[] | null, page: number): string | null {
  if (!toc) return null;
  let best: string | null = null;
  const walk = (items: { title: string; page: number | null; children: unknown[] }[]) => {
    for (const it of items) {
      if (it.page !== null && it.page <= page) best = it.title;
      walk(it.children as typeof items);
    }
  };
  walk(toc);
  return best;
}

export { serverToPosition };
