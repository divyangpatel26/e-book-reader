"use client";
import { AlertTriangle, Check, CloudOff, Copy, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { Highlight, HighlightColor } from "@/lib/client/hooks";
import type { SyncStatus } from "@/lib/client/progress-sync";
import { cn } from "@/lib/utils";
import { HIGHLIGHT_STYLES } from "./pdfjs";

export function SyncIndicator({ status, lastSyncedAt }: { status: SyncStatus; lastSyncedAt: number | null }) {
  const map: Record<SyncStatus, { icon: React.ReactNode; text: string; cls?: string }> = {
    idle: { icon: <Check className="size-3.5" />, text: lastSyncedAt ? "Progress saved" : "Ready" },
    saving: { icon: <Loader2 className="size-3.5 animate-spin" />, text: "Saving progress…" },
    saved: { icon: <Check className="size-3.5" />, text: "Progress saved" },
    offline: { icon: <CloudOff className="size-3.5" />, text: "Offline — changes saved locally", cls: "text-amber-700 dark:text-amber-300" },
    error: { icon: <RefreshCw className="size-3.5" />, text: "Synchronization failed — retrying", cls: "text-destructive" },
    conflict: { icon: <AlertTriangle className="size-3.5" />, text: "Newer progress on another device", cls: "text-amber-700 dark:text-amber-300" },
  };
  const s = map[status];
  return (
    <span role="status" aria-live="polite" className={cn("inline-flex items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground", s.cls)} data-testid="sync-status" data-status={status}>
      {s.icon}
      <span className="hidden lg:inline">{s.text}</span>
      <span className="sr-only lg:hidden">{s.text}</span>
    </span>
  );
}

export function ColorPicker({ value, onPick }: { value?: HighlightColor; onPick: (c: HighlightColor) => void }) {
  return (
    <div className="flex gap-1.5" role="radiogroup" aria-label="Highlight colour">
      {(Object.keys(HIGHLIGHT_STYLES) as HighlightColor[]).map((c) => (
        <button
          key={c}
          role="radio"
          aria-checked={value === c}
          aria-label={HIGHLIGHT_STYLES[c].label}
          onClick={() => onPick(c)}
          className={cn("size-7 rounded-full ring-offset-2 ring-offset-popover transition-transform hover:scale-110", value === c && "ring-2 ring-ring")}
          style={{ background: HIGHLIGHT_STYLES[c].swatch }}
          data-testid={`hl-color-${c}`}
        />
      ))}
    </div>
  );
}

function useClampedPosition(anchor: { x: number; y: number }, width: number) {
  const vw = typeof window === "undefined" ? 1200 : window.innerWidth;
  const left = Math.min(Math.max(8, anchor.x - width / 2), vw - width - 8);
  const top = Math.max(8, anchor.y);
  return { left, top };
}

/** Floating toolbar shown after selecting text: pick a colour, optionally add a note. */
export function SelectionPopover({ anchor, onHighlight, onCopy, onClose }: { anchor: { x: number; y: number }; onHighlight: (c: HighlightColor, note?: string) => void; onCopy: () => void; onClose: () => void }) {
  const [noting, setNoting] = useState(false);
  const [note, setNote] = useState("");
  const [color, setColor] = useState<HighlightColor>("YELLOW");
  const ref = useRef<HTMLDivElement>(null);
  const pos = useClampedPosition(anchor, noting ? 300 : 270);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div ref={ref} className="fixed z-50 rounded-xl border bg-popover p-2.5 text-popover-foreground shadow-xl" style={pos} data-testid="selection-popover" onPointerDown={(e) => e.stopPropagation()}>
      <div className="flex items-center gap-2">
        <ColorPicker value={noting ? color : undefined} onPick={(c) => (noting ? setColor(c) : onHighlight(c))} />
        <div className="mx-1 h-6 w-px bg-border" />
        <Button size="sm" variant="ghost" onClick={() => setNoting((n) => !n)}>
          Note
        </Button>
        <Button size="icon-sm" variant="ghost" onClick={onCopy} aria-label="Copy text">
          <Copy />
        </Button>
      </div>
      {noting && (
        <div className="mt-2 w-[276px] space-y-2">
          <Textarea autoFocus rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Write a note…" aria-label="Note for this highlight" />
          <div className="flex justify-end">
            <Button size="sm" onClick={() => onHighlight(color, note.trim() || undefined)}>
              Save highlight
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Opened by clicking an existing highlight. */
export function HighlightPopover({
  highlight, anchor, onRecolor, onAddNote, onEditNote, onDelete, onClose,
}: {
  highlight: Highlight;
  anchor: { x: number; y: number };
  onRecolor: (c: HighlightColor) => void;
  onAddNote: (content: string) => void;
  onEditNote: (id: string, content: string) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const existing = highlight.notes[0];
  const [note, setNote] = useState(existing?.content ?? "");
  const pos = useClampedPosition(anchor, 300);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const onDown = () => onClose();
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [onClose]);
  return (
    <div className="fixed z-50 w-[300px] space-y-3 rounded-xl border bg-popover p-3 text-popover-foreground shadow-xl" style={pos} onPointerDown={(e) => e.stopPropagation()} role="dialog" aria-label="Highlight">
      <div className="flex items-center justify-between">
        <ColorPicker value={highlight.highlightColor} onPick={onRecolor} />
        <Button size="icon-sm" variant="ghost" onClick={onDelete} aria-label="Delete highlight">
          <Trash2 />
        </Button>
      </div>
      {highlight.highlightedText && <p className="line-clamp-3 font-serif text-sm text-muted-foreground">“{highlight.highlightedText}”</p>}
      <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note…" aria-label="Note" />
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
        <Button
          size="sm"
          disabled={!note.trim() || note.trim() === existing?.content}
          onClick={() => {
            if (existing) onEditNote(existing.id, note.trim());
            else onAddNote(note.trim());
            onClose();
          }}
        >
          Save note
        </Button>
      </div>
    </div>
  );
}
