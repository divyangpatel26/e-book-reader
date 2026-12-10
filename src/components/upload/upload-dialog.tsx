"use client";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, FileUp, Loader2, RotateCw, Upload, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { api } from "@/lib/client/api";
import { formatBytes, keys, type BookCard } from "@/lib/client/hooks";
import { cn } from "@/lib/utils";
import { uploads, useUploads, type UploadItem } from "./upload-store";

export function UploadDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const items = useUploads();
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["books"] });

  const add = (files: FileList | File[] | null) => {
    if (!files?.length) return;
    uploads.add(Array.from(files), refresh);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-serif text-2xl font-medium">Add books</DialogTitle>
          <DialogDescription>PDF files up to {Math.round(uploads.maxBytes / 1048576)} MB each. Your originals are stored privately and never modified.</DialogDescription>
        </DialogHeader>
        <div
          role="button"
          tabIndex={0}
          aria-label="Choose PDF files to upload, or drop them here"
          onClick={() => input.current?.click()}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            add(e.dataTransfer.files);
          }}
          className={cn(
            "flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors",
            dragging ? "border-primary bg-primary/6" : "border-border hover:border-primary/50 hover:bg-accent/40",
          )}
        >
          <div className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <FileUp className="size-6" />
          </div>
          <div>
            <p className="font-medium">Drop PDFs here, or click to browse</p>
            <p className="text-sm text-muted-foreground">You can add several at once.</p>
          </div>
          <input
            ref={input}
            type="file"
            accept="application/pdf,.pdf"
            multiple
            className="sr-only"
            data-testid="upload-input"
            onChange={(e) => {
              add(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
        {items.length > 0 && (
          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {items.map((it) => (
              <UploadRow key={it.id} item={it} onRetry={() => uploads.retry(it.id, refresh)} onClose={() => onOpenChange(false)} />
            ))}
          </div>
        )}
        {items.some((i) => ["done", "failed", "cancelled", "duplicate"].includes(i.state)) && (
          <Button variant="ghost" size="sm" className="self-end" onClick={() => uploads.clearFinished()}>
            Clear finished
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}

function UploadRow({ item, onRetry, onClose }: { item: UploadItem; onRetry: () => void; onClose: () => void }) {
  const label: Record<UploadItem["state"], string> = {
    checking: "Checking…",
    uploading: `Uploading ${Math.round(item.progress * 100)}%`,
    processing: "Processing — reading pages, text and cover…",
    done: "Ready to read",
    failed: item.error ?? "Failed",
    cancelled: "Cancelled",
    duplicate: item.error ?? "Already in your library",
  };
  return (
    <div className="rounded-lg border bg-card p-3" data-testid="upload-row" data-state={item.state}>
      <div className="flex items-start gap-3">
        <div className="mt-0.5">
          {item.state === "done" ? (
            <CheckCircle2 className="size-5 text-green-600" />
          ) : item.state === "failed" ? (
            <AlertCircle className="size-5 text-destructive" />
          ) : item.state === "cancelled" || item.state === "duplicate" ? (
            <AlertCircle className="size-5 text-muted-foreground" />
          ) : (
            <Loader2 className="size-5 animate-spin text-primary" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{item.file.name}</p>
          <p className={cn("text-xs", item.state === "failed" ? "text-destructive" : "text-muted-foreground")} aria-live="polite">
            {formatBytes(item.file.size)} · {label[item.state]}
          </p>
          {(item.state === "uploading" || item.state === "processing") && (
            <Progress value={item.state === "processing" ? 100 : item.progress * 100} className={cn("mt-2 h-1.5", item.state === "processing" && "animate-pulse")} />
          )}
        </div>
        <div className="flex shrink-0 gap-1">
          {(item.state === "done" || item.state === "duplicate") && item.bookId && (
            <Button asChild size="sm" variant="secondary" onClick={onClose}>
              <Link href={`/reader/${item.bookId}`}>Read</Link>
            </Button>
          )}
          {(item.state === "failed" || item.state === "cancelled") && (
            <Button size="icon-sm" variant="ghost" onClick={onRetry} aria-label={`Retry ${item.file.name}`}>
              <RotateCw />
            </Button>
          )}
          {item.state === "uploading" || item.state === "checking" ? (
            <Button size="icon-sm" variant="ghost" onClick={() => uploads.cancel(item.id)} aria-label={`Cancel upload of ${item.file.name}`}>
              <X />
            </Button>
          ) : (
            <Button size="icon-sm" variant="ghost" onClick={() => uploads.dismiss(item.id)} aria-label="Dismiss">
              <X />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Polls processing books from the upload queue and flips them to done/failed. */
export function UploadProcessingWatcher() {
  const items = useUploads();
  const qc = useQueryClient();
  const processing = items.filter((i) => i.state === "processing" && i.bookId).map((i) => i.bookId!);
  const key = processing.join(",");
  useEffect(() => {
    if (!key) return;
    const ids = key.split(",");
    const t = setInterval(async () => {
      for (const id of ids) {
        try {
          const b = await api<BookCard>(`/api/books/${id}`);
          if (b.processingStatus === "READY" || b.processingStatus === "FAILED") {
            uploads.markProcessed(id, b.processingStatus === "READY", b.processingError ?? undefined);
            void qc.invalidateQueries({ queryKey: ["books"] });
            void qc.invalidateQueries({ queryKey: keys.stats });
          }
        } catch {
          // keep polling
        }
      }
    }, 1500);
    return () => clearInterval(t);
  }, [key, qc]);
  return null;
}

export function UploadButton({ onClick, className, compact }: { onClick: () => void; className?: string; compact?: boolean }) {
  return (
    <Button onClick={onClick} className={cn("gap-2", className)} size={compact ? "icon" : "default"} aria-label="Upload book">
      <Upload />
      {!compact && <span>Upload book</span>}
    </Button>
  );
}
