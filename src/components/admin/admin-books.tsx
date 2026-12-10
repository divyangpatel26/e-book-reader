"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCw, Search, Trash2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/client/api";
import { formatBytes, relativeTime } from "@/lib/client/hooks";

interface AdminBook {
  id: string;
  title: string;
  author: string | null;
  fileName: string;
  fileSize: number;
  totalPages: number;
  processingStatus: "PENDING" | "PROCESSING" | "READY" | "FAILED";
  processingStep: string | null;
  processingError: string | null;
  hasTextLayer: boolean;
  createdAt: string;
  user: { id: string; email: string; name: string };
}

const STATUS_VARIANT: Record<AdminBook["processingStatus"], string> = {
  READY: "bg-green-600/12 text-green-800 dark:text-green-300",
  PENDING: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  PROCESSING: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  FAILED: "bg-destructive/12 text-destructive",
};

export function AdminBooks() {
  const params = useSearchParams();
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [status, setStatus] = useState(params.get("status") ?? "all");
  const [page, setPage] = useState(1);
  const [deleteTarget, setDeleteTarget] = useState<AdminBook | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(q);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const qs = new URLSearchParams({ status, page: String(page), ...(debounced && { q: debounced }) });
  const { data, isLoading } = useQuery({
    queryKey: ["admin", "books", qs.toString()],
    queryFn: () => api<{ items: AdminBook[]; total: number; pageSize: number }>(`/api/admin/books?${qs}`),
    placeholderData: (p) => p,
    refetchInterval: (query) => (query.state.data?.items.some((b) => b.processingStatus === "PENDING" || b.processingStatus === "PROCESSING") ? 3000 : false),
  });
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const refresh = () => void qc.invalidateQueries({ queryKey: ["admin"] });

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, author, file name or owner email" className="h-10 pl-9" aria-label="Search books" />
        </div>
        <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
          <SelectTrigger className="h-10 w-[160px]" aria-label="Filter by processing status"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="READY">Ready</SelectItem>
            <SelectItem value="PROCESSING">Processing</SelectItem>
            <SelectItem value="PENDING">Pending</SelectItem>
            <SelectItem value="FAILED">Failed</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="overflow-x-auto rounded-2xl border bg-card">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="border-b text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">Book</th>
              <th className="px-3 py-3 font-medium">Owner</th>
              <th className="px-3 py-3 font-medium">Status</th>
              <th className="px-3 py-3 text-right font-medium">Pages</th>
              <th className="px-3 py-3 text-right font-medium">Size</th>
              <th className="px-3 py-3 font-medium">Uploaded</th>
              <th className="w-24 px-3 py-3"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {isLoading &&
              Array.from({ length: 6 }).map((_, i) => (
                <tr key={i}>
                  <td colSpan={7} className="px-4 py-3"><Skeleton className="h-8 w-full" /></td>
                </tr>
              ))}
            {data?.items.map((b) => (
              <tr key={b.id} data-testid="admin-book-row">
                <td className="max-w-[320px] px-4 py-3">
                  <p className="truncate font-medium" title={b.title}>{b.title}</p>
                  <p className="truncate text-xs text-muted-foreground">{b.author ?? b.fileName}</p>
                  {b.processingStatus === "FAILED" && b.processingError && <p className="mt-0.5 truncate text-xs text-destructive" title={b.processingError}>{b.processingError}</p>}
                </td>
                <td className="px-3 py-3 text-muted-foreground">{b.user.email}</td>
                <td className="px-3 py-3">
                  <Badge className={STATUS_VARIANT[b.processingStatus]}>{b.processingStatus.toLowerCase()}</Badge>
                  {(b.processingStatus === "PROCESSING" || b.processingStatus === "PENDING") && b.processingStep && (
                    <span className="block text-xs text-muted-foreground">{b.processingStep}</span>
                  )}
                </td>
                <td className="px-3 py-3 text-right tabular-nums">{b.totalPages || "—"}</td>
                <td className="px-3 py-3 text-right tabular-nums">{formatBytes(b.fileSize)}</td>
                <td className="px-3 py-3 text-muted-foreground">{relativeTime(b.createdAt)}</td>
                <td className="px-3 py-3">
                  <span className="flex justify-end gap-1">
                    {b.processingStatus !== "READY" && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Retry processing ${b.title}`}
                        onClick={async () => {
                          try {
                            await api(`/api/admin/books/${b.id}/reprocess`, { method: "POST" });
                            toast.success("Processing restarted");
                            refresh();
                          } catch (e) {
                            toast.error(errorMessage(e));
                          }
                        }}
                      >
                        <RotateCw />
                      </Button>
                    )}
                    <Button variant="ghost" size="icon-sm" aria-label={`Delete ${b.title}`} onClick={() => setDeleteTarget(b)}>
                      <Trash2 />
                    </Button>
                  </span>
                </td>
              </tr>
            ))}
            {data && !data.items.length && (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">No books match.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {data && (
        <div className="mt-4 flex items-center justify-between text-sm text-muted-foreground">
          <span>{data.total} book{data.total === 1 ? "" : "s"}</span>
          <span className="flex items-center gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
            Page {page} of {pages}
            <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
          </span>
        </div>
      )}

      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleteTarget?.title}”?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the book from {deleteTarget?.user.email}&rsquo;s library permanently, including the PDF, their reading progress, highlights and notes. It can&rsquo;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={async () => {
                if (!deleteTarget) return;
                try {
                  await api(`/api/admin/books/${deleteTarget.id}`, { method: "DELETE" });
                  toast.success("Book deleted");
                  refresh();
                } catch (e) {
                  toast.error(errorMessage(e));
                }
              }}
            >
              Delete permanently
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
