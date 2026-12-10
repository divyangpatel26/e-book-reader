"use client";
import { useQueryClient } from "@tanstack/react-query";
import {
  Archive, ArchiveRestore, BookOpen, CheckCircle2, CloudDownload, FolderPlus, Heart, Info, Pencil, RotateCw, Trash2, Undo2,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  ContextMenuItem, ContextMenuSeparator, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger,
} from "@/components/ui/context-menu";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, errorMessage } from "@/lib/client/api";
import { keys, useCollections, useDeleteBook, useUpdateBook, type BookCard } from "@/lib/client/hooks";
import { downloadForOffline } from "@/lib/client/offline";
import { COLLECTION_COLOR_CLASSES, type CollectionColor } from "@/lib/collections";
import { cn } from "@/lib/utils";

type MenuKind = "dropdown" | "context";

/** Shared actions for a book, rendered either as a dropdown or a right-click context menu. */
export function BookMenuItems({ book, kind, userId, onRename, onDelete }: { book: BookCard; kind: MenuKind; userId: string; onRename: () => void; onDelete: () => void }) {
  const update = useUpdateBook();
  const qc = useQueryClient();
  const { data: collections } = useCollections();
  const Item = kind === "dropdown" ? DropdownMenuItem : ContextMenuItem;
  const Sep = kind === "dropdown" ? DropdownMenuSeparator : ContextMenuSeparator;
  const Sub = kind === "dropdown" ? DropdownMenuSub : ContextMenuSub;
  const SubTrigger = kind === "dropdown" ? DropdownMenuSubTrigger : ContextMenuSubTrigger;
  const SubContent = kind === "dropdown" ? DropdownMenuSubContent : ContextMenuSubContent;
  const ready = book.processingStatus === "READY";

  const toggleCollection = async (collectionId: string, inIt: boolean) => {
    try {
      await api(`/api/collections/${collectionId}/books`, { method: "POST", json: { action: inIt ? "remove" : "add", bookIds: [book.id] } });
      void qc.invalidateQueries({ queryKey: ["books"] });
      void qc.invalidateQueries({ queryKey: keys.collections });
      toast.success(inIt ? "Removed from collection" : "Added to collection");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <>
      {ready && (
        <Item asChild>
          <Link href={`/reader/${book.id}`}>
            <BookOpen /> {book.progress ? "Resume reading" : "Start reading"}
          </Link>
        </Item>
      )}
      <Item asChild>
        <Link href={`/books/${book.id}`}>
          <Info /> Details
        </Link>
      </Item>
      <Sep />
      <Item onSelect={() => update.mutate({ id: book.id, isFavorite: !book.isFavorite })}>
        <Heart className={cn(book.isFavorite && "fill-current text-primary")} /> {book.isFavorite ? "Remove from favorites" : "Add to favorites"}
      </Item>
      <Item onSelect={onRename}>
        <Pencil /> Rename / edit
      </Item>
      <Sub>
        <SubTrigger>
          <FolderPlus className="mr-2 size-4" /> Collections
        </SubTrigger>
        <SubContent className="w-52">
          {collections?.length ? (
            collections.map((c) => {
              const inIt = book.collectionIds.includes(c.id);
              return (
                <Item key={c.id} onSelect={(e) => { e.preventDefault(); void toggleCollection(c.id, inIt); }}>
                  <span className={cn("size-2.5 rounded-full", COLLECTION_COLOR_CLASSES[c.color as CollectionColor]?.dot)} />
                  <span className="flex-1 truncate">{c.name}</span>
                  {inIt && <CheckCircle2 className="text-primary" />}
                </Item>
              );
            })
          ) : (
            <Item asChild>
              <Link href="/collections">Create a collection…</Link>
            </Item>
          )}
        </SubContent>
      </Sub>
      {book.readingStatus !== "COMPLETED" ? (
        <Item onSelect={() => update.mutate({ id: book.id, readingStatus: "COMPLETED" })}>
          <CheckCircle2 /> Mark as finished
        </Item>
      ) : (
        <Item onSelect={() => update.mutate({ id: book.id, readingStatus: "READING" })}>
          <Undo2 /> Mark as reading
        </Item>
      )}
      {ready && (
        <Item onSelect={() => void downloadForOffline(userId, book)}>
          <CloudDownload /> Download for offline
        </Item>
      )}
      {book.processingStatus === "FAILED" && (
        <Item
          onSelect={async () => {
            await api(`/api/books/${book.id}/reprocess`, { method: "POST" }).catch((e) => toast.error(errorMessage(e)));
            void qc.invalidateQueries({ queryKey: ["books"] });
          }}
        >
          <RotateCw /> Retry processing
        </Item>
      )}
      <Item onSelect={() => update.mutate({ id: book.id, isArchived: !book.isArchived })}>
        {book.isArchived ? <ArchiveRestore /> : <Archive />} {book.isArchived ? "Unarchive" : "Archive"}
      </Item>
      <Sep />
      <Item variant="destructive" onSelect={onDelete}>
        <Trash2 /> Delete
      </Item>
    </>
  );
}

export function RenameBookDialog({ book, open, onOpenChange }: { book: BookCard; open: boolean; onOpenChange: (o: boolean) => void }) {
  const update = useUpdateBook();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit book details</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            update.mutate(
              {
                id: book.id,
                title: String(fd.get("title")).trim() || book.title,
                author: String(fd.get("author")).trim() || null,
                category: String(fd.get("category")).trim() || null,
                tags: String(fd.get("tags")).split(",").map((t) => t.trim().toLowerCase()).filter(Boolean),
              },
              { onSuccess: () => onOpenChange(false) },
            );
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="b-title">Title</Label>
            <Input id="b-title" name="title" defaultValue={book.title} required maxLength={300} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="b-author">Author</Label>
            <Input id="b-author" name="author" defaultValue={book.author ?? ""} maxLength={200} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="b-cat">Category</Label>
              <Input id="b-cat" name="category" defaultValue={book.category ?? ""} maxLength={80} placeholder="e.g. Technical" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="b-tags">Tags</Label>
              <Input id="b-tags" name="tags" defaultValue={book.tags.join(", ")} placeholder="python, aws" />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={update.isPending}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteBookDialog({ book, open, onOpenChange, onDeleted }: { book: BookCard; open: boolean; onOpenChange: (o: boolean) => void; onDeleted?: () => void }) {
  const del = useDeleteBook();
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{book.title}”?</AlertDialogTitle>
          <AlertDialogDescription>
            The PDF, reading progress, bookmarks, highlights and notes for this book will be permanently deleted. This can&rsquo;t be undone. Consider archiving
            instead.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-white hover:bg-destructive/90"
            onClick={() => del.mutate(book.id, { onSuccess: () => onDeleted?.() })}
          >
            Delete permanently
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
