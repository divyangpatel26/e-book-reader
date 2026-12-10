import { ok, route } from "@/lib/api";
import { db } from "@/lib/db";
import { googleEnabled } from "@/lib/env";
import { env } from "@/lib/env";
import { realtime } from "@/lib/server/realtime";
import { storage } from "@/lib/storage";

/** GET /api/admin/overview — platform totals, 30-day activity and service health. */
export const GET = route(
  async () => {
    const now = Date.now();
    const since30 = new Date(now - 30 * 86400_000);
    const since7 = new Date(now - 7 * 86400_000);

    const t0 = performance.now();
    await db.$queryRaw`SELECT 1`;
    const dbLatencyMs = Math.round(performance.now() - t0);

    const [pendingApprovals, users, admins, banned, newUsers7, books, byStatus, storageAgg, pages, readers7, reading30, signups, activity, recentUsers, failedBooks] =
      await Promise.all([
        db.user.count({ where: { approved: false } }),
        db.user.count(),
        db.user.count({ where: { role: "admin" } }),
        db.user.count({ where: { banned: true } }),
        db.user.count({ where: { createdAt: { gte: since7 } } }),
        db.book.count(),
        db.book.groupBy({ by: ["processingStatus"], _count: true }),
        db.book.aggregate({ _sum: { fileSize: true, totalPages: true } }),
        db.bookPage.count(),
        db.readingSession.findMany({ where: { sessionStart: { gte: since7 } }, distinct: ["userId"], select: { userId: true } }),
        db.readingSession.aggregate({ where: { sessionStart: { gte: since30 } }, _sum: { activeDurationSeconds: true } }),
        db.$queryRaw<{ day: Date; n: bigint }[]>`
          SELECT date_trunc('day', created_at)::date AS day, COUNT(*)::bigint AS n FROM users
          WHERE created_at >= ${since30} GROUP BY 1 ORDER BY 1`,
        db.$queryRaw<{ day: Date; seconds: bigint; readers: bigint }[]>`
          SELECT date_trunc('day', session_start)::date AS day, SUM(active_duration_seconds)::bigint AS seconds,
                 COUNT(DISTINCT user_id)::bigint AS readers
          FROM reading_sessions WHERE session_start >= ${since30} GROUP BY 1 ORDER BY 1`,
        db.user.findMany({ orderBy: { createdAt: "desc" }, take: 6, select: { id: true, name: true, email: true, createdAt: true, role: true } }),
        db.book.findMany({
          where: { processingStatus: "FAILED" },
          orderBy: { updatedAt: "desc" },
          take: 6,
          select: { id: true, title: true, processingError: true, updatedAt: true, user: { select: { email: true } } },
        }),
      ]);

    let storageOk = true;
    let storageMs = 0;
    try {
      const s0 = performance.now();
      await storage().size("health-check/does-not-exist");
      storageMs = Math.round(performance.now() - s0);
    } catch {
      storageOk = false;
    }

    const fill = <T,>(rows: T[], key: (r: T) => string, val: (r: T) => number) => {
      const m = new Map(rows.map((r) => [key(r), val(r)]));
      return Array.from({ length: 30 }, (_, i) => {
        const d = new Date(now - (29 - i) * 86400_000).toISOString().slice(0, 10);
        return { date: d, value: m.get(d) ?? 0 };
      });
    };

    return ok({
      totals: {
        users,
        admins,
        banned,
        newUsers7,
        pendingApprovals,
        books,
        storageBytes: storageAgg._sum.fileSize ?? 0,
        pages: storageAgg._sum.totalPages ?? 0,
        extractedPages: pages,
        activeReaders7: readers7.length,
        readingSeconds30: reading30._sum.activeDurationSeconds ?? 0,
        byStatus: Object.fromEntries(byStatus.map((b) => [b.processingStatus, b._count])),
      },
      signups: fill(signups, (r) => r.day.toISOString().slice(0, 10), (r) => Number(r.n)),
      readingMinutes: fill(activity, (r) => r.day.toISOString().slice(0, 10), (r) => Math.round(Number(r.seconds) / 60)),
      dailyReaders: fill(activity, (r) => r.day.toISOString().slice(0, 10), (r) => Number(r.readers)),
      recentUsers,
      failedBooks,
      health: {
        database: { ok: true, latencyMs: dbLatencyMs },
        storage: { ok: storageOk, driver: env.STORAGE_DRIVER, latencyMs: storageMs },
        realtime: { configured: Boolean(realtime()) },
        email: { configured: Boolean(env.SMTP_HOST && env.SMTP_HOST !== "localhost") || process.env.NODE_ENV !== "production" },
        googleSignIn: googleEnabled,
        region: process.env.VERCEL_REGION ?? "local",
      },
    });
  },
  { admin: true, rateLimit: 60 },
);
