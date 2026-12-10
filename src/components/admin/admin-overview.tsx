"use client";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, BookOpen, CheckCircle2, Clock, Database, HardDrive, Radio, ShieldCheck, UserPlus, Users, XCircle } from "lucide-react";
import Link from "next/link";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/client/api";
import { formatBytes, formatDuration, relativeTime } from "@/lib/client/hooks";
import { cn } from "@/lib/utils";

interface Overview {
  totals: {
    users: number;
    admins: number;
    banned: number;
    newUsers7: number;
    pendingApprovals: number;
    books: number;
    storageBytes: number;
    pages: number;
    extractedPages: number;
    activeReaders7: number;
    readingSeconds30: number;
    byStatus: Record<string, number>;
  };
  signups: { date: string; value: number }[];
  readingMinutes: { date: string; value: number }[];
  dailyReaders: { date: string; value: number }[];
  recentUsers: { id: string; name: string; email: string; createdAt: string; role: string | null }[];
  failedBooks: { id: string; title: string; processingError: string | null; updatedAt: string; user: { email: string } }[];
  health: {
    database: { ok: boolean; latencyMs: number };
    storage: { ok: boolean; driver: string; latencyMs: number };
    realtime: { configured: boolean };
    email: { configured: boolean };
    googleSignIn: boolean;
    region: string;
  };
}

const axis = { stroke: "var(--muted-foreground)", fontSize: 11, tickLine: false, axisLine: false } as const;
const short = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });

function MiniChart({ title, data, color, unit }: { title: string; data: { date: string; value: number }[]; color: string; unit: string }) {
  return (
    <section className="rounded-2xl border bg-card p-5">
      <h2 className="mb-4 text-sm font-medium text-muted-foreground">{title}</h2>
      <div className="h-44">
        <ResponsiveContainer>
          <BarChart data={data}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="date" tickFormatter={short} {...axis} interval={6} />
            <YAxis {...axis} width={32} allowDecimals={false} />
            <Tooltip
              cursor={{ fill: "var(--accent)" }}
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <div className="rounded-lg border bg-popover px-3 py-2 text-xs shadow-md">
                    <p className="font-medium">{short(String(label))}</p>
                    <p className="text-muted-foreground">
                      {payload[0].value} {unit}
                    </p>
                  </div>
                ) : null
              }
            />
            <Bar dataKey="value" fill={color} radius={[3, 3, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}

function Health({ label, ok, detail, icon: Icon }: { label: string; ok: boolean; detail: string; icon: React.ComponentType<{ className?: string }> }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3">
      <Icon className="size-4 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{label}</p>
        <p className="truncate text-xs text-muted-foreground">{detail}</p>
      </div>
      {ok ? <CheckCircle2 className="size-5 text-green-600" aria-label="OK" /> : <XCircle className="size-5 text-destructive" aria-label="Problem" />}
    </div>
  );
}

export function AdminOverview() {
  const { data, isLoading, error } = useQuery({ queryKey: ["admin", "overview"], queryFn: () => api<Overview>("/api/admin/overview"), refetchInterval: 60_000 });
  if (error) return <p className="text-destructive">Couldn&rsquo;t load the overview: {(error as Error).message}</p>;
  if (isLoading || !data) {
    return (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-28 rounded-2xl" />
        ))}
      </div>
    );
  }
  const t = data.totals;
  const tiles = [
    { icon: Users, label: "Users", value: t.users, sub: `${t.admins} admin · ${t.banned} banned`, href: "/admin/users" },
    t.pendingApprovals > 0
      ? { icon: UserPlus, label: "Awaiting approval", value: t.pendingApprovals, sub: `${t.newUsers7} sign-ups in the last 7 days`, href: "/admin/users?status=pending" }
      : { icon: UserPlus, label: "New this week", value: t.newUsers7, sub: "sign-ups, last 7 days", href: "/admin/users" },
    { icon: BookOpen, label: "Books", value: t.books, sub: `${t.pages.toLocaleString()} pages`, href: "/admin/books" },
    { icon: HardDrive, label: "Storage used", value: formatBytes(t.storageBytes), sub: "original PDFs", href: "/admin/books" },
    { icon: Users, label: "Active readers", value: t.activeReaders7, sub: "read in the last 7 days" },
    { icon: Clock, label: "Reading time", value: formatDuration(t.readingSeconds30), sub: "all users, last 30 days" },
    { icon: CheckCircle2, label: "Ready", value: t.byStatus.READY ?? 0, sub: `${(t.byStatus.PENDING ?? 0) + (t.byStatus.PROCESSING ?? 0)} processing`, href: "/admin/books" },
    { icon: AlertTriangle, label: "Failed processing", value: t.byStatus.FAILED ?? 0, sub: "need a retry or removal", href: "/admin/books?status=FAILED" },
  ];
  const h = data.health;

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((tile) => {
          const body = (
            <>
              <tile.icon className="size-4 text-primary" aria-hidden />
              <p className="mt-3 font-serif text-3xl tabular-nums">{tile.value}</p>
              <p className="text-sm">{tile.label}</p>
              <p className="text-xs text-muted-foreground">{tile.sub}</p>
            </>
          );
          return tile.href ? (
            <Link key={tile.label} href={tile.href} className="rounded-2xl border bg-card p-4 transition-colors hover:bg-accent/40" data-testid={`admin-tile-${tile.label}`}>
              {body}
            </Link>
          ) : (
            <div key={tile.label} className="rounded-2xl border bg-card p-4">
              {body}
            </div>
          );
        })}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <MiniChart title="Sign-ups per day (30 days)" data={data.signups} color="var(--chart-1)" unit="sign-ups" />
        <MiniChart title="Daily active readers (30 days)" data={data.dailyReaders} color="var(--chart-2)" unit="readers" />
        <MiniChart title="Reading minutes per day (30 days)" data={data.readingMinutes} color="var(--chart-3)" unit="minutes" />
      </div>

      <section>
        <h2 className="mb-3 font-serif text-xl font-medium">Service health</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Health icon={Database} label="Database" ok={h.database.ok} detail={`Neon Postgres · ${h.database.latencyMs} ms round trip`} />
          <Health icon={HardDrive} label="File storage" ok={h.storage.ok} detail={`${h.storage.driver === "s3" ? "Object storage (S3)" : h.storage.driver} · ${h.storage.latencyMs} ms`} />
          <Health icon={Radio} label="Realtime" ok={h.realtime.configured} detail={h.realtime.configured ? "Live cross-device progress on" : "Not configured"} />
          <Health icon={ShieldCheck} label="Google sign-in" ok={h.googleSignIn} detail={h.googleSignIn ? "Enabled" : "Not configured (email/password only)"} />
          <Health icon={UserPlus} label="Email (password reset)" ok={h.email.configured} detail={h.email.configured ? "SMTP configured" : "No SMTP server: reset emails can't be delivered"} />
          <Health icon={Clock} label="Server region" ok detail={h.region} />
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border bg-card p-5">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="font-medium">Newest accounts</h2>
            <Link href="/admin/users" className="text-sm text-primary underline-offset-4 hover:underline">
              All users
            </Link>
          </div>
          <ul className="divide-y">
            {data.recentUsers.map((u) => (
              <li key={u.id} className="flex items-center gap-3 py-2.5 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{u.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{u.email}</span>
                </span>
                {u.role === "admin" && <span className="rounded bg-primary/10 px-1.5 py-0.5 text-xs text-primary">admin</span>}
                <span className="text-xs text-muted-foreground">{relativeTime(u.createdAt)}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="rounded-2xl border bg-card p-5">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="font-medium">Recent processing failures</h2>
            <Link href="/admin/books?status=FAILED" className="text-sm text-primary underline-offset-4 hover:underline">
              Manage
            </Link>
          </div>
          {data.failedBooks.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No failed uploads. 🎉</p>
          ) : (
            <ul className="divide-y">
              {data.failedBooks.map((b) => (
                <li key={b.id} className="py-2.5 text-sm">
                  <p className="truncate font-medium">{b.title}</p>
                  <p className={cn("truncate text-xs text-destructive")}>{b.processingError ?? "Unknown error"}</p>
                  <p className="text-xs text-muted-foreground">
                    {b.user.email} · {relativeTime(b.updatedAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
