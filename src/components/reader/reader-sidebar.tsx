"use client";
import { Bookmark as BookmarkIcon, ChevronRight, Download, Loader2, Pencil, Search, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { Bookmark, Highlight, Note, TocItem } from "@/lib/client/hooks";
import { cn } from "@/lib/utils";
import { HIGHLIGHT_STYLES, type PDFDocumentProxy } from "./pdfjs";
import { Thumbnail } from "./thumbnail";

export type Panel = "contents" | "pages" | "bookmarks" | "highlights" | "search";

export interface SearchState {
  query: string;
  caseSensitive: boolean;
  wholeWord: boolean;
  hits: { page: number; index: number; snippet: string; matchStart: number; matchLength: number }[];
  active: number;
  total: number;
  loading: boolean;
  searchable: boolean;
  truncated: boolean;
}

interface Props {
  panel: Panel;
  setPanel: (p: Panel) => void;
  onClose: () => void;
  doc: PDFDocumentProxy | null;
  docKey: string;
  totalPages: number;
  currentPage: number;
  toc: TocItem[] | null;
  goTo: (page: number, offset?: number) => void;
  bookmarks: Bookmark[];
  onEditBookmark: (b: Bookmark) => void;
  onDeleteBookmark: (id: string) => void;
  highlights: Highlight[];
  pageNotes: Note[];
  onEditNote: (id: string, content: string) => void;
  onDeleteNote: (id: string) => void;
  onDeleteHighlight: (id: string) => void;
  onAddNoteToHighlight: (h: Highlight, content: string) => void;
  exportBase: string;
  search: SearchState;
  onSearch: (q: string, opts: { caseSensitive: boolean; wholeWord: boolean }) => void;
  onSearchJump: (i: number) => void;
}

const TABS: { id: Panel; label: string }[] = [
  { id: "contents", label: "Contents" },
  { id: "pages", label: "Pages" },
  { id: "bookmarks", label: "Bookmarks" },
  { id: "highlights", label: "Notes" },
  { id: "search", label: "Search" },
];

export function ReaderSidebar(p: Props) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-1 border-b px-2 py-2">
        <div className="flex flex-1 gap-0.5 overflow-x-auto" role="tablist" aria-label="Reader panels">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={p.panel === t.id}
              onClick={() => p.setPanel(t.id)}
              className={cn("rounded-md px-2.5 py-1.5 text-sm whitespace-nowrap", p.panel === t.id ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent/60")}
            >
              {t.label}
            </button>
          ))}
        </div>
        <Button variant="ghost" size="icon-sm" onClick={p.onClose} aria-label="Close panel">
          <X />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin" role="tabpanel">
        {p.panel === "contents" && <Contents {...p} />}
        {p.panel === "pages" && <Pages {...p} />}
        {p.panel === "bookmarks" && <Bookmarks {...p} />}
        {p.panel === "highlights" && <Highlights {...p} />}
        {p.panel === "search" && <SearchPanel {...p} />}
      </div>
    </div>
  );
}

function Contents({ toc, goTo, currentPage, totalPages }: Props) {
  if (!toc?.length) {
    return (
      <div className="p-6 text-sm text-muted-foreground">
        This PDF has no embedded table of contents. Use <strong>Pages</strong> to browse thumbnails, or jump to a page from the bottom bar ({totalPages} pages).
      </div>
    );
  }
  const render = (items: TocItem[], depth: number) =>
    items.map((it, i) => {
      const active = it.page !== null && it.page <= currentPage;
      return (
        <li key={`${depth}-${i}`}>
          <button
            disabled={it.page === null}
            onClick={() => it.page && goTo(it.page)}
            className={cn("flex w-full items-baseline gap-2 rounded-md py-1.5 pr-2 text-left text-sm hover:bg-accent disabled:opacity-50", active ? "text-foreground" : "text-muted-foreground")}
            style={{ paddingLeft: 10 + depth * 14 }}
          >
            <span className="flex-1">{it.title}</span>
            {it.page && <span className="text-xs tabular-nums opacity-70">{it.page}</span>}
          </button>
          {it.children.length > 0 && <ul>{render(it.children, depth + 1)}</ul>}
        </li>
      );
    });
  return <ul className="p-2">{render(toc, 0)}</ul>;
}

function Pages({ doc, docKey, totalPages, currentPage, goTo }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState(Math.min(totalPages, Math.max(60, currentPage + 30)));
  useEffect(() => {
    ref.current?.querySelector(`[data-thumb="${currentPage}"]`)?.scrollIntoView({ block: "center" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!doc) return <Loader2 className="m-6 animate-spin" />;
  return (
    <div ref={ref} className="grid grid-cols-2 gap-x-3 gap-y-4 p-4">
      {Array.from({ length: limit }, (_, i) => i + 1).map((n) => (
        <button key={n} data-thumb={n} onClick={() => goTo(n)} className="flex flex-col items-center gap-1.5" aria-label={`Go to page ${n}`} aria-current={n === currentPage ? "page" : undefined}>
          <Thumbnail doc={doc} docKey={docKey} page={n} className={cn(n === currentPage && "ring-2 ring-primary")} />
          <span className={cn("text-xs tabular-nums", n === currentPage ? "font-semibold text-primary" : "text-muted-foreground")}>{n}</span>
        </button>
      ))}
      {limit < totalPages && (
        <Button variant="outline" className="col-span-2" onClick={() => setLimit((l) => Math.min(totalPages, l + 100))}>
          Show more pages
        </Button>
      )}
    </div>
  );
}

function Bookmarks({ bookmarks, goTo, onEditBookmark, onDeleteBookmark, doc, docKey }: Props) {
  if (!bookmarks.length) {
    return (
      <div className="p-6 text-sm text-muted-foreground">
        No bookmarks yet. Press <kbd className="rounded border px-1">B</kbd> or the bookmark button to save this page. Your reading position is saved automatically — bookmarks are for places you want to return to.
      </div>
    );
  }
  return (
    <ul className="divide-y">
      {bookmarks.map((b) => (
        <li key={b.id} className="group flex gap-3 p-3 hover:bg-accent/40">
          <button onClick={() => goTo(b.pageNumber, b.normalizedPosition)} className="shrink-0" aria-label={`Go to bookmark ${b.title}`}>
            {doc ? <Thumbnail doc={doc} docKey={docKey} page={b.pageNumber} width={52} /> : <BookmarkIcon />}
          </button>
          <div className="min-w-0 flex-1">
            <button onClick={() => goTo(b.pageNumber, b.normalizedPosition)} className="block w-full text-left">
              <p className="truncate text-sm font-medium">{b.title}</p>
              <p className="text-xs text-muted-foreground">
                Page {b.pageNumber} · {new Date(b.createdAt).toLocaleDateString()}
              </p>
              {b.description && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{b.description}</p>}
            </button>
          </div>
          <div className="flex shrink-0 flex-col opacity-60 group-hover:opacity-100">
            <Button variant="ghost" size="icon-xs" onClick={() => onEditBookmark(b)} aria-label={`Edit bookmark ${b.title}`}>
              <Pencil />
            </Button>
            <Button variant="ghost" size="icon-xs" onClick={() => onDeleteBookmark(b.id)} aria-label={`Delete bookmark ${b.title}`}>
              <Trash2 />
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function NoteEditor({ initial, onSave, onCancel }: { initial: string; onSave: (v: string) => void; onCancel: () => void }) {
  const [v, setV] = useState(initial);
  return (
    <div className="mt-2 space-y-2">
      <Textarea value={v} onChange={(e) => setV(e.target.value)} autoFocus rows={3} aria-label="Note" />
      <div className="flex justify-end gap-1">
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" onClick={() => v.trim() && onSave(v.trim())}>
          Save
        </Button>
      </div>
    </div>
  );
}

function Highlights({ highlights, pageNotes, goTo, onEditNote, onDeleteNote, onDeleteHighlight, onAddNoteToHighlight, exportBase }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [filter, setFilter] = useState<string | null>(null);
  const items = useMemo(() => {
    const list: ({ kind: "h"; h: Highlight } | { kind: "n"; n: Note })[] = [
      ...highlights.filter((h) => !filter || h.highlightColor === filter).map((h) => ({ kind: "h" as const, h })),
      ...(filter ? [] : pageNotes.map((n) => ({ kind: "n" as const, n }))),
    ];
    return list.sort((a, b) => (a.kind === "h" ? a.h.pageNumber : a.n.pageNumber) - (b.kind === "h" ? b.h.pageNumber : b.n.pageNumber));
  }, [highlights, pageNotes, filter]);

  return (
    <div>
      <div className="flex items-center gap-1 border-b px-3 py-2">
        <button onClick={() => setFilter(null)} className={cn("rounded px-2 py-0.5 text-xs", !filter ? "bg-accent font-medium" : "text-muted-foreground")}>
          All
        </button>
        {Object.entries(HIGHLIGHT_STYLES).map(([k, s]) => (
          <button key={k} onClick={() => setFilter(filter === k ? null : k)} className={cn("size-5 rounded-full ring-offset-2 ring-offset-background", filter === k && "ring-2 ring-ring")} style={{ background: s.swatch }} aria-label={`Show ${s.label} highlights`} aria-pressed={filter === k} />
        ))}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="ml-auto" aria-label="Export highlights and notes">
              <Download /> Export
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem asChild><a href={`${exportBase}&format=md`}>Markdown (.md)</a></DropdownMenuItem>
            <DropdownMenuItem asChild><a href={`${exportBase}&format=txt`}>Plain text (.txt)</a></DropdownMenuItem>
            <DropdownMenuItem asChild><a href={`${exportBase}&format=pdf`}>PDF summary (.pdf)</a></DropdownMenuItem>
            <DropdownMenuItem asChild><a href={`${exportBase}&format=annotated`}>Annotated copy of the book (.pdf)</a></DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {!items.length ? (
        <div className="p-6 text-sm text-muted-foreground">Select text on a page to highlight it, or use the area tool on scanned pages. Notes appear here too.</div>
      ) : (
        <ul className="divide-y">
          {items.map((it) =>
            it.kind === "h" ? (
              <li key={it.h.id} className="group p-3" data-testid="highlight-item">
                <button onClick={() => goTo(it.h.pageNumber, it.h.positionData.rects[0]?.y ?? 0)} className="block w-full text-left">
                  <div className="flex gap-2">
                    <span className="mt-1 w-1 shrink-0 self-stretch rounded-full" style={{ background: HIGHLIGHT_STYLES[it.h.highlightColor].swatch }} />
                    <p className="line-clamp-4 font-serif text-[0.95rem] leading-snug">{it.h.highlightedText || <em className="text-muted-foreground">Area highlight</em>}</p>
                  </div>
                </button>
                {it.h.notes.map((n) =>
                  editing === n.id ? (
                    <NoteEditor key={n.id} initial={n.content} onCancel={() => setEditing(null)} onSave={(v) => { onEditNote(n.id, v); setEditing(null); }} />
                  ) : (
                    <div key={n.id} className="mt-2 flex gap-1 rounded-md bg-muted/60 p-2 text-sm">
                      <p className="flex-1 whitespace-pre-wrap">{n.content}</p>
                      <Button variant="ghost" size="icon-xs" onClick={() => setEditing(n.id)} aria-label="Edit note"><Pencil /></Button>
                      <Button variant="ghost" size="icon-xs" onClick={() => onDeleteNote(n.id)} aria-label="Delete note"><Trash2 /></Button>
                    </div>
                  ),
                )}
                {editing === `new-${it.h.id}` && (
                  <NoteEditor initial="" onCancel={() => setEditing(null)} onSave={(v) => { onAddNoteToHighlight(it.h, v); setEditing(null); }} />
                )}
                <div className="mt-1.5 flex items-center gap-1 text-xs text-muted-foreground">
                  <span>p. {it.h.pageNumber}</span>
                  <span className="ml-auto flex opacity-70 group-hover:opacity-100">
                    <Button variant="ghost" size="xs" onClick={() => setEditing(`new-${it.h.id}`)}>Add note</Button>
                    <Button variant="ghost" size="icon-xs" onClick={() => onDeleteHighlight(it.h.id)} aria-label="Delete highlight"><Trash2 /></Button>
                  </span>
                </div>
              </li>
            ) : (
              <li key={it.n.id} className="group p-3">
                {editing === it.n.id ? (
                  <NoteEditor initial={it.n.content} onCancel={() => setEditing(null)} onSave={(v) => { onEditNote(it.n.id, v); setEditing(null); }} />
                ) : (
                  <button onClick={() => goTo(it.n.pageNumber)} className="block w-full text-left">
                    <p className="text-xs font-medium tracking-wide text-primary uppercase">Note · p. {it.n.pageNumber}</p>
                    <p className="mt-1 text-sm whitespace-pre-wrap">{it.n.content}</p>
                  </button>
                )}
                <div className="mt-1 flex justify-end opacity-60 group-hover:opacity-100">
                  <Button variant="ghost" size="icon-xs" onClick={() => setEditing(it.n.id)} aria-label="Edit note"><Pencil /></Button>
                  <Button variant="ghost" size="icon-xs" onClick={() => onDeleteNote(it.n.id)} aria-label="Delete note"><Trash2 /></Button>
                </div>
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  );
}

function SearchPanel({ search, onSearch, onSearchJump }: Props) {
  const [q, setQ] = useState(search.query);
  const [cs, setCs] = useState(search.caseSensitive);
  const [ww, setWw] = useState(search.wholeWord);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  return (
    <div>
      <form
        className="space-y-3 border-b p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim()) onSearch(q.trim(), { caseSensitive: cs, wholeWord: ww });
        }}
      >
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search in this book" className="pl-8" aria-label="Search in this book" data-testid="book-search-input" />
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <label className="flex items-center gap-2"><Switch checked={cs} onCheckedChange={setCs} /> Match case</label>
          <label className="flex items-center gap-2"><Switch checked={ww} onCheckedChange={setWw} /> Whole word</label>
          <Button type="submit" size="sm" className="ml-auto">Search</Button>
        </div>
      </form>
      {search.loading ? (
        <Loader2 className="m-6 animate-spin" />
      ) : search.query ? (
        <>
          <div className="flex items-center justify-between px-3 py-2 text-xs text-muted-foreground" aria-live="polite">
            <span>
              {search.total} match{search.total === 1 ? "" : "es"}
              {search.truncated && " (first 500 shown)"}
            </span>
            {search.hits.length > 0 && (
              <span className="flex items-center gap-1">
                <Button variant="ghost" size="xs" onClick={() => onSearchJump(Math.max(0, search.active - 1))} disabled={search.active <= 0}>Prev</Button>
                <span className="tabular-nums">{search.active + 1}/{search.hits.length}</span>
                <Button variant="ghost" size="xs" onClick={() => onSearchJump(Math.min(search.hits.length - 1, search.active + 1))} disabled={search.active >= search.hits.length - 1}>Next</Button>
              </span>
            )}
          </div>
          {!search.searchable && (
            <p className="mx-3 mb-2 rounded-md bg-amber-500/10 p-2 text-xs text-amber-800 dark:text-amber-200">
              This PDF has little or no extractable text (it may be scanned), so search results are limited. OCR can be enabled later in the processing pipeline.
            </p>
          )}
          <ul className="divide-y">
            {search.hits.map((h, i) => (
              <li key={`${h.page}-${h.index}`}>
                <button onClick={() => onSearchJump(i)} className={cn("block w-full p-3 text-left text-sm hover:bg-accent/50", i === search.active && "bg-accent")} data-testid="search-hit">
                  <span className="mb-1 flex items-center gap-1 text-xs text-muted-foreground">
                    Page {h.page} <ChevronRight className="size-3" />
                  </span>
                  <span className="leading-snug">
                    {h.snippet.slice(0, h.matchStart)}
                    <mark className="rounded bg-yellow-300/70 px-0.5 text-inherit dark:bg-yellow-500/40">{h.snippet.slice(h.matchStart, h.matchStart + h.matchLength)}</mark>
                    {h.snippet.slice(h.matchStart + h.matchLength)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="p-6 text-sm text-muted-foreground">Find words or phrases anywhere in the book. Results show the page and surrounding text.</p>
      )}
    </div>
  );
}
