"use client";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Highlight } from "@/lib/client/hooks";
import { mergeLineRects, rotateRect, unrotateRect, type NRect, type Rotation } from "@/lib/reader/geometry";
import { cn } from "@/lib/utils";
import { getPdfjs, HIGHLIGHT_STYLES, type PDFDocumentProxy } from "./pdfjs";

export interface PageSearch {
  re: RegExp;
  /** index of the active match on this page, or null */
  active: number | null;
}

interface Props {
  doc: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  rotation: Rotation;
  width: number;
  height: number;
  /** false = keep only a placeholder (virtualized / offscreen) */
  render: boolean;
  highlights?: Highlight[];
  search?: PageSearch | null;
  areaMode?: boolean;
  onAreaCreate?: (page: number, rect: NRect) => void;
  onHighlightClick?: (h: Highlight, anchor: DOMRect) => void;
  className?: string;
  style?: React.CSSProperties;
}

const MAX_CANVAS_PIXELS = 12_000_000;

/**
 * One PDF page: a canvas (rendered at device pixel ratio, size-capped to bound
 * memory), pdf.js text layer for selection/search, highlight + search overlays.
 * Resources are released when the page is virtualized away.
 */
export const PdfPage = memo(function PdfPage({
  doc, pageNumber, scale, rotation, width, height, render, highlights, search, areaMode, onAreaCreate, onHighlightClick, className, style,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasHost = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [rendered, setRendered] = useState(false);
  const [textVersion, setTextVersion] = useState(0);
  const [searchRects, setSearchRects] = useState<{ x: number; y: number; w: number; h: number; active: boolean }[]>([]);
  const [hasText, setHasText] = useState(true);

  useEffect(() => {
    if (!render) return;
    let cancelled = false;
    let renderTask: { cancel(): void; promise: Promise<void> } | null = null;
    let textLayer: { cancel(): void } | null = null;
    // Small delay so fast scrolling through hundreds of pages doesn't queue renders.
    const timer = setTimeout(async () => {
      try {
        const pdfjs = await getPdfjs();
        const page = await doc.getPage(pageNumber);
        if (cancelled) return;
        const viewport = page.getViewport({ scale, rotation: (page.rotate + rotation) % 360 });
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        let outputScale = dpr;
        if (viewport.width * viewport.height * dpr * dpr > MAX_CANVAS_PIXELS) {
          outputScale = Math.sqrt(MAX_CANVAS_PIXELS / (viewport.width * viewport.height));
        }
        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(viewport.width * outputScale);
        canvas.height = Math.floor(viewport.height * outputScale);
        canvas.setAttribute("aria-hidden", "true");
        renderTask = page.render({
          canvas,
          viewport,
          transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined,
        });
        await renderTask.promise;
        if (cancelled) {
          canvas.width = canvas.height = 0;
          return;
        }
        // Double-buffer: swap the finished canvas in, release the old one.
        const host = canvasHost.current;
        if (host) {
          for (const old of Array.from(host.querySelectorAll("canvas"))) old.width = old.height = 0;
          host.replaceChildren(canvas);
        }
        setRendered(true);

        const textDiv = textRef.current;
        if (textDiv) {
          textDiv.replaceChildren();
          const tl = new pdfjs.TextLayer({ textContentSource: page.streamTextContent({ includeMarkedContent: true }), container: textDiv, viewport });
          textLayer = tl;
          await tl.render();
          if (cancelled) return;
          const end = document.createElement("div");
          end.className = "endOfContent";
          textDiv.append(end);
          setHasText(Boolean(textDiv.textContent?.trim()));
          setTextVersion((v) => v + 1);
        }
      } catch (e) {
        if ((e as { name?: string }).name !== "RenderingCancelledException" && !cancelled) console.warn("page render failed", pageNumber, e);
      }
    }, 60);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      renderTask?.cancel();
      textLayer?.cancel();
    };
  }, [doc, pageNumber, scale, rotation, render]);

  // Release canvas memory when virtualized away / unmounted.
  useEffect(() => {
    if (render) return;
    const host = canvasHost.current;
    if (host) {
      for (const c of Array.from(host.querySelectorAll("canvas"))) c.width = c.height = 0;
      host.replaceChildren();
    }
    textRef.current?.replaceChildren();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mirrors DOM resources released above
    setRendered(false);
  }, [render]);
  useEffect(() => {
    const host = canvasHost.current;
    return () => {
      for (const c of Array.from(host?.querySelectorAll("canvas") ?? [])) c.width = c.height = 0;
    };
  }, []);

  // Search match rectangles, computed from the text layer DOM.
  useLayoutEffect(() => {
    const textDiv = textRef.current;
    const wrap = wrapRef.current;
    if (!search || !textDiv || !wrap || !textVersion) {
      setSearchRects([]);
      return;
    }
    const nodes: { node: Text; start: number }[] = [];
    let combined = "";
    const walker = document.createTreeWalker(textDiv, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      nodes.push({ node: n as Text, start: combined.length });
      combined += (n.textContent ?? "") + " ";
    }
    const locate = (idx: number, isEnd: boolean) => {
      let lo = 0;
      let hi = nodes.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (nodes[mid].start <= idx) lo = mid;
        else hi = mid - 1;
      }
      const { node, start } = nodes[lo];
      const len = node.textContent?.length ?? 0;
      return { node, offset: Math.min(Math.max(idx - start, isEnd ? 0 : 0), len) };
    };
    const base = wrap.getBoundingClientRect();
    const out: typeof searchRects = [];
    const re = new RegExp(search.re.source, search.re.flags.includes("g") ? search.re.flags : search.re.flags + "g");
    let m: RegExpExecArray | null;
    let i = 0;
    while ((m = re.exec(combined)) && i < 200) {
      if (!m[0].length) {
        re.lastIndex++;
        continue;
      }
      const s = locate(m.index, false);
      const e = locate(m.index + m[0].length, true);
      const range = document.createRange();
      try {
        range.setStart(s.node, s.offset);
        range.setEnd(e.node, e.offset);
        for (const r of Array.from(range.getClientRects())) {
          if (r.width < 1) continue;
          out.push({ x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height, active: search.active === i });
        }
      } catch {
        // ignore malformed ranges
      }
      i++;
    }
    setSearchRects(out);
  }, [search, textVersion, scale, rotation]);

  // Bring the active search match into view.
  useEffect(() => {
    if (search?.active == null) return;
    wrapRef.current?.querySelector(".search-rect.active")?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [searchRects, search?.active]);

  return (
    <div
      ref={wrapRef}
      className={cn("pdf-page select-none", className)}
      style={{ width, height, ["--total-scale-factor" as string]: scale, ...style }}
      data-page-number={pageNumber}
      data-rendered={rendered || undefined}
      role="img"
      aria-label={`Page ${pageNumber}`}
    >
      {!rendered && <div className="page-placeholder" />}
      <div ref={canvasHost} className="absolute inset-0" />
      {highlights && highlights.length > 0 && (
        <div className="hl-layer" aria-hidden>
          {highlights.map((h) =>
            h.positionData.rects.map((r, i) => {
              const d = rotateRect(r, rotation);
              return (
                <div
                  key={`${h.id}-${i}`}
                  className="hl-rect"
                  data-highlight-id={h.id}
                  style={{ left: d.x * width, top: d.y * height, width: d.w * width, height: d.h * height, background: HIGHLIGHT_STYLES[h.highlightColor]?.bg }}
                  onClick={(e) => onHighlightClick?.(h, (e.currentTarget as HTMLElement).getBoundingClientRect())}
                  title={h.notes[0]?.content ?? h.highlightedText.slice(0, 120)}
                />
              );
            }),
          )}
        </div>
      )}
      <div ref={textRef} className="textLayer" />
      {searchRects.length > 0 && (
        <div className="pointer-events-none absolute inset-0 z-[3]" aria-hidden>
          {searchRects.map((r, i) => (
            <div key={i} className={cn("search-rect", r.active && "active")} style={{ left: r.x, top: r.y, width: r.w, height: r.h }} />
          ))}
        </div>
      )}
      {areaMode && <AreaSelector width={width} height={height} rotation={rotation} onDone={(r) => onAreaCreate?.(pageNumber, r)} />}
      {rendered && !hasText && !areaMode && (
        <div className="pointer-events-none absolute right-2 bottom-2 z-[4] rounded bg-black/55 px-2 py-0.5 text-[10px] text-white">No selectable text — use area highlight</div>
      )}
    </div>
  );
});

/** Drag a rectangle to create an area highlight (for scanned pages without text). */
function AreaSelector({ width, height, rotation, onDone }: { width: number; height: number; rotation: Rotation; onDone: (r: NRect) => void }) {
  const [box, setBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  return (
    <div
      className="absolute inset-0 z-[5] cursor-crosshair"
      style={{ touchAction: "none" }}
      onPointerDown={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        e.currentTarget.setPointerCapture(e.pointerId);
        const x = e.clientX - r.left;
        const y = e.clientY - r.top;
        setBox({ x0: x, y0: y, x1: x, y1: y });
      }}
      onPointerMove={(e) => {
        if (!box) return;
        const r = e.currentTarget.getBoundingClientRect();
        setBox({ ...box, x1: Math.min(Math.max(e.clientX - r.left, 0), width), y1: Math.min(Math.max(e.clientY - r.top, 0), height) });
      }}
      onPointerUp={() => {
        if (box && Math.abs(box.x1 - box.x0) > 6 && Math.abs(box.y1 - box.y0) > 6) {
          const shown: NRect = {
            x: Math.min(box.x0, box.x1) / width,
            y: Math.min(box.y0, box.y1) / height,
            w: Math.abs(box.x1 - box.x0) / width,
            h: Math.abs(box.y1 - box.y0) / height,
          };
          onDone(mergeLineRects([unrotateRect(shown, rotation)])[0]);
        }
        setBox(null);
      }}
    >
      {box && (
        <div
          className="absolute border-2 border-primary bg-primary/15"
          style={{ left: Math.min(box.x0, box.x1), top: Math.min(box.y0, box.y1), width: Math.abs(box.x1 - box.x0), height: Math.abs(box.y1 - box.y0) }}
        />
      )}
    </div>
  );
}
