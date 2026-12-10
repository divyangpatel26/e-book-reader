import "server-only";
import { db } from "../db";
import { addDays, computeStreak, dayKey, fillDays, longestStreak, weekStart } from "../stats";

interface DayRow {
  day: string;
  seconds: number;
  pages: number;
}

/** Aggregates reading activity per local day (in the user's timezone) in SQL. */
async function dailyActivity(userId: string, tz: string, since: Date) {
  const rows = await db.$queryRaw<{ day: Date; seconds: bigint; pages: bigint }[]>`
    SELECT (session_start AT TIME ZONE ${tz})::date AS day,
           SUM(active_duration_seconds)::bigint AS seconds,
           SUM(cardinality(pages_visited))::bigint AS pages
    FROM reading_sessions
    WHERE user_id = ${userId} AND session_start >= ${since}
    GROUP BY 1 ORDER BY 1`;
  return rows.map<DayRow>((r) => ({
    day: r.day.toISOString().slice(0, 10),
    seconds: Number(r.seconds),
    pages: Number(r.pages),
  }));
}

export async function getStatistics(userId: string, tz: string) {
  const now = new Date();
  const today = dayKey(now, tz);
  const since = new Date(now.getTime() - 370 * 86400_000);

  const [days, bookCounts, totals, completions, perBook, firstSession] = await Promise.all([
    dailyActivity(userId, tz, since),
    db.book.groupBy({ by: ["readingStatus"], where: { userId, isArchived: false }, _count: true }),
    db.readingSession.aggregate({ where: { userId }, _sum: { activeDurationSeconds: true } }),
    db.$queryRaw<{ month: string; count: bigint }[]>`
      SELECT to_char(completed_at AT TIME ZONE ${tz}, 'YYYY-MM') AS month, COUNT(*)::bigint AS count
      FROM reading_progress
      WHERE user_id = ${userId} AND completed_at IS NOT NULL AND completed_at >= ${new Date(now.getTime() - 400 * 86400_000)}
      GROUP BY 1`,
    db.book.findMany({
      where: { userId, isArchived: false, progress: { some: {} } },
      select: {
        id: true,
        title: true,
        author: true,
        totalPages: true,
        readingStatus: true,
        progress: { select: { progressPercentage: true, currentPage: true, lastReadAt: true } },
        readingSessions: { select: { activeDurationSeconds: true, pagesVisited: true } },
      },
      orderBy: { lastOpenedAt: { sort: "desc", nulls: "last" } },
      take: 50,
    }),
    db.readingSession.findFirst({ where: { userId }, orderBy: { sessionStart: "asc" }, select: { sessionStart: true } }),
  ]);

  const secondsByDay = new Map(days.map((d) => [d.day, d.seconds]));
  const pagesByDay = new Map(days.map((d) => [d.day, d.pages]));
  // A day counts toward the streak with at least one minute of active reading.
  const activeDays = new Set(days.filter((d) => d.seconds >= 60).map((d) => d.day));

  const thisWeekStart = weekStart(today);
  let weekSeconds = 0;
  for (let k = thisWeekStart; k <= today; k = addDays(k, 1)) weekSeconds += secondsByDay.get(k) ?? 0;

  const weekly: { week: string; seconds: number; pages: number }[] = [];
  for (let i = 11; i >= 0; i--) {
    const ws = addDays(thisWeekStart, -7 * i);
    let s = 0, p = 0;
    for (let j = 0; j < 7; j++) {
      const k = addDays(ws, j);
      s += secondsByDay.get(k) ?? 0;
      p += pagesByDay.get(k) ?? 0;
    }
    weekly.push({ week: ws, seconds: s, pages: p });
  }

  const completionsMap = new Map(completions.map((c) => [c.month, Number(c.count)]));
  const monthly: { month: string; completed: number; seconds: number }[] = [];
  const [ty, tm] = today.split("-").map(Number);
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(ty, tm - 1 - i, 1));
    const key = d.toISOString().slice(0, 7);
    let secs = 0;
    for (const [day, s] of secondsByDay) if (day.startsWith(key)) secs += s;
    monthly.push({ month: key, completed: completionsMap.get(key) ?? 0, seconds: secs });
  }

  const counts = Object.fromEntries(bookCounts.map((b) => [b.readingStatus, b._count])) as Record<string, number>;
  const totalSeconds = totals._sum.activeDurationSeconds ?? 0;
  const totalPagesRead = days.reduce((a, d) => a + d.pages, 0);
  const daysSinceStart = firstSession
    ? Math.max(1, Math.round((now.getTime() - firstSession.sessionStart.getTime()) / 86400_000) + 1)
    : 1;
  const last30 = fillDays(secondsByDay, today, 30);

  return {
    timezone: tz,
    today,
    summary: {
      totalBooks: (counts.NOT_STARTED ?? 0) + (counts.READING ?? 0) + (counts.COMPLETED ?? 0),
      currentlyReading: counts.READING ?? 0,
      completed: counts.COMPLETED ?? 0,
      notStarted: counts.NOT_STARTED ?? 0,
      totalReadingSeconds: totalSeconds,
      todaySeconds: secondsByDay.get(today) ?? 0,
      todayPages: pagesByDay.get(today) ?? 0,
      weekSeconds,
      pagesRead: totalPagesRead,
      currentStreak: computeStreak(activeDays, today),
      longestStreak: longestStreak(activeDays),
      averageDailySeconds: Math.round(totalSeconds / Math.min(daysSinceStart, 365)),
      booksCompletedThisMonth: completionsMap.get(today.slice(0, 7)) ?? 0,
      booksCompletedThisYear: [...completionsMap].filter(([m]) => m.startsWith(today.slice(0, 4))).reduce((a, [, c]) => a + c, 0),
    },
    daily: last30.map((d) => ({ date: d.date, seconds: d.value, pages: pagesByDay.get(d.date) ?? 0 })),
    weekly,
    monthly,
    heatmap: fillDays(secondsByDay, today, 365).map((d) => ({ date: d.date, seconds: d.value })),
    perBook: perBook.map((b) => ({
      id: b.id,
      title: b.title,
      author: b.author,
      totalPages: b.totalPages,
      readingStatus: b.readingStatus,
      percentage: b.progress[0]?.progressPercentage ?? 0,
      currentPage: b.progress[0]?.currentPage ?? 1,
      lastReadAt: b.progress[0]?.lastReadAt ?? null,
      seconds: b.readingSessions.reduce((a, s) => a + s.activeDurationSeconds, 0),
      pagesRead: new Set(b.readingSessions.flatMap((s) => s.pagesVisited)).size,
    })),
  };
}

export type Statistics = Awaited<ReturnType<typeof getStatistics>>;
