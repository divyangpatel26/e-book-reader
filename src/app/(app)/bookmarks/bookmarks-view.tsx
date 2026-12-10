"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bookmark, Trash2 } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { toast } from "sonner";
import { BookCover } from "@/components/library/book-cover";
import { EmptyState } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/client/api";
import { keys, type Bookmark as BookmarkT } from "@/lib/client/hooks";

type Row = BookmarkT & { book: { id: string; title: string; author: string | null; coverUrl: string | null; totalPages: number } };

export function BookmarksView() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: keys.bookmarks(), queryFn: () => api<Row[]>("/api/bookmarks") });
  const groups = useMemo(() => {
    const m = new Map<string, { book: Row["book"]; items: Row[] }>();
    for (const b of data ?? []) {
      const g = m.get(b.book.id) ?? { book: b.book, items: [] };
      g.items.push(b);
      m.set(b.book.id, g);
    }
    for (const g of m.values()) g.items.sort((a, b) => a.pageNumber - b.pageNumber);
    return [...m.values()];
  }, [data]);

  if (isLoading) return <Skeleton className="h-60 w-full rounded-2xl" />;
  if (!groups.length) {
    return <EmptyState icon={Bookmark} title="No bookmarks yet" body="While reading, press B or tap the bookmark icon to mark a page you want to return to. Your reading position is always saved automatically." />;
  }
  return (
    <div className="space-y-10">
      {groups.map((g) => (
        <section key={g.book.id} className="grid gap-6 md:grid-cols-[96px_1fr]">
          <Link href={`/books/${g.book.id}`} className="hidden w-24 md:block" tabIndex={-1} aria-hidden>
            <BookCover book={{ ...g.book, processingStatus: "READY" }} />
          </Link>
          <div>
            <h2 className="font-serif text-2xl font-medium">{g.book.title}</h2>
            <p className="mb-3 text-sm text-muted-foreground">{g.book.author ?? "Unknown author"}</p>
            <ul className="divide-y rounded-xl border bg-card">
              {g.items.map((b) => (
                <li key={b.id} className="group flex items-center gap-4 px-4 py-3">
                  <span className="w-14 shrink-0 text-sm text-muted-foreground tabular-nums">p. {b.pageNumber}</span>
                  <Link href={`/reader/${g.book.id}?page=${b.pageNumber}&offset=${b.normalizedPosition}`} className="min-w-0 flex-1">
                    <p className="truncate font-medium hover:underline">{b.title}</p>
                    {b.description && <p className="truncate text-sm text-muted-foreground">{b.description}</p>}
                  </Link>
                  <span className="hidden text-xs text-muted-foreground sm:block">{new Date(b.createdAt).toLocaleDateString()}</span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="opacity-60 group-hover:opacity-100"
                    aria-label={`Delete bookmark ${b.title}`}
                    onClick={async () => {
                      try {
                        await api(`/api/bookmarks/${b.id}`, { method: "DELETE" });
                        void qc.invalidateQueries({ queryKey: ["bookmarks"] });
                      } catch (e) {
                        toast.error(errorMessage(e));
                      }
                    }}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        </section>
      ))}
    </div>
  );
}
