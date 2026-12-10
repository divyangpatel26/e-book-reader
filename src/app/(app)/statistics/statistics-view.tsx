"use client";
import { BarChart3, BookOpen, CalendarDays, CheckCircle2, Clock, FileText, Flame, Library, TrendingUp } from "lucide-react";
import Link from "next/link";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ProgressLine } from "@/components/library/book-card";
import { EmptyState } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDuration, useStatistics } from "@/lib/client/hooks";
import { cn } from "@/lib/utils";

const axis = { stroke: "var(--muted-foreground)", fontSize: 11, tickLine: false, axisLine: false } as const;

function ChartCard({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-2xl border bg-card p-5", className)}>
      <h2 className="mb-4 text-sm font-medium text-muted-foreground">{title}</h2>
      <div className="h-56">{children}</div>
    </section>
  );
}

function TooltipBox({ active, payload, label, fmt }: { active?: boolean; payload?: { value: number; name: string }[]; label?: string; fmt: (v: number, name: string) => string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-xs shadow-md">
      <p className="mb-1 font-medium">{label}</p>
      {payload.map((p) => (
        <p key={p.name} className="text-muted-foreground">{fmt(p.value, p.name)}</p>
      ))}
    </div>
  );
}

const shortDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });

export function StatisticsView() {
  const { data, isLoading } = useStatistics();
  if (isLoading || !data) {
    return (
      <div className="grid gap-4 md:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}
      </div>
    );
  }
  const s = data.summary;
  if (s.totalBooks === 0 && s.totalReadingSeconds === 0) {
    return <EmptyState icon={BarChart3} title="No reading activity yet" body="Your statistics appear here once you start reading. Time only counts while you're actively reading." />;
  }
  const tiles = [
    { icon: Library, label: "Books in library", value: s.totalBooks },
    { icon: BookOpen, label: "Currently reading", value: s.currentlyReading },
    { icon: CheckCircle2, label: "Completed", value: s.completed },
    { icon: Clock, label: "Total reading time", value: formatDuration(s.totalReadingSeconds) },
    { icon: CalendarDays, label: "Today", value: formatDuration(s.todaySeconds) },
    { icon: TrendingUp, label: "This week", value: formatDuration(s.weekSeconds) },
    { icon: FileText, label: "Pages read", value: s.pagesRead.toLocaleString() },
    { icon: Flame, label: "Reading streak", value: `${s.currentStreak} day${s.currentStreak === 1 ? "" : "s"}`, sub: `Best: ${s.longestStreak} · Avg ${formatDuration(s.averageDailySeconds)}/day` },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-2xl border bg-card p-4">
            <t.icon className="size-4 text-primary" aria-hidden />
            <p className="mt-3 font-serif text-3xl tabular-nums">{t.value}</p>
            <p className="text-sm text-muted-foreground">{t.label}</p>
            {"sub" in t && t.sub && <p className="mt-1 text-xs text-muted-foreground">{t.sub}</p>}
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Daily reading time (last 30 days)">
          <ResponsiveContainer>
            <BarChart data={data.daily.map((d) => ({ ...d, minutes: Math.round(d.seconds / 60) }))}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="date" tickFormatter={shortDate} {...axis} interval={6} />
              <YAxis {...axis} width={32} unit="m" />
              <Tooltip cursor={{ fill: "var(--accent)" }} content={<TooltipBox fmt={(v) => `${v} min`} />} />
              <Bar dataKey="minutes" name="Minutes" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Pages read over time (last 30 days)">
          <ResponsiveContainer>
            <AreaChart data={data.daily}>
              <defs>
                <linearGradient id="pg" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--chart-2)" stopOpacity={0.4} />
                  <stop offset="100%" stopColor="var(--chart-2)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="date" tickFormatter={shortDate} {...axis} interval={6} />
              <YAxis {...axis} width={32} allowDecimals={false} />
              <Tooltip content={<TooltipBox fmt={(v) => `${v} pages`} />} />
              <Area type="monotone" dataKey="pages" name="Pages" stroke="var(--chart-2)" strokeWidth={2} fill="url(#pg)" />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Weekly activity (last 12 weeks)">
          <ResponsiveContainer>
            <BarChart data={data.weekly.map((w) => ({ ...w, hours: Math.round((w.seconds / 3600) * 10) / 10 }))}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="week" tickFormatter={shortDate} {...axis} interval={1} />
              <YAxis {...axis} width={32} unit="h" />
              <Tooltip cursor={{ fill: "var(--accent)" }} content={<TooltipBox fmt={(v) => `${v} h`} />} />
              <Bar dataKey="hours" name="Hours" fill="var(--chart-3)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Books completed per month">
          <ResponsiveContainer>
            <BarChart data={data.monthly}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="month" tickFormatter={(m: string) => new Date(`${m}-15`).toLocaleDateString(undefined, { month: "short" })} {...axis} />
              <YAxis {...axis} width={24} allowDecimals={false} />
              <Tooltip cursor={{ fill: "var(--accent)" }} content={<TooltipBox fmt={(v) => `${v} book${v === 1 ? "" : "s"}`} />} />
              <Bar dataKey="completed" name="Completed" fill="var(--chart-4)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      <section className="rounded-2xl border bg-card p-5">
        <h2 className="mb-4 text-sm font-medium text-muted-foreground">Reading activity — past year</h2>
        <Heatmap days={data.heatmap} />
      </section>

      {data.perBook.length > 0 && (
        <section className="rounded-2xl border bg-card p-5">
          <h2 className="mb-4 text-sm font-medium text-muted-foreground">Progress per book</h2>
          <ul className="divide-y">
            {data.perBook.map((b) => (
              <li key={b.id} className="grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-1 py-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_auto_auto]">
                <Link href={`/books/${b.id}`} className="truncate font-medium hover:underline">{b.title}</Link>
                <div className="col-span-2 sm:col-span-1">
                  <ProgressLine pct={b.percentage} />
                </div>
                <span className="text-sm text-muted-foreground tabular-nums">{b.percentage.toFixed(0)}%</span>
                <span className="text-right text-xs text-muted-foreground tabular-nums">
                  {formatDuration(b.seconds)} · {b.pagesRead} pp read
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Heatmap({ days }: { days: { date: string; seconds: number }[] }) {
  // Columns are weeks (Mon→Sun rows), like a contribution graph.
  const first = new Date(`${days[0].date}T12:00:00`);
  const lead = (first.getDay() + 6) % 7;
  const cells: ({ date: string; seconds: number } | null)[] = [...Array(lead).fill(null), ...days];
  const weeks: (typeof cells)[] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  const level = (s: number) => (s === 0 ? 0 : s < 600 ? 1 : s < 1800 ? 2 : s < 3600 ? 3 : 4);
  const bg = ["bg-muted", "bg-primary/25", "bg-primary/45", "bg-primary/70", "bg-primary"];
  return (
    <div className="overflow-x-auto scrollbar-thin">
      <div className="flex gap-[3px]" role="img" aria-label="Daily reading activity heatmap for the past year">
        {weeks.map((w, i) => (
          <div key={i} className="flex flex-col gap-[3px]">
            {w.map((d, j) =>
              d ? <div key={j} className={cn("size-[11px] rounded-[2px]", bg[level(d.seconds)])} title={`${d.date}: ${formatDuration(d.seconds)}`} /> : <div key={j} className="size-[11px]" />,
            )}
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-end gap-1.5 text-xs text-muted-foreground">
        Less {bg.map((c) => <span key={c} className={cn("size-[11px] rounded-[2px]", c)} />)} More
      </div>
    </div>
  );
}
