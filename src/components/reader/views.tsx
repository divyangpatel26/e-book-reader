"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Highlight } from "@/lib/client/hooks";
import {
  buildContinuousLayout, displaySize, pageAt, positionFromScroll, scrollForPosition, spreadFor, type NRect, type Rotation,
} from "@/lib/reader/geometry";
import { cn } from "@/lib/utils";
import { PdfPage, type PageSearch } from "./pdf-page";
import type { PDFDocumentProxy } from "./pdfjs";

export interface ViewHandle {
  goTo(page: number, offset?: number, opts?: { smooth?: boolean }): void;
  next(): void;
  prev(): void;
  /** the scrolling element (for activity tracking) */
  element(): HTMLElement | null;
}

export interface ViewProps {
  doc: PDFDocumentProxy;
  pageSizes: [number, number][];
  scale: number;
  rotation: Rotation;
  gap: number;
  initial: { page: number; offset: number };
  onPosition: (page: number, offset: number) => void;
  highlightsByPage: Map<number, Highlight[]>;
  searchFor: (page: number) => PageSearch | null;
  areaMode: boolean;
  onAreaCreate: (page: number, rect: NRect) => void;
  onHighlightClick: (h: Highlight, anchor: DOMRect) => void;
  transition: "slide" | "fade" | "curl" | "none";
}

const OVERSCAN = 2;

/**
 * Continuous vertical scrolling with virtualization: only the pages in (and just
 * around) the viewport are mounted, so 1,000+ page books stay light. An
 * IntersectionObserver decides which mounted pages actually render a canvas.
 */
export const ContinuousView = forwardRef<ViewHandle, ViewProps>(function ContinuousView(p, ref) {
  const scroller = useRef<HTMLDivElement>(null);
  const layout = useMemo(() => buildContinuousLayout(p.pageSizes, p.scale, p.rotation, p.gap), [p.pageSizes, p.scale, p.rotation, p.gap]);
  const [range, setRange] = useState<[number, number]>([0, Math.min(3, p.pageSizes.length - 1)]);
  const [visible, setVisible] = useState<Set<number>>(new Set());
  const [vw, setVw] = useState(0);
  const pos = useRef(p.initial);
  const restoring = useRef(true);
  const onPosition = useRef(p.onPosition);
  onPosition.current = p.onPosition;

  const update = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const top = el.scrollTop;
    const first = pageAt(layout, top);
    const last = pageAt(layout, top + el.clientHeight);
    setRange((r) => {
      const next: [number, number] = [Math.max(0, first - OVERSCAN), Math.min(p.pageSizes.length - 1, last + OVERSCAN)];
      return r[0] === next[0] && r[1] === next[1] ? r : next;
    });
    if (!restoring.current) {
      const ps = positionFromScroll(layout, top, el.clientHeight);
      pos.current = ps;
      onPosition.current(ps.page, ps.offset);
    }
  }, [layout, p.pageSizes.length]);

  // Restore position whenever layout changes (initial open, zoom, rotation, resize).
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    restoring.current = true;
    el.scrollTop = scrollForPosition(layout, pos.current.page, pos.current.offset, el.clientHeight);
    // Center horizontally when zoomed wider than the viewport.
    el.scrollLeft = Math.max(0, (el.scrollWidth - el.clientWidth) / 2);
    update();
    const id = requestAnimationFrame(() => (restoring.current = false));
    return () => cancelAnimationFrame(id);
  }, [layout, update]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(update);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    const ro = new ResizeObserver(() => setVw(el.clientWidth));
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", onScroll);
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [update]);

  // IntersectionObserver: render only pages that are (nearly) on screen.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        setVisible((prev) => {
          const next = new Set(prev);
          for (const e of entries) {
            const n = Number((e.target as HTMLElement).dataset.pageNumber);
            if (e.isIntersecting) next.add(n);
            else next.delete(n);
          }
          return next;
        });
      },
      { root: el, rootMargin: "100% 0px", threshold: 0 },
    );
    el.querySelectorAll("[data-page-number]").forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, [range, layout]);

  useImperativeHandle(ref, () => ({
    goTo(page, offset = 0, opts) {
      const el = scroller.current;
      if (!el) return;
      pos.current = { page, offset };
      const top = scrollForPosition(layout, page, offset, el.clientHeight) + (offset === 0 ? el.clientHeight * 0.15 - 12 : 0);
      el.scrollTo({ top, behavior: opts?.smooth ? "smooth" : "auto" });
      onPosition.current(page, offset);
    },
    next() {
      const el = scroller.current;
      if (el) el.scrollBy({ top: el.clientHeight * 0.9, behavior: "smooth" });
    },
    prev() {
      const el = scroller.current;
      if (el) el.scrollBy({ top: -el.clientHeight * 0.9, behavior: "smooth" });
    },
    element: () => scroller.current,
  }));

  const innerWidth = Math.max(vw, layout.maxWidth + 48);
  const pages: number[] = [];
  for (let i = range[0]; i <= range[1]; i++) pages.push(i);

  return (
    <div ref={scroller} className="reader-scroll relative h-full overflow-auto overscroll-contain scrollbar-thin" tabIndex={0} aria-label="Book pages" data-testid="reader-scroll">
      <div style={{ height: layout.total, width: innerWidth, position: "relative" }}>
        {pages.map((i) => (
          <PdfPage
            key={i}
            doc={p.doc}
            pageNumber={i + 1}
            scale={p.scale}
            rotation={p.rotation}
            width={layout.widths[i]}
            height={layout.heights[i]}
            render={visible.has(i + 1)}
            highlights={p.highlightsByPage.get(i + 1)}
            search={p.searchFor(i + 1)}
            areaMode={p.areaMode}
            onAreaCreate={p.onAreaCreate}
            onHighlightClick={p.onHighlightClick}
            style={{ position: "absolute", top: layout.tops[i], left: (innerWidth - layout.widths[i]) / 2 }}
          />
        ))}
      </div>
    </div>
  );
});

/**
 * Page-at-a-time views: single page, double-page spread, and horizontal paging
 * with slide / fade / page-curl transitions and touch swipes.
 */
export const PagedView = forwardRef<ViewHandle, ViewProps & { mode: "single" | "double" | "horizontal" }>(function PagedView(p, ref) {
  const total = p.pageSizes.length;
  const reduce = useReducedMotion();
  const [page, setPage] = useState(() => Math.min(Math.max(p.initial.page, 1), total));
  const [dir, setDir] = useState(1);
  const container = useRef<HTMLDivElement>(null);
  const pending = useRef<number | null>(p.initial.offset || null);
  const onPosition = useRef(p.onPosition);
  onPosition.current = p.onPosition;
  const double = p.mode === "double";
  const spread = double ? spreadFor(page, total) : [page];
  const step = double ? (page <= 1 ? 1 : 2) : 1;

  const go = useCallback(
    (target: number, offset = 0) => {
      const t = Math.min(Math.max(target, 1), total);
      const normalized = double ? spreadFor(t, total)[0] : t;
      setDir(normalized >= page ? 1 : -1);
      pending.current = offset;
      setPage(normalized);
      onPosition.current(t, offset);
    },
    [double, page, total],
  );

  // Restore in-page scroll offset (when zoomed in) after the page changes.
  useLayoutEffect(() => {
    const el = container.current;
    if (!el) return;
    const off = pending.current ?? 0;
    el.scrollTop = off * Math.max(0, el.scrollHeight - el.clientHeight);
    pending.current = null;
  }, [page, p.scale]);

  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const onScroll = () => {
      const max = el.scrollHeight - el.clientHeight;
      onPosition.current(page, max > 0 ? el.scrollTop / max : 0);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [page]);

  useImperativeHandle(ref, () => ({
    goTo: (pg, off = 0) => go(pg, off),
    next: () => go(spread[spread.length - 1] + 1 > total ? total : page + step),
    prev: () => go(double ? (page <= 2 ? 1 : page - 2) : page - 1),
    element: () => container.current,
  }));

  // Touch swipe navigation
  const touch = useRef<{ x: number; y: number; t: number } | null>(null);

  const variants = {
    slide: {
      enter: (d: number) => ({ x: d > 0 ? "40%" : "-40%", opacity: 0 }),
      center: { x: 0, opacity: 1 },
      exit: (d: number) => ({ x: d > 0 ? "-40%" : "40%", opacity: 0 }),
    },
    fade: { enter: { opacity: 0 }, center: { opacity: 1 }, exit: { opacity: 0 } },
    curl: {
      enter: (d: number) => ({ rotateY: d > 0 ? 70 : -70, opacity: 0, transformOrigin: d > 0 ? "left center" : "right center" }),
      center: { rotateY: 0, opacity: 1 },
      exit: (d: number) => ({ rotateY: d > 0 ? -70 : 70, opacity: 0, transformOrigin: d > 0 ? "left center" : "right center" }),
    },
    none: { enter: {}, center: {}, exit: {} },
  };
  const kind = reduce ? "none" : p.mode === "single" && p.transition === "slide" ? "fade" : p.transition;

  return (
    <div
      ref={container}
      className="reader-scroll relative h-full overflow-auto overscroll-contain scrollbar-thin"
      style={{ perspective: 1600 }}
      tabIndex={0}
      aria-label="Book pages"
      data-testid="reader-scroll"
      onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() })}
      onTouchEnd={(e) => {
        const s = touch.current;
        touch.current = null;
        if (!s || window.getSelection()?.toString()) return;
        const dx = e.changedTouches[0].clientX - s.x;
        const dy = e.changedTouches[0].clientY - s.y;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - s.t < 800) {
          if (dx < 0) go(double ? page + step : page + 1);
          else go(double ? (page <= 2 ? 1 : page - 2) : page - 1);
        }
      }}
    >
      <AnimatePresence initial={false} custom={dir} mode="popLayout">
        <motion.div
          key={page}
          custom={dir}
          variants={variants[kind]}
          initial="enter"
          animate="center"
          exit="exit"
          transition={{ duration: kind === "none" ? 0 : 0.32, ease: [0.22, 1, 0.36, 1] }}
          className="flex min-h-full min-w-fit items-center justify-center gap-3 p-6"
        >
          {spread.map((n) => {
            const d = displaySize(p.pageSizes[n - 1], p.scale, p.rotation);
            return (
              <PdfPage
                key={n}
                doc={p.doc}
                pageNumber={n}
                scale={p.scale}
                rotation={p.rotation}
                width={d.width}
                height={d.height}
                render
                highlights={p.highlightsByPage.get(n)}
                search={p.searchFor(n)}
                areaMode={p.areaMode}
                onAreaCreate={p.onAreaCreate}
                onHighlightClick={p.onHighlightClick}
                className={cn("shrink-0", double && spread.length === 2 && (n === spread[0] ? "rounded-l-sm" : "rounded-r-sm"))}
              />
            );
          })}
        </motion.div>
      </AnimatePresence>
      {/* Pre-render the next page off-screen so turning feels instant */}
      {page + spread.length <= total && (
        <div className="pointer-events-none absolute -left-[9999px] opacity-0" aria-hidden>
          {(() => {
            const n = page + spread.length;
            const d = displaySize(p.pageSizes[n - 1], p.scale, p.rotation);
            return <PdfPage doc={p.doc} pageNumber={n} scale={p.scale} rotation={p.rotation} width={d.width} height={d.height} render />;
          })()}
        </div>
      )}
    </div>
  );
});
