"use client";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, BookOpen, Clock, Download, FileText, Heart, Highlighter, Loader2, Pencil, RotateCw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { DeleteBookDialog, RenameBookDialog } from "@/components/library/book-actions";
import { ProgressLine } from "@/components/library/book-card";
import { BookCover } from "@/components/library/book-cover";
import { useUser } from "@/components/shell/user-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/client/api";
import { formatBytes, formatDuration, relativeTime, useBook, useUpdateBook } from "@/lib/client/hooks";
import { downloadForOffline } from "@/lib/client/offline";
import { cn } from "@/lib/utils";

export function BookDetails({ id }: { id: string }) {
  const { data: book, isLoading, error } = useBook(id);
  const user = useUser();
  const router = useRouter();
  const update = useUpdateBook();
  const qc = useQueryClient();
  const [rename, setRename] = useState(false);
  const [del, setDel] = useState(false);

  if (isLoading) return <Skeleton className="h-80 w-full rounded-3xl" />;
  if (error || !book) {
    return (
      <div className="py-20 text-center">
        <p className="text-lg">This book couldn&rsquo;t be found.</p>
        <Button asChild variant="outline" className="mt-4">
          <Link href="/library">Back to library</Link>
        </Button>
      </div>
    );
  }
  const pct = book.progress?.percentage ?? 0;
  const ready = book.processingStatus === "READY";
  const stats = [
    { icon: FileText, label: "Pages", value: book.totalPages || "—" },
    { icon: Clock, label: "Time read", value: formatDuration(book.totalReadingSeconds) },
    { icon: Highlighter, label: "Highlights", value: book.counts.highlights },
    { icon: BookOpen, label: "Bookmarks", value: book.counts.bookmarks },
  ];

  return (
    <div>
      <Button asChild variant="ghost" size="sm" className="mb-6 -ml-2 text-muted-foreground">
        <Link href="/library">
          <ArrowLeft /> Library
        </Link>
      </Button>
      <div className="grid gap-10 md:grid-cols-[240px_1fr]">
        <div className="mx-auto w-48 md:w-full">
          <BookCover book={book} priority />
        </div>
        <div>
          <div className="flex flex-wrap gap-2">
            <Badge variant="secondary">{{ NOT_STARTED: "Not started", READING: "Reading", COMPLETED: "Finished" }[book.readingStatus]}</Badge>
            {book.category && <Badge variant="outline">{book.category}</Badge>}
            {book.tags.map((t) => (
              <Badge key={t} variant="outline">
                #{t}
              </Badge>
            ))}
            {book.isArchived && <Badge variant="outline">Archived</Badge>}
          </div>
          <h1 className="mt-3 font-serif text-4xl leading-tight font-medium tracking-tight">{book.title}</h1>
          <p className="mt-1 text-lg text-muted-foreground">{book.author ?? "Unknown author"}</p>
          {book.description && <p className="mt-4 max-w-2xl leading-relaxed text-muted-foreground">{book.description}</p>}

          {book.processingStatus === "FAILED" ? (
            <div className="mt-6 flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4">
              <AlertTriangle className="mt-0.5 size-5 text-destructive" />
              <div className="flex-1">
                <p className="font-medium">Processing failed</p>
                <p className="text-sm text-muted-foreground">{book.processingError}</p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  try {
                    await api(`/api/books/${id}/reprocess`, { method: "POST" });
                    void qc.invalidateQueries({ queryKey: ["book", id] });
                  } catch (e) {
                    toast.error(errorMessage(e));
                  }
                }}
              >
                <RotateCw /> Retry
              </Button>
            </div>
          ) : !ready ? (
            <div className="mt-6 flex items-center gap-3 rounded-xl border p-4" role="status">
              <Loader2 className="size-5 animate-spin text-primary" />
              <p className="text-sm">{book.processingStep ?? "Processing"}…</p>
            </div>
          ) : (
            <div className="mt-8 max-w-md">
              <ProgressLine pct={pct} className="h-1.5" />
              <p className="mt-2 text-sm text-muted-foreground tabular-nums">
                {book.progress ? `Page ${book.progress.currentPage} of ${book.totalPages} — ${pct.toFixed(1)}% completed · last read ${relativeTime(book.progress.lastReadAt)}` : "Not started yet"}
              </p>
            </div>
          )}

          <div className="mt-6 flex flex-wrap gap-2">
            {ready && (
              <Button asChild className="h-11 px-5">
                <Link href={`/reader/${id}`}>
                  <BookOpen /> {book.progress ? "Resume reading" : "Start reading"}
                </Link>
              </Button>
            )}
            <Button variant="outline" className="h-11" onClick={() => update.mutate({ id, isFavorite: !book.isFavorite })} aria-pressed={book.isFavorite}>
              <Heart className={cn(book.isFavorite && "fill-current text-primary")} /> {book.isFavorite ? "Favorited" : "Favorite"}
            </Button>
            <Button variant="outline" className="h-11" onClick={() => setRename(true)}>
              <Pencil /> Edit
            </Button>
            {ready && (
              <Button variant="outline" className="h-11" onClick={() => void downloadForOffline(user.id, book)}>
                <Download /> Offline
              </Button>
            )}
            <Button variant="ghost" className="h-11 text-destructive" onClick={() => setDel(true)}>
              <Trash2 /> Delete
            </Button>
          </div>

          <dl className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {stats.map((s) => (
              <div key={s.label} className="rounded-xl border bg-card p-4">
                <s.icon className="size-4 text-primary" aria-hidden />
                <dd className="mt-2 font-serif text-2xl tabular-nums">{s.value}</dd>
                <dt className="text-xs text-muted-foreground">{s.label}</dt>
              </div>
            ))}
          </dl>
          <dl className="mt-8 grid max-w-xl grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            <dt className="text-muted-foreground">File</dt>
            <dd className="truncate">{book.fileName}</dd>
            <dt className="text-muted-foreground">Size</dt>
            <dd>{formatBytes(book.fileSize)}</dd>
            <dt className="text-muted-foreground">Added</dt>
            <dd>{new Date(book.createdAt).toLocaleDateString()}</dd>
            <dt className="text-muted-foreground">Text layer</dt>
            <dd>{book.hasTextLayer ? "Searchable text" : "No extractable text (scanned?) — area highlights available"}</dd>
            {book.language && (
              <>
                <dt className="text-muted-foreground">Language</dt>
                <dd>{book.language}</dd>
              </>
            )}
          </dl>
          {ready && book.counts.highlights + book.counts.notes + book.counts.bookmarks > 0 && (
            <div className="mt-8 flex flex-wrap gap-2 text-sm">
              <span className="text-muted-foreground">Export notes:</span>
              <a className="text-primary underline-offset-4 hover:underline" href={`/api/export?bookId=${id}&format=md`}>Markdown</a>
              <a className="text-primary underline-offset-4 hover:underline" href={`/api/export?bookId=${id}&format=txt`}>Text</a>
              <a className="text-primary underline-offset-4 hover:underline" href={`/api/export?bookId=${id}&format=pdf`}>PDF</a>
              <a className="text-primary underline-offset-4 hover:underline" href={`/api/export?bookId=${id}&format=annotated`}>Annotated PDF</a>
            </div>
          )}
        </div>
      </div>
      <RenameBookDialog book={book} open={rename} onOpenChange={setRename} />
      <DeleteBookDialog book={book} open={del} onOpenChange={setDel} onDeleted={() => router.replace("/library")} />
    </div>
  );
}
