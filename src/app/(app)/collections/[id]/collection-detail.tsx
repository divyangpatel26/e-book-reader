"use client";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Pencil } from "lucide-react";
import Link from "next/link";
import { Suspense, useMemo, useState } from "react";
import { CollectionDialog, CollectionIconBadge } from "@/components/collections/collections-view";
import { LibraryView } from "@/components/library/library-view";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/client/api";
import { keys, type Collection } from "@/lib/client/hooks";

export function CollectionDetail({ id }: { id: string }) {
  const { data } = useQuery({ queryKey: keys.collection(id), queryFn: () => api<Collection>(`/api/collections/${id}`) });
  const [editing, setEditing] = useState(false);
  const base = useMemo(() => ({ collectionId: id }), [id]);
  return (
    <div>
      <Button asChild variant="ghost" size="sm" className="mb-6 -ml-2 text-muted-foreground">
        <Link href="/collections">
          <ArrowLeft /> Collections
        </Link>
      </Button>
      {data ? (
        <div className="mb-8 flex flex-wrap items-center gap-4">
          <CollectionIconBadge color={data.color} icon={data.icon} className="size-14" />
          <div className="flex-1">
            <h1 className="font-serif text-4xl font-medium tracking-tight">{data.name}</h1>
            <p className="text-muted-foreground">
              {data.bookCount} book{data.bookCount === 1 ? "" : "s"}
              {data.description ? ` · ${data.description}` : ""}
            </p>
          </div>
          <Button variant="outline" onClick={() => setEditing(true)}>
            <Pencil /> Edit
          </Button>
        </div>
      ) : (
        <Skeleton className="mb-8 h-14 w-80" />
      )}
      <Suspense>
        <LibraryView base={base} emptyTitle="This collection is empty" emptyBody="Add books from your library: right-click a book → Collections, or use Select for bulk actions." />
      </Suspense>
      {editing && data && <CollectionDialog open onOpenChange={(o) => !o && setEditing(false)} initial={data} />}
    </div>
  );
}
