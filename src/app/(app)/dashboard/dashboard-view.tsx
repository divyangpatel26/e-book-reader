"use client";
import { ArrowRight, BookOpen, CheckCircle2, Clock, Flame, Library, Upload } from "lucide-react";
import Link from "next/link";
import { BookCover } from "@/components/library/book-cover";
import { BookGridCard, ProgressLine } from "@/components/library/book-card";
import { openUpload } from "@/components/shell/app-shell";
import { useUser } from "@/components/shell/user-context";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDuration, relativeTime, useBooks, useStatistics, type BookCard } from "@/lib/client/hooks";

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Reading late" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function Shelf({ title, href, books, loading }: { title: string; href: string; books?: BookCard[]; loading?: boolean }) {
  if (!loading && !books?.length) return null;
  return (
    <section className="mt-14" aria-labelledby={`shelf-${title}`}>
      <div className="mb-5 flex items-baseline justify-between">
        <h2 id={`shelf-${title}`} className="font-serif text-2xl font-medium">
          {title}
        </h2>
        <Link href={href} className="text-sm text-primary underline-offset-4 hover:underline">
          See all
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
        {loading
          ? Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="aspect-[2/3] w-full" />)
          : books!.slice(0, 6).map((b) => <BookGridCard key={b.id} book={b} />)}
      </div>
    </section>
  );
}

export function DashboardView() {
  const user = useUser();
  const continueQ = useBooks({ status: "reading", sort: "opened", pageSize: 7 });
  const recentQ = useBooks({ sort: "added", pageSize: 6 });
  const completedQ = useBooks({ status: "completed", sort: "opened", pageSize: 6 });
  const favQ = useBooks({ favorite: "true", sort: "opened", pageSize: 6 });
  const stats = useStatistics();
  const [hero, ...rest] = continueQ.data?.items ?? [];
  const empty = recentQ.data && recentQ.data.total === 0;

  return (
    <div>
      <p className="text-sm font-medium tracking-[0.16em] text-primary uppercase">{greeting()}</p>
      <h1 className="mt-1 font-serif text-4xl font-medium tracking-tight md:text-5xl">{user.name.split(" ")[0]}&rsquo;s reading room</h1>

      {/* Stat tiles */}
      <div className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { icon: Clock, label: "Read today", value: stats.data ? formatDuration(stats.data.summary.todaySeconds) : "—" },
          { icon: Flame, label: "Day streak", value: stats.data ? String(stats.data.summary.currentStreak) : "—" },
          { icon: BookOpen, label: "Currently reading", value: stats.data ? String(stats.data.summary.currentlyReading) : "—" },
          { icon: CheckCircle2, label: "Finished", value: stats.data ? String(stats.data.summary.completed) : "—" },
        ].map((s) => (
          <Link key={s.label} href="/statistics" className="rounded-2xl border bg-card p-4 transition-colors hover:bg-accent/40">
            <s.icon className="size-4 text-primary" aria-hidden />
            <p className="mt-3 font-serif text-3xl tabular-nums">{s.value}</p>
            <p className="text-sm text-muted-foreground">{s.label}</p>
          </Link>
        ))}
      </div>

      {empty ? (
        <div className="mt-12 overflow-hidden rounded-3xl border bg-card">
          <div className="grid items-center gap-8 p-8 md:grid-cols-[1fr_auto] md:p-12">
            <div>
              <h2 className="font-serif text-3xl font-medium">Your shelf is waiting</h2>
              <p className="mt-3 max-w-lg text-muted-foreground">
                Upload a PDF — a novel, a manual, lecture notes. Folio prepares a cover, contents and search, and remembers exactly where you stop.
              </p>
              <Button className="mt-6 h-11 px-5" onClick={openUpload}>
                <Upload /> Upload your first book
              </Button>
            </div>
            <Library className="hidden size-28 text-primary/20 md:block" aria-hidden />
          </div>
        </div>
      ) : (
        <>
          {/* Continue reading */}
          <section className="mt-12" aria-labelledby="continue-heading">
            <h2 id="continue-heading" className="mb-5 font-serif text-2xl font-medium">
              Continue reading
            </h2>
            {continueQ.isLoading ? (
              <Skeleton className="h-56 w-full rounded-3xl" />
            ) : hero ? (
              <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
                <div className="relative overflow-hidden rounded-3xl border bg-card p-6 md:p-8" data-testid="continue-hero">
                  <div className="flex gap-6">
                    <Link href={`/reader/${hero.id}`} className="w-28 shrink-0 md:w-36" tabIndex={-1} aria-hidden>
                      <BookCover book={hero} priority />
                    </Link>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <p className="text-xs tracking-wider text-muted-foreground uppercase">Last read {relativeTime(hero.progress?.lastReadAt ?? hero.lastOpenedAt)}</p>
                      <h3 className="mt-2 line-clamp-2 font-serif text-2xl leading-tight font-medium md:text-3xl">{hero.title}</h3>
                      <p className="mt-1 truncate text-muted-foreground">{hero.author ?? "Unknown author"}</p>
                      <div className="mt-auto pt-6">
                        <ProgressLine pct={hero.progress?.percentage ?? 0} className="h-1.5" />
                        <p className="mt-2 text-sm text-muted-foreground tabular-nums">
                          Page {hero.progress?.currentPage ?? 1} of {hero.totalPages} — {(hero.progress?.percentage ?? 0).toFixed(1)}% completed
                        </p>
                        <Button asChild className="mt-4 h-11 px-5">
                          <Link href={`/reader/${hero.id}`} data-testid="resume-reading">
                            Resume reading <ArrowRight />
                          </Link>
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="space-y-2">
                  {rest.slice(0, 4).map((b) => (
                    <Link key={b.id} href={`/reader/${b.id}`} className="flex items-center gap-4 rounded-2xl border bg-card p-3 transition-colors hover:bg-accent/40">
                      <div className="w-10 shrink-0">
                        <BookCover book={b} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{b.title}</p>
                        <ProgressLine pct={b.progress?.percentage ?? 0} className="mt-2" />
                        <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                          p. {b.progress?.currentPage} of {b.totalPages} · {relativeTime(b.progress?.lastReadAt ?? null)}
                        </p>
                      </div>
                    </Link>
                  ))}
                  {!rest.length && (
                    <div className="flex h-full items-center justify-center rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
                      Books you open will line up here.
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed p-8 text-center text-muted-foreground">
                Nothing in progress. Open any book from your library and Folio will keep your place.
              </div>
            )}
          </section>

          <Shelf title="Recently added" href="/library?sort=added" books={recentQ.data?.items} loading={recentQ.isLoading} />
          <Shelf title="Favorites" href="/favorites" books={favQ.data?.items} />
          <Shelf title="Finished" href="/library?status=completed" books={completedQ.data?.items} />
        </>
      )}
    </div>
  );
}
