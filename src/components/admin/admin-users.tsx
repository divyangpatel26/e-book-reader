"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Check, LogOut, MoreHorizontal, Search, ShieldCheck, ShieldOff, Trash2, UserCheck, UserRoundCog, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useUser } from "@/components/shell/user-context";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { authClient } from "@/lib/auth-client";
import { api } from "@/lib/client/api";
import { formatBytes, relativeTime } from "@/lib/client/hooks";
import { clearLocalData } from "@/lib/client/local-db";
import { RegistrationControl } from "./registration-control";

interface AdminUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  role: string;
  banned: boolean;
  banReason: string | null;
  banExpires: string | null;
  approved: boolean;
  createdAt: string;
  providers: string[];
  books: number;
  highlights: number;
  readingSessions: number;
  storageBytes: number;
  lastActiveAt: string | null;
  activeSessions: number;
}

type List = { items: AdminUser[]; total: number; page: number; pageSize: number };

/** Better Auth client calls return { error }; surface it as a toast. */
async function run(label: string, fn: () => Promise<{ error?: { message?: string } | null }>, onDone: () => void) {
  const { error } = await fn();
  if (error) toast.error(error.message ?? `${label} failed`);
  else {
    toast.success(label);
    onDone();
  }
}

export function AdminUsers() {
  const me = useUser();
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [role, setRole] = useState("all");
  const urlParams = useSearchParams();
  const [status, setStatus] = useState(urlParams.get("status") ?? "all");
  const [sort, setSort] = useState("created");
  const [page, setPage] = useState(1);
  const [banTarget, setBanTarget] = useState<AdminUser | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminUser | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(q);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const params = new URLSearchParams({ role, status, sort, page: String(page), ...(debounced && { q: debounced }) });
  const { data, isLoading } = useQuery({
    queryKey: ["admin", "users", params.toString()],
    queryFn: () => api<List>(`/api/admin/users?${params}`),
    placeholderData: (p) => p,
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["admin"] });
  };
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const approve = async (u: AdminUser) => {
    try {
      await api(`/api/admin/users/${u.id}/approve`, { method: "POST" });
      toast.success(`${u.email} approved`);
      refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <div>
      <RegistrationControl onShowPending={() => { setStatus("pending"); setPage(1); }} />
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or email" className="h-10 pl-9" aria-label="Search users" />
        </div>
        <Select value={role} onValueChange={(v) => { setRole(v); setPage(1); }}>
          <SelectTrigger className="h-10 w-[130px]" aria-label="Filter by role"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All roles</SelectItem>
            <SelectItem value="admin">Admins</SelectItem>
            <SelectItem value="user">Readers</SelectItem>
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
          <SelectTrigger className="h-10 w-[130px]" aria-label="Filter by status"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Any status</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="pending">Awaiting approval</SelectItem>
            <SelectItem value="banned">Banned</SelectItem>
          </SelectContent>
        </Select>
        <Select value={sort} onValueChange={setSort}>
          <SelectTrigger className="h-10 w-[160px]" aria-label="Sort users"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="created">Newest first</SelectItem>
            <SelectItem value="lastActive">Recently active</SelectItem>
            <SelectItem value="books">Most books</SelectItem>
            <SelectItem value="name">Name A–Z</SelectItem>
            <SelectItem value="email">Email A–Z</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="overflow-x-auto rounded-2xl border bg-card">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="border-b text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">User</th>
              <th className="px-3 py-3 font-medium">Role</th>
              <th className="px-3 py-3 font-medium">Status</th>
              <th className="px-3 py-3 text-right font-medium">Books</th>
              <th className="px-3 py-3 text-right font-medium">Storage</th>
              <th className="px-3 py-3 font-medium">Last active</th>
              <th className="px-3 py-3 font-medium">Joined</th>
              <th className="w-12 px-3 py-3"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {isLoading &&
              Array.from({ length: 6 }).map((_, i) => (
                <tr key={i}>
                  <td colSpan={8} className="px-4 py-3"><Skeleton className="h-8 w-full" /></td>
                </tr>
              ))}
            {data?.items.map((u) => {
              const isMe = u.id === me.id;
              return (
                <tr key={u.id} data-testid="admin-user-row" data-email={u.email}>
                  <td className="px-4 py-3">
                    <p className="font-medium">
                      {u.name} {isMe && <span className="text-xs text-muted-foreground">(you)</span>}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {u.email} · {u.providers.map((p) => (p === "credential" ? "password" : p)).join(", ")}
                    </p>
                  </td>
                  <td className="px-3 py-3">
                    {u.role === "admin" ? <Badge className="bg-primary/12 text-primary">admin</Badge> : <span className="text-muted-foreground">reader</span>}
                  </td>
                  <td className="px-3 py-3">
                    {!u.approved ? (
                      <span className="flex flex-wrap items-center gap-1.5">
                        <Badge className="bg-amber-500/15 text-amber-800 dark:text-amber-300">pending</Badge>
                        <Button size="xs" onClick={() => approve(u)} aria-label={`Approve ${u.email}`}>
                          <Check /> Approve
                        </Button>
                        <Button size="xs" variant="ghost" onClick={() => setDeleteTarget(u)} aria-label={`Reject ${u.email}`}>
                          <X /> Reject
                        </Button>
                      </span>
                    ) : u.banned ? (
                      <span title={u.banReason ?? undefined}>
                        <Badge variant="destructive">banned</Badge>
                        {u.banExpires && <span className="block text-xs text-muted-foreground">until {new Date(u.banExpires).toLocaleDateString()}</span>}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">{u.activeSessions ? `${u.activeSessions} session${u.activeSessions === 1 ? "" : "s"}` : "active"}</span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">{u.books}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{formatBytes(u.storageBytes)}</td>
                  <td className="px-3 py-3 text-muted-foreground">{u.lastActiveAt ? relativeTime(u.lastActiveAt) : "Never read"}</td>
                  <td className="px-3 py-3 text-muted-foreground">{new Date(u.createdAt).toLocaleDateString()}</td>
                  <td className="px-3 py-3">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${u.email}`}>
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-56">
                        {!u.approved && (
                          <DropdownMenuItem onSelect={() => approve(u)}>
                            <Check /> Approve account
                          </DropdownMenuItem>
                        )}
                        {u.role === "admin" ? (
                          <DropdownMenuItem
                            disabled={isMe}
                            onSelect={() => run("Admin role removed", () => authClient.admin.setRole({ userId: u.id, role: "user" }), refresh)}
                          >
                            <ShieldOff /> Remove admin role
                          </DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem onSelect={() => run("Made admin", () => authClient.admin.setRole({ userId: u.id, role: "admin" }), refresh)}>
                            <ShieldCheck /> Make admin
                          </DropdownMenuItem>
                        )}
                        {u.banned ? (
                          <DropdownMenuItem onSelect={() => run("User unbanned", () => authClient.admin.unbanUser({ userId: u.id }), refresh)}>
                            <UserCheck /> Unban
                          </DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem disabled={isMe} onSelect={() => setBanTarget(u)}>
                            <Ban /> Ban…
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem
                          disabled={isMe || !u.activeSessions}
                          onSelect={() => run("Signed out everywhere", () => authClient.admin.revokeUserSessions({ userId: u.id }), refresh)}
                        >
                          <LogOut /> Sign out of all devices
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={isMe || u.banned}
                          onSelect={async () => {
                            const { error } = await authClient.admin.impersonateUser({ userId: u.id });
                            if (error) return toast.error(error.message ?? "Couldn't impersonate");
                            await clearLocalData();
                            window.location.href = "/dashboard";
                          }}
                        >
                          <UserRoundCog /> View as this user
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" disabled={isMe} onSelect={() => setDeleteTarget(u)}>
                          <Trash2 /> Delete account…
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </td>
                </tr>
              );
            })}
            {data && !data.items.length && (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-muted-foreground">No users match.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {data && (
        <div className="mt-4 flex items-center justify-between text-sm text-muted-foreground">
          <span>{data.total} user{data.total === 1 ? "" : "s"}</span>
          <span className="flex items-center gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
            Page {page} of {pages}
            <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
          </span>
        </div>
      )}

      <BanDialog user={banTarget} onClose={() => setBanTarget(null)} onDone={refresh} />

      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{deleteTarget && !deleteTarget.approved ? "Reject" : "Delete"} {deleteTarget?.email}?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes the account and everything in it: {deleteTarget?.books} book{deleteTarget?.books === 1 ? "" : "s"} ({formatBytes(deleteTarget?.storageBytes ?? 0)} of
              files), highlights, notes, bookmarks and reading history. It can&rsquo;t be undone. Banning is reversible if you&rsquo;re unsure.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => deleteTarget && run(deleteTarget.approved ? "Account deleted" : "Sign-up rejected", () => authClient.admin.removeUser({ userId: deleteTarget.id }), refresh)}
            >
              {deleteTarget && !deleteTarget.approved ? "Reject and delete" : "Delete permanently"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function BanDialog({ user, onClose, onDone }: { user: AdminUser | null; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [days, setDays] = useState("0");
  return (
    <Dialog open={Boolean(user)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Ban {user?.email}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">They&rsquo;ll be signed out everywhere and won&rsquo;t be able to sign in. Their books and data are kept, and you can unban them later.</p>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="ban-reason">Reason (shown to admins only)</Label>
            <Input id="ban-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
          </div>
          <div className="space-y-2">
            <Label>Duration</Label>
            <Select value={days} onValueChange={setDays}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="1">1 day</SelectItem>
                <SelectItem value="7">7 days</SelectItem>
                <SelectItem value="30">30 days</SelectItem>
                <SelectItem value="0">Until unbanned</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            variant="destructive"
            onClick={() =>
              user &&
              run(
                "User banned",
                () =>
                  authClient.admin.banUser({
                    userId: user.id,
                    banReason: reason.trim() || undefined,
                    banExpiresIn: days === "0" ? undefined : Number(days) * 86400,
                  }),
                () => {
                  onDone();
                  onClose();
                  setReason("");
                },
              )
            }
          >
            Ban user
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
