"use client";
import { CheckSquare, LayoutGrid, Library, List, Search, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { EmptyState } from "@/components/page-header";
import { openUpload } from "@/components/shell/app-shell";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useBooks, useBulkBooks, useCollections, type BookFilters } from "@/lib/client/hooks";
import { BookGrid, BookGridCard, BookListRow } from "./book-card";

interface Props {
  /** Fixed filters (e.g. favorites page, collection page) */
  base?: BookFilters;
  emptyTitle?: string;
  emptyBody?: string;
  hideStatusFilter?: boolean;
}

export function LibraryView({ base = {}, emptyTitle = "Your library is empty", emptyBody = "Upload a PDF to start your bookshelf.", hideStatusFilter }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [view, setView] = useState<"grid" | "list">("grid");
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const { data: collections } = useCollections();
  const bulk = useBulkBooks();

  useEffect(() => {
    const v = localStorage.getItem("folio:library-view");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- persisted UI preference, read after hydration
    if (v === "list" || v === "grid") setView(v);
  }, []);

  const filters: BookFilters = useMemo(
    () => ({
      sort: params.get("sort") ?? (params.get("status") === "reading" ? "opened" : "added"),
      status: params.get("status") ?? "all",
      archived: params.get("archived") ?? "false",
      collectionId: params.get("collection") ?? undefined,
      q: params.get("q") ?? undefined,
      page: Number(params.get("page") ?? 1),
      pageSize: 48,
      ...base,
    }),
    [params, base],
  );
  const { data, isLoading, isError, refetch } = useBooks(filters);

  const setParam = (k: string, v: string | null) => {
    const sp = new URLSearchParams(params.toString());
    if (v === null || v === "") sp.delete(k);
    else sp.set(k, v);
    if (k !== "page") sp.delete("page");
    router.replace(`${pathname}?${sp.toString()}`, { scroll: false });
  };

  // debounce search input → URL
  useEffect(() => {
    const t = setTimeout(() => {
      if ((params.get("q") ?? "") !== query) setParam("q", query || null);
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const toggleSel = (id: string, v: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      if (v) n.add(id);
      else n.delete(id);
      return n;
    });
  const runBulk = (action: string, collectionId?: string) => {
    bulk.mutate({ bookIds: [...selected], action, collectionId }, { onSuccess: () => setSelected(new Set()) });
  };

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search title, author, file name, category or tag"
            className="h-10 pl-9"
            aria-label="Search library"
          />
          {query && (
            <button className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground" onClick={() => setQuery("")} aria-label="Clear search">
              <X className="size-4" />
            </button>
          )}
        </div>
        {!hideStatusFilter && (
          <Select value={filters.status} onValueChange={(v) => setParam("status", v === "all" ? null : v)}>
            <SelectTrigger className="h-10 w-[150px]" aria-label="Filter by reading status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All books</SelectItem>
              <SelectItem value="reading">Currently reading</SelectItem>
              <SelectItem value="not_started">Not started</SelectItem>
              <SelectItem value="completed">Finished</SelectItem>
            </SelectContent>
          </Select>
        )}
        {!base.collectionId && (
          <Select value={filters.collectionId ?? "any"} onValueChange={(v) => setParam("collection", v === "any" ? null : v)}>
            <SelectTrigger className="h-10 w-[160px]" aria-label="Filter by collection">
              <SelectValue placeholder="Collection" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="any">All collections</SelectItem>
              {collections?.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Select value={filters.sort} onValueChange={(v) => setParam("sort", v)}>
          <SelectTrigger className="h-10 w-[170px]" aria-label="Sort books">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="opened">Recently opened</SelectItem>
            <SelectItem value="added">Recently added</SelectItem>
            <SelectItem value="title">Title A–Z</SelectItem>
            <SelectItem value="author">Author A–Z</SelectItem>
            <SelectItem value="pages">Longest first</SelectItem>
            <SelectItem value="size">Largest file</SelectItem>
          </SelectContent>
        </Select>
        <Select value={filters.archived} onValueChange={(v) => setParam("archived", v === "false" ? null : v)}>
          <SelectTrigger className="h-10 w-[130px]" aria-label="Archived books">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="false">Active</SelectItem>
            <SelectItem value="true">Archived</SelectItem>
            <SelectItem value="any">Everything</SelectItem>
          </SelectContent>
        </Select>
        <ToggleGroup
          type="single"
          variant="outline"
          value={view}
          onValueChange={(v) => {
            if (!v) return;
            setView(v as "grid" | "list");
            localStorage.setItem("folio:library-view", v);
          }}
          aria-label="Layout"
        >
          <ToggleGroupItem value="grid" aria-label="Grid view" className="h-10 w-10">
            <LayoutGrid />
          </ToggleGroupItem>
          <ToggleGroupItem value="list" aria-label="List view" className="h-10 w-10">
            <List />
          </ToggleGroupItem>
        </ToggleGroup>
        <Button variant={selecting ? "secondary" : "outline"} className="h-10" onClick={() => { setSelecting((s) => !s); setSelected(new Set()); }} aria-pressed={selecting}>
          <CheckSquare /> Select
        </Button>
      </div>

      {selecting && (
        <div className="sticky top-14 z-20 mb-5 flex flex-wrap items-center gap-2 rounded-xl border bg-card/95 px-3 py-2 shadow-sm backdrop-blur md:top-2" role="toolbar" aria-label="Bulk actions">
          <span className="mr-2 text-sm font-medium">{selected.size} selected</span>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set(data?.items.map((b) => b.id)))}>Select all</Button>
          <Button size="sm" variant="ghost" disabled={!selected.size} onClick={() => runBulk("favorite")}>Favorite</Button>
          <Button size="sm" variant="ghost" disabled={!selected.size} onClick={() => runBulk(filters.archived === "true" ? "unarchive" : "archive")}>
            {filters.archived === "true" ? "Unarchive" : "Archive"}
          </Button>
          <Button size="sm" variant="ghost" disabled={!selected.size} onClick={() => runBulk("markCompleted")}>Mark finished</Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="ghost" disabled={!selected.size || !collections?.length}>Add to collection</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              {collections?.map((c) => (
                <DropdownMenuItem key={c.id} onSelect={() => runBulk("addToCollection", c.id)}>
                  {c.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {base.collectionId && (
            <Button size="sm" variant="ghost" disabled={!selected.size} onClick={() => runBulk("removeFromCollection", base.collectionId)}>Remove from collection</Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="text-destructive"
            disabled={!selected.size}
            onClick={() => {
              if (confirm(`Permanently delete ${selected.size} book(s) with their notes and progress? This can't be undone.`)) runBulk("delete");
            }}
          >
            Delete
          </Button>
        </div>
      )}

      {isLoading ? (
        <BookGrid>
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i}>
              <Skeleton className="aspect-[2/3] w-full" />
              <Skeleton className="mt-3 h-4 w-3/4" />
              <Skeleton className="mt-2 h-3 w-1/2" />
            </div>
          ))}
        </BookGrid>
      ) : isError ? (
        <EmptyState icon={Library} title="Couldn’t load your library" body="Check your connection and try again." action={<Button onClick={() => refetch()}>Retry</Button>} />
      ) : !data?.items.length ? (
        filters.q || filters.status !== "all" || filters.collectionId || filters.archived !== "false" ? (
          <EmptyState icon={Search} title="No matching books" body="Try a different search or clear the filters." action={<Button variant="outline" onClick={() => router.replace(pathname)}>Clear filters</Button>} />
        ) : (
          <EmptyState icon={Library} title={emptyTitle} body={emptyBody} action={<Button onClick={openUpload}>Upload a PDF</Button>} />
        )
      ) : view === "grid" ? (
        <BookGrid>
          {data.items.map((b, i) => (
            <BookGridCard key={b.id} book={b} priority={i < 6} selectable={selecting} selected={selected.has(b.id)} onSelectedChange={(v) => toggleSel(b.id, v)} />
          ))}
        </BookGrid>
      ) : (
        <div className="divide-y rounded-2xl border bg-card">
          {data.items.map((b) => (
            <BookListRow key={b.id} book={b} selectable={selecting} selected={selected.has(b.id)} onSelectedChange={(v) => toggleSel(b.id, v)} />
          ))}
        </div>
      )}

      {data && pages > 1 && (
        <nav className="mt-10 flex items-center justify-center gap-2" aria-label="Pagination">
          <Button variant="outline" disabled={filters.page! <= 1} onClick={() => setParam("page", String(filters.page! - 1))}>
            Previous
          </Button>
          <span className="px-3 text-sm text-muted-foreground tabular-nums">
            Page {filters.page} of {pages} · {data.total} books
          </span>
          <Button variant="outline" disabled={filters.page! >= pages} onClick={() => setParam("page", String(filters.page! + 1))}>
            Next
          </Button>
        </nav>
      )}
    </div>
  );
}
