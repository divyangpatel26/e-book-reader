"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Book, Bookmark, Brain, Briefcase, Clock, Cloud, Code, Database, Feather, Folder, FolderPlus, GraduationCap, Heart, Lightbulb, MoreHorizontal, Pencil, Star, Trash2,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/client/api";
import { keys, useCollections, type Collection } from "@/lib/client/hooks";
import { COLLECTION_COLOR_CLASSES, COLLECTION_COLORS, COLLECTION_ICONS, type CollectionColor, type CollectionIcon } from "@/lib/collections";
import { cn } from "@/lib/utils";

export const ICONS: Record<CollectionIcon, React.ComponentType<{ className?: string }>> = {
  folder: Folder, book: Book, bookmark: Bookmark, code: Code, cloud: Cloud, database: Database, graduation: GraduationCap,
  heart: Heart, lightbulb: Lightbulb, star: Star, clock: Clock, briefcase: Briefcase, feather: Feather, brain: Brain,
};

const SUGGESTIONS = ["Fiction", "Non-fiction", "Technical Books", "Data Engineering", "Python", "AWS Cloud", "Study Materials", "Personal Development", "Read Later"];

export function CollectionIconBadge({ color, icon, className }: { color: string; icon: string; className?: string }) {
  const Icon = ICONS[icon as CollectionIcon] ?? Folder;
  const c = COLLECTION_COLOR_CLASSES[color as CollectionColor] ?? COLLECTION_COLOR_CLASSES.slate;
  return (
    <span className={cn("inline-flex size-10 items-center justify-center rounded-xl", c.soft, c.text, className)}>
      <Icon className="size-5" />
    </span>
  );
}

export function CollectionDialog({ open, onOpenChange, initial }: { open: boolean; onOpenChange: (o: boolean) => void; initial?: Collection }) {
  const qc = useQueryClient();
  const [color, setColor] = useState<string>(initial?.color ?? "slate");
  const [icon, setIcon] = useState<string>(initial?.icon ?? "folder");
  const [name, setName] = useState(initial?.name ?? "");
  const save = useMutation({
    mutationFn: (body: { name: string; description: string | null; color: string; icon: string }) =>
      initial ? api(`/api/collections/${initial.id}`, { method: "PATCH", json: body }) : api("/api/collections", { method: "POST", json: body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.collections });
      if (initial) void qc.invalidateQueries({ queryKey: keys.collection(initial.id) });
      toast.success(initial ? "Collection updated" : "Collection created");
      onOpenChange(false);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{initial ? "Edit collection" : "New collection"}</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            save.mutate({ name: name.trim(), description: String(fd.get("description")).trim() || null, color, icon });
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="c-name">Name</Label>
            <Input id="c-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} autoFocus />
            {!initial && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {SUGGESTIONS.map((s) => (
                  <button type="button" key={s} onClick={() => setName(s)} className="rounded-full border px-2.5 py-0.5 text-xs text-muted-foreground hover:bg-accent">
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="c-desc">Description</Label>
            <Textarea id="c-desc" name="description" defaultValue={initial?.description ?? ""} maxLength={500} rows={2} />
          </div>
          <div className="space-y-2">
            <Label>Colour</Label>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Colour">
              {COLLECTION_COLORS.map((c) => (
                <button type="button" key={c} role="radio" aria-checked={color === c} aria-label={c} onClick={() => setColor(c)} className={cn("size-7 rounded-full ring-offset-2 ring-offset-background", COLLECTION_COLOR_CLASSES[c].dot, color === c && "ring-2 ring-ring")} />
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <Label>Icon</Label>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Icon">
              {COLLECTION_ICONS.map((i) => {
                const I = ICONS[i];
                return (
                  <button type="button" key={i} role="radio" aria-checked={icon === i} aria-label={i} onClick={() => setIcon(i)} className={cn("flex size-9 items-center justify-center rounded-lg border", icon === i && "border-primary bg-primary/10 text-primary")}>
                    <I className="size-4" />
                  </button>
                );
              })}
            </div>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={!name.trim() || save.isPending}>
              {initial ? "Save" : "Create collection"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function useDeleteCollection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/api/collections/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Collection deleted (its books were kept)");
      void qc.invalidateQueries({ queryKey: keys.collections });
      void qc.invalidateQueries({ queryKey: ["books"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function CollectionsView() {
  const { data, isLoading } = useCollections();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Collection | null>(null);
  const del = useDeleteCollection();

  return (
    <div>
      <div className="mb-6 flex justify-end">
        <Button onClick={() => setCreating(true)}>
          <FolderPlus /> New collection
        </Button>
      </div>
      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-40 rounded-2xl" />)}
        </div>
      ) : !data?.length ? (
        <EmptyState icon={Folder} title="No collections yet" body="Group books into shelves like “Python”, “AWS Cloud” or “Read Later”. A book can live in several collections." action={<Button onClick={() => setCreating(true)}>Create a collection</Button>} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.map((c) => (
            <div key={c.id} className="group relative rounded-2xl border bg-card p-5 transition-shadow hover:shadow-md">
              <Link href={`/collections/${c.id}`} className="absolute inset-0 rounded-2xl" aria-label={`Open ${c.name}`} />
              <div className="flex items-start gap-3">
                <CollectionIconBadge color={c.color} icon={c.icon} />
                <div className="min-w-0 flex-1">
                  <h2 className="truncate font-serif text-xl font-medium">{c.name}</h2>
                  <p className="text-sm text-muted-foreground">{c.bookCount} book{c.bookCount === 1 ? "" : "s"}</p>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" className="relative z-10" aria-label={`Actions for ${c.name}`}>
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setEditing(c)}><Pencil /> Edit</DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" onSelect={() => confirm(`Delete “${c.name}”? Books in it are not deleted.`) && del.mutate(c.id)}>
                      <Trash2 /> Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              {c.description && <p className="mt-3 line-clamp-2 text-sm text-muted-foreground">{c.description}</p>}
              <div className="mt-4 flex h-16 gap-1.5">
                {c.covers.slice(0, 4).map((src) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={src} src={src} alt="" className="h-full w-11 rounded-sm object-cover shadow-sm" loading="lazy" />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      {creating && <CollectionDialog open={creating} onOpenChange={setCreating} />}
      {editing && <CollectionDialog open onOpenChange={(o) => !o && setEditing(null)} initial={editing} />}
    </div>
  );
}
