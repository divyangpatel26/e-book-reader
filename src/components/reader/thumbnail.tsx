"use client";
import { memo, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { PDFDocumentProxy } from "./pdfjs";

/** LRU cache of rendered thumbnails (object URLs), shared across panels. */
const cache = new Map<string, string>();
const MAX = 400;
function remember(key: string, url: string) {
  cache.set(key, url);
  if (cache.size > MAX) {
    const oldest = cache.keys().next().value!;
    URL.revokeObjectURL(cache.get(oldest)!);
    cache.delete(oldest);
  }
}

let queue = Promise.resolve();

export const Thumbnail = memo(function Thumbnail({ doc, docKey, page, width = 110, className }: { doc: PDFDocumentProxy; docKey: string; page: number; width?: number; className?: string }) {
  const key = `${docKey}:${page}:${width}`;
  const [src, setSrc] = useState(() => cache.get(key) ?? null);
  const ref = useRef<HTMLDivElement>(null);
  const [aspect, setAspect] = useState(1.3);

  useEffect(() => {
    if (src) return;
    const el = ref.current;
    if (!el) return;
    let cancelled = false;
    const io = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      io.disconnect();
      // Serialize thumbnail renders so they never compete with the main pages.
      queue = queue.then(async () => {
        if (cancelled) return;
        try {
          const p = await doc.getPage(page);
          const base = p.getViewport({ scale: 1 });
          const vp = p.getViewport({ scale: (width * 2) / base.width });
          setAspect(base.height / base.width);
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(vp.width);
          canvas.height = Math.ceil(vp.height);
          await p.render({ canvas, viewport: vp }).promise;
          const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.7));
          canvas.width = canvas.height = 0;
          if (!blob) return;
          const url = URL.createObjectURL(blob);
          remember(key, url);
          if (!cancelled) setSrc(url);
        } catch {
          // ignore
        }
      });
    });
    io.observe(el);
    return () => {
      cancelled = true;
      io.disconnect();
    };
  }, [doc, page, width, key, src]);

  return (
    <div ref={ref} className={cn("overflow-hidden rounded-sm bg-white shadow-sm ring-1 ring-black/10", className)} style={{ width, aspectRatio: `1 / ${aspect}` }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} alt="" className="size-full object-cover" /> : <div className="size-full animate-pulse bg-muted" />}
    </div>
  );
});
