"use client";
import { Check, Heart, MoreHorizontal } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useUser } from "@/components/shell/user-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { formatBytes, relativeTime, useUpdateBook, type BookCard } from "@/lib/client/hooks";
import { cn } from "@/lib/utils";
import { BookMenuItems, DeleteBookDialog, RenameBookDialog } from "./book-actions";
import { BookCover } from "./book-cover";

const STATUS_LABEL = { NOT_STARTED: "Not started", READING: "Reading", COMPLETED: "Finished" } as const;

interface Props {
  book: BookCard;
  selectable?: boolean;
  selected?: boolean;
  onSelectedChange?: (v: boolean) => void;
  priority?: boolean;
}

function useBookDialogs(book: BookCard) {
  const [rename, setRename] = useState(false);
  const [del, setDel] = useState(false);
  const dialogs = (
    <>
      <RenameBookDialog book={book} open={rename} onOpenChange={setRename} />
      <DeleteBookDialog book={book} open={del} onOpenChange={setDel} />
    </>
  );
  return { dialogs, openRename: () => setRename(true), openDelete: () => setDel(true) };
}

function href(book: BookCard) {
  return book.processingStatus === "READY" ? `/reader/${book.id}` : `/books/${book.id}`;
}

export function ProgressLine({ pct, className }: { pct: number; className?: string }) {
  return (
    <div className={cn("h-1 w-full overflow-hidden rounded-full bg-muted", className)} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label="Reading progress">
      <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${Math.min(100, pct)}%` }} />
    </div>
  );
}

export function BookGridCard({ book, selectable, selected, onSelectedChange, priority }: Props) {
  const user = useUser();
  const update = useUpdateBook();
  const { dialogs, openRename, openDelete } = useBookDialogs(book);
  const pct = book.progress?.percentage ?? 0;

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <article className="group relative" data-testid="book-card" data-book-id={book.id}>
          <Link
            href={href(book)}
            onClick={(e) => {
              if (selectable) {
                e.preventDefault();
                onSelectedChange?.(!selected);
              }
            }}
            className="block rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background focus-visible:outline-none"
            aria-label={`${book.title}${book.author ? ` by ${book.author}` : ""}${book.progress ? `, ${Math.round(pct)}% read` : ""}`}
          >
            <div className="transition-transform duration-300 group-hover:-translate-y-1">
              <BookCover book={book} priority={priority} />
            </div>
          </Link>
          {selectable && (
            <button
              onClick={() => onSelectedChange?.(!selected)}
              className={cn("absolute top-2 left-2 flex size-6 items-center justify-center rounded-full border-2 border-white shadow", selected ? "bg-primary text-primary-foreground" : "bg-black/30")}
              aria-label={selected ? "Deselect book" : "Select book"}
              aria-pressed={selected}
            >
              {selected && <Check className="size-3.5" />}
            </button>
          )}
          <button
            onClick={() => update.mutate({ id: book.id, isFavorite: !book.isFavorite })}
            className={cn(
              "absolute top-2 right-2 flex size-8 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur transition-opacity focus-visible:opacity-100",
              book.isFavorite ? "opacity-100" : "opacity-0 group-hover:opacity-100",
            )}
            aria-label={book.isFavorite ? "Remove from favorites" : "Add to favorites"}
            aria-pressed={book.isFavorite}
          >
            <Heart className={cn("size-4", book.isFavorite && "fill-current text-rose-300")} />
          </button>
          <div className="mt-3 flex items-start gap-1">
            <div className="min-w-0 flex-1">
              <h3 className="line-clamp-2 text-[0.92rem] leading-snug font-medium">{book.title}</h3>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">{book.author ?? "Unknown author"}</p>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" className="-mr-1.5 shrink-0 text-muted-foreground" aria-label={`Actions for ${book.title}`}>
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <BookMenuItems book={book} kind="dropdown" userId={user.id} onRename={openRename} onDelete={openDelete} />
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          {book.processingStatus === "READY" && (
            <div className="mt-2">
              <ProgressLine pct={pct} />
              <div className="mt-1.5 flex justify-between text-[0.7rem] text-muted-foreground tabular-nums">
                <span>{book.progress ? `p. ${book.progress.currentPage} / ${book.totalPages}` : `${book.totalPages} pages`}</span>
                <span>{book.readingStatus === "COMPLETED" ? "Finished" : book.progress ? `${pct.toFixed(0)}%` : "New"}</span>
              </div>
            </div>
          )}
          {dialogs}
        </article>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-56">
        <BookMenuItems book={book} kind="context" userId={user.id} onRename={openRename} onDelete={openDelete} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

export function BookListRow({ book, selectable, selected, onSelectedChange }: Props) {
  const user = useUser();
  const update = useUpdateBook();
  const { dialogs, openRename, openDelete } = useBookDialogs(book);
  const pct = book.progress?.percentage ?? 0;

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div className="group flex items-center gap-4 rounded-xl px-3 py-3 hover:bg-accent/50" data-testid="book-row">
          {selectable && (
            <input type="checkbox" checked={selected} onChange={(e) => onSelectedChange?.(e.target.checked)} className="size-4 accent-[var(--primary)]" aria-label={`Select ${book.title}`} />
          )}
          <Link href={href(book)} className="w-11 shrink-0" tabIndex={-1} aria-hidden>
            <BookCover book={book} />
          </Link>
          <div className="min-w-0 flex-1">
            <Link href={href(book)} className="line-clamp-1 font-medium hover:underline">
              {book.title}
            </Link>
            <p className="truncate text-sm text-muted-foreground">
              {book.author ?? "Unknown author"} · {book.totalPages || "—"} pages · {formatBytes(book.fileSize)}
            </p>
          </div>
          <div className="hidden w-40 sm:block">
            <ProgressLine pct={pct} />
            <p className="mt-1 text-xs text-muted-foreground tabular-nums">{book.progress ? `p. ${book.progress.currentPage} · ${pct.toFixed(1)}%` : "Not started"}</p>
          </div>
          <Badge variant="secondary" className="hidden md:inline-flex">
            {STATUS_LABEL[book.readingStatus]}
          </Badge>
          <span className="hidden w-28 text-right text-xs text-muted-foreground lg:block">{relativeTime(book.lastOpenedAt)}</span>
          <Button variant="ghost" size="icon-sm" onClick={() => update.mutate({ id: book.id, isFavorite: !book.isFavorite })} aria-label={book.isFavorite ? "Remove from favorites" : "Add to favorites"} aria-pressed={book.isFavorite}>
            <Heart className={cn(book.isFavorite && "fill-current text-primary")} />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${book.title}`}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <BookMenuItems book={book} kind="dropdown" userId={user.id} onRename={openRename} onDelete={openDelete} />
            </DropdownMenuContent>
          </DropdownMenu>
          {dialogs}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-56">
        <BookMenuItems book={book} kind="context" userId={user.id} onRename={openRename} onDelete={openDelete} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

export function BookGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">{children}</div>;
}
