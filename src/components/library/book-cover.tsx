"use client";
import { AlertTriangle, Loader2 } from "lucide-react";
import { useState } from "react";
import type { BookCard } from "@/lib/client/hooks";
import { cn } from "@/lib/utils";

const FALLBACK_COLORS = ["#2b3a4a", "#7a2e22", "#3f5b45", "#4a3b5c", "#5c4a2e", "#2e4a5c"];

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** Book cover with spine shading; generated typographic cover when no thumbnail exists. */
export function BookCover({ book, className, priority }: { book: Pick<BookCard, "id" | "title" | "author" | "coverUrl" | "processingStatus">; className?: string; priority?: boolean }) {
  const [failed, setFailed] = useState(false);
  const processing = book.processingStatus === "PENDING" || book.processingStatus === "PROCESSING";
  const showImage = book.coverUrl && !failed;
  const bg = FALLBACK_COLORS[hash(book.id) % FALLBACK_COLORS.length];

  return (
    <div
      className={cn(
        "relative aspect-[2/3] w-full overflow-hidden rounded-r-md rounded-l-[3px] bg-muted shadow-[0_1px_2px_rgba(0,0,0,0.12),0_10px_24px_-12px_rgba(0,0,0,0.45)]",
        className,
      )}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element -- private, auth-gated thumbnails
        <img
          src={book.coverUrl!}
          alt=""
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          onError={() => setFailed(true)}
          className="absolute inset-0 size-full object-cover"
        />
      ) : (
        <div className="absolute inset-0 flex flex-col justify-between p-[9%] text-[#f6efe4]" style={{ background: bg }}>
          <div className="h-px w-1/4 bg-current opacity-60" />
          <div>
            <p className="line-clamp-4 font-serif text-[clamp(0.8rem,1.4vw,1.15rem)] leading-tight">{book.title}</p>
            {book.author && <p className="mt-1.5 line-clamp-1 text-[0.65rem] opacity-75">{book.author}</p>}
          </div>
        </div>
      )}
      {/* spine */}
      <div className="pointer-events-none absolute inset-y-0 left-0 w-[6%] bg-gradient-to-r from-black/25 via-white/10 to-transparent" />
      {processing && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background/75 text-xs backdrop-blur-sm">
          <Loader2 className="size-5 animate-spin text-primary" />
          Processing
        </div>
      )}
      {book.processingStatus === "FAILED" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background/85 p-2 text-center text-xs text-destructive">
          <AlertTriangle className="size-5" />
          Processing failed
        </div>
      )}
    </div>
  );
}
