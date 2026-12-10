"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Highlighter, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { HIGHLIGHT_STYLES } from "@/components/reader/pdfjs";
import { EmptyState } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/client/api";
import type { Highlight, Note } from "@/lib/client/hooks";
import { cn } from "@/lib/utils";

type BookRef = { book: { id: string; title: string; author: string | null } };
type Data = { highlights: (Highlight & BookRef)[]; notes: (Note & BookRef)[] };

export function HighlightsView() {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [color, setColor] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 300);
    return () => clearTimeout(t);
  }, [q]);
  const { data, isLoading } = useQuery({
    queryKey: ["highlights", "all", debounced, color],
    queryFn: () => api<Data>(`/api/highlights?${new URLSearchParams({ ...(debounced && { q: debounced }), ...(color && { color }) })}`),
  });

  const groups = useMemo(() => {
    const m = new Map<string, { book: BookRef["book"]; items: ({ kind: "h"; v: Highlight } | { kind: "n"; v: Note })[] }>();
    for (const h of data?.highlights ?? []) {
      const g = m.get(h.book.id) ?? { book: h.book, items: [] };
      g.items.push({ kind: "h", v: h });
      m.set(h.book.id, g);
    }
    for (const n of data?.notes ?? []) {
      const g = m.get(n.book.id) ?? { book: n.book, items: [] };
      g.items.push({ kind: "n", v: n });
      m.set(n.book.id, g);
    }
    for (const g of m.values()) g.items.sort((a, b) => a.v.pageNumber - b.v.pageNumber);
    return [...m.values()];
  }, [data]);

  const refresh = () => void qc.invalidateQueries({ queryKey: ["highlights"] });
  const del = async (url: string) => {
    try {
      await api(url, { method: "DELETE" });
      refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const saveNote = async (id: string, content: string) => {
    try {
      await api(`/api/notes/${id}`, { method: "PATCH", json: { content } });
      setEditing(null);
      refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div>
      <div className="mb-8 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search highlights and notes" className="h-10 pl-9" aria-label="Search highlights and notes" />
        </div>
        <div className="flex items-center gap-1.5">
          {Object.entries(HIGHLIGHT_STYLES).map(([k, s]) => (
            <button key={k} onClick={() => setColor(color === k ? null : k)} className={cn("size-6 rounded-full ring-offset-2 ring-offset-background", color === k && "ring-2 ring-ring")} style={{ background: s.swatch }} aria-label={`Filter ${s.label}`} aria-pressed={color === k} />
          ))}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="h-10">
              <Download /> Export all
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem asChild><a href="/api/export?format=md">Markdown (.md)</a></DropdownMenuItem>
            <DropdownMenuItem asChild><a href="/api/export?format=txt">Plain text (.txt)</a></DropdownMenuItem>
            <DropdownMenuItem asChild><a href="/api/export?format=pdf">PDF (.pdf)</a></DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {isLoading ? (
        <Skeleton className="h-60 w-full rounded-2xl" />
      ) : !groups.length ? (
        <EmptyState icon={Highlighter} title={debounced || color ? "Nothing matches" : "No highlights yet"} body="Select text while reading to highlight it in one of six colours and attach notes." />
      ) : (
        <div className="space-y-12">
          {groups.map((g) => (
            <section key={g.book.id}>
              <div className="mb-4 flex items-baseline justify-between gap-4">
                <div>
                  <h2 className="font-serif text-2xl font-medium">{g.book.title}</h2>
                  <p className="text-sm text-muted-foreground">{g.book.author ?? "Unknown author"} · {g.items.length} item{g.items.length === 1 ? "" : "s"}</p>
                </div>
                <a className="text-sm text-primary underline-offset-4 hover:underline" href={`/api/export?bookId=${g.book.id}&format=md`}>
                  Export
                </a>
              </div>
              <div className="columns-1 gap-4 md:columns-2">
                {g.items.map((it) => (
                  <article key={it.v.id} className="group mb-4 break-inside-avoid rounded-xl border bg-card p-4">
                    {it.kind === "h" ? (
                      <>
                        <Link href={`/reader/${g.book.id}?page=${it.v.pageNumber}`} className="flex gap-3">
                          <span className="w-1 shrink-0 rounded-full" style={{ background: HIGHLIGHT_STYLES[it.v.highlightColor].swatch }} />
                          <blockquote className="font-serif text-[1.02rem] leading-relaxed">{it.v.highlightedText || <em className="text-muted-foreground">Area highlight</em>}</blockquote>
                        </Link>
                        {it.v.notes.map((n) =>
                          editing === n.id ? (
                            <NoteEdit key={n.id} initial={n.content} onSave={(c) => saveNote(n.id, c)} onCancel={() => setEditing(null)} />
                          ) : (
                            <p key={n.id} className="mt-3 rounded-lg bg-muted/60 p-2.5 text-sm whitespace-pre-wrap" onDoubleClick={() => setEditing(n.id)}>
                              {n.content}
                            </p>
                          ),
                        )}
                      </>
                    ) : editing === it.v.id ? (
                      <NoteEdit initial={it.v.content} onSave={(c) => saveNote(it.v.id, c)} onCancel={() => setEditing(null)} />
                    ) : (
                      <Link href={`/reader/${g.book.id}?page=${it.v.pageNumber}`}>
                        <p className="text-xs font-medium tracking-wide text-primary uppercase">Note</p>
                        <p className="mt-1 text-sm whitespace-pre-wrap">{it.v.content}</p>
                      </Link>
                    )}
                    <div className="mt-3 flex items-center gap-1 text-xs text-muted-foreground">
                      <span>p. {it.v.pageNumber} · {new Date(it.v.createdAt).toLocaleDateString()}</span>
                      <span className="ml-auto flex opacity-60 group-hover:opacity-100">
                        {it.kind === "n" && <Button variant="ghost" size="xs" onClick={() => setEditing(it.v.id)}>Edit</Button>}
                        {it.kind === "h" && it.v.notes[0] && <Button variant="ghost" size="xs" onClick={() => setEditing(it.v.notes[0].id)}>Edit note</Button>}
                        <Button variant="ghost" size="icon-xs" aria-label="Delete" onClick={() => del(it.kind === "h" ? `/api/highlights/${it.v.id}` : `/api/notes/${it.v.id}`)}>
                          <Trash2 />
                        </Button>
                      </span>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function NoteEdit({ initial, onSave, onCancel }: { initial: string; onSave: (v: string) => void; onCancel: () => void }) {
  const [v, setV] = useState(initial);
  return (
    <div className="mt-3 space-y-2">
      <Textarea value={v} onChange={(e) => setV(e.target.value)} rows={3} autoFocus aria-label="Edit note" />
      <div className="flex justify-end gap-1">
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button size="sm" onClick={() => v.trim() && onSave(v.trim())}>Save</Button>
      </div>
    </div>
  );
}
