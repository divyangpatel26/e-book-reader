"use client";
import { Loader2 } from "lucide-react";
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/client/api";
import { cacheGet, cacheSet } from "@/lib/client/local-db";
import type { Preferences } from "@/lib/preferences";
import type { ViewHandle } from "./views";

const FONTS: Record<Preferences["fontFamily"], string> = {
  serif: "var(--font-serif-face), Georgia, serif",
  sans: "var(--font-sans-face), system-ui, sans-serif",
  dyslexic: "Verdana, Tahoma, system-ui, sans-serif",
  mono: "ui-monospace, Menlo, monospace",
};

/** Joins PDF text lines into paragraphs (lines are broken at layout line-ends). */
export function toParagraphs(text: string): string[] {
  const lines = text.split("\n").map((l) => l.trim());
  const lengths = lines.filter(Boolean).map((l) => l.length).sort((a, b) => a - b);
  const typical = lengths[Math.floor(lengths.length * 0.75)] ?? 60;
  const paras: string[] = [];
  let cur = "";
  for (const line of lines) {
    if (!line) {
      if (cur) paras.push(cur);
      cur = "";
      continue;
    }
    cur = cur ? (cur.endsWith("-") ? cur.slice(0, -1) + line : `${cur} ${line}`) : line;
    if (line.length < typical * 0.7 && /[.!?:"”’)]$/.test(line)) {
      paras.push(cur);
      cur = "";
    }
  }
  if (cur) paras.push(cur);
  return paras;
}

interface Props {
  userId: string;
  bookId: string;
  totalPages: number;
  prefs: Preferences;
  initial: { page: number; offset: number };
  onPosition: (page: number, offset: number, anchor: string) => void;
}

/**
 * Reflowable text mode for PDFs with reliable text. Position is tracked as
 * (page, offset within that page's text block) plus a "page:charOffset" text anchor.
 */
export const ReflowView = forwardRef<ViewHandle, Props>(function ReflowView({ userId, bookId, totalPages, prefs, initial, onPosition }, ref) {
  const [pages, setPages] = useState<Map<number, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const scroller = useRef<HTMLDivElement>(null);
  const restored = useRef(false);
  const pos = useRef(initial);
  const cb = useRef(onPosition);
  cb.current = onPosition;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const cacheKey = `text:${bookId}`;
      const cached = await cacheGet<[number, string][]>(userId, cacheKey);
      if (cached?.length === totalPages) {
        setPages(new Map(cached));
        setLoading(false);
        return;
      }
      const map = new Map<number, string>();
      // Load the chunk around the reading position first, then the rest.
      const order: number[] = [];
      const start = Math.max(1, Math.floor((initial.page - 1) / 50) * 50 + 1);
      for (let s = start; s <= totalPages; s += 50) order.push(s);
      for (let s = start - 50; s >= 1; s -= 50) order.push(s);
      for (const from of order) {
        try {
          const r = await api<{ pages: { pageNumber: number; text: string }[] }>(`/api/books/${bookId}/text?from=${from}&to=${Math.min(from + 49, totalPages)}`);
          if (cancelled) return;
          for (const p of r.pages) map.set(p.pageNumber, p.text);
          setPages(new Map(map));
          setLoading(false);
        } catch {
          setLoading(false);
          break;
        }
      }
      if (map.size === totalPages) void cacheSet(userId, cacheKey, [...map.entries()]);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId, totalPages, userId]);

  const sections = useMemo(() => [...pages.entries()].sort((a, b) => a[0] - b[0]).map(([n, t]) => ({ n, paras: toParagraphs(t) })), [pages]);

  const scrollTo = (page: number, offset: number, smooth = false) => {
    const el = scroller.current;
    const sec = el?.querySelector<HTMLElement>(`[data-reflow-page="${page}"]`);
    if (!el || !sec) return false;
    el.scrollTo({ top: sec.offsetTop + offset * sec.offsetHeight - 24, behavior: smooth ? "smooth" : "auto" });
    return true;
  };

  useLayoutEffect(() => {
    if (restored.current) return;
    if (scrollTo(pos.current.page, pos.current.offset)) restored.current = true;
  }, [sections]);

  // Keep the reading position stable when typography changes.
  useLayoutEffect(() => {
    if (restored.current) scrollTo(pos.current.page, pos.current.offset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.fontSize, prefs.lineHeight, prefs.margins, prefs.fontFamily, prefs.paragraphSpacing]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (!restored.current) return;
        const line = el.scrollTop + 24;
        const secs = el.querySelectorAll<HTMLElement>("[data-reflow-page]");
        let cur: HTMLElement | null = null;
        for (const s of Array.from(secs)) {
          if (s.offsetTop <= line) cur = s;
          else break;
        }
        if (!cur) return;
        const page = Number(cur.dataset.reflowPage);
        const offset = Math.min(0.9999, Math.max(0, (line - cur.offsetTop) / Math.max(1, cur.offsetHeight)));
        const textLen = pages.get(page)?.length ?? 0;
        pos.current = { page, offset };
        cb.current(page, offset, `${page}:${Math.round(offset * textLen)}`);
      });
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [pages]);

  useImperativeHandle(ref, () => ({
    goTo(page, offset = 0) {
      pos.current = { page, offset };
      scrollTo(page, offset, true);
      cb.current(page, offset, `${page}:0`);
    },
    next: () => scroller.current?.scrollBy({ top: scroller.current.clientHeight * 0.9, behavior: "smooth" }),
    prev: () => scroller.current?.scrollBy({ top: -scroller.current.clientHeight * 0.9, behavior: "smooth" }),
    element: () => scroller.current,
  }));

  return (
    <div ref={scroller} className="h-full overflow-y-auto scrollbar-thin" tabIndex={0} aria-label="Book text" data-testid="reader-scroll">
      {loading && (
        <div className="flex h-full items-center justify-center">
          <Loader2 className="animate-spin text-muted-foreground" />
        </div>
      )}
      <article
        className="reflow-article mx-auto py-10 text-foreground"
        style={{
          maxWidth: 720 + prefs.margins * 2,
          paddingInline: prefs.margins,
          fontFamily: FONTS[prefs.fontFamily],
          fontSize: prefs.fontSize,
          lineHeight: prefs.lineHeight,
          textAlign: prefs.textAlign,
          letterSpacing: prefs.fontFamily === "dyslexic" ? "0.03em" : undefined,
          wordSpacing: prefs.fontFamily === "dyslexic" ? "0.12em" : undefined,
          ["--para-spacing" as string]: prefs.paragraphSpacing,
          hyphens: prefs.textAlign === "justify" ? "auto" : undefined,
        }}
        lang="en"
      >
        {sections.map((s) => (
          <section key={s.n} data-reflow-page={s.n} aria-label={`Page ${s.n}`} style={{ contentVisibility: "auto", containIntrinsicSize: "auto 800px" }}>
            <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground select-none" aria-hidden>
              <span className="h-px flex-1 bg-border" /> {s.n} <span className="h-px flex-1 bg-border" />
            </div>
            {s.paras.length ? s.paras.map((p, i) => <p key={i}>{p}</p>) : <p className="text-sm text-muted-foreground italic">(No text on this page — it may be an image or a scan.)</p>}
          </section>
        ))}
      </article>
    </div>
  );
});
