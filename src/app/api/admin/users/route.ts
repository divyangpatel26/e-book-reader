import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { ok, parseQuery, route } from "@/lib/api";
import { db } from "@/lib/db";

const query = z.object({
  q: z.string().max(200).optional(),
  role: z.enum(["all", "admin", "user"]).default("all"),
  status: z.enum(["all", "active", "banned", "pending"]).default("all"),
  sort: z.enum(["created", "name", "email", "books", "lastActive"]).default("created"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

/** GET /api/admin/users — every account with usage stats. */
export const GET = route(
  async (req) => {
    const q = parseQuery(req, query);
    const and: Prisma.UserWhereInput[] = [];
    if (q.q?.trim()) {
      const t = q.q.trim();
      and.push({ OR: [{ email: { contains: t, mode: "insensitive" } }, { name: { contains: t, mode: "insensitive" } }] });
    }
    if (q.role === "admin") and.push({ role: "admin" });
    if (q.role === "user") and.push({ OR: [{ role: null }, { role: { not: "admin" } }] });
    if (q.status === "banned") and.push({ banned: true });
    if (q.status === "pending") and.push({ approved: false });
    if (q.status === "active") and.push({ OR: [{ banned: null }, { banned: false }] });
    const where: Prisma.UserWhereInput = and.length ? { AND: and } : {};

    const orderBy: Prisma.UserOrderByWithRelationInput =
      q.sort === "name" ? { name: "asc" } : q.sort === "email" ? { email: "asc" } : q.sort === "books" ? { books: { _count: "desc" } } : { createdAt: "desc" };

    const [rows, total] = await Promise.all([
      db.user.findMany({
        where,
        orderBy,
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        select: {
          id: true,
          name: true,
          email: true,
          emailVerified: true,
          image: true,
          role: true,
          banned: true,
          banReason: true,
          banExpires: true,
          approved: true,
          createdAt: true,
          accounts: { select: { providerId: true } },
          _count: { select: { books: true, highlights: true, readingSessions: true } },
        },
      }),
      db.user.count({ where }),
    ]);

    const ids = rows.map((r) => r.id);
    const [storageRows, lastActiveRows, liveSessions] = await Promise.all([
      db.book.groupBy({ by: ["userId"], where: { userId: { in: ids } }, _sum: { fileSize: true } }),
      db.readingSession.groupBy({ by: ["userId"], where: { userId: { in: ids } }, _max: { sessionEnd: true } }),
      db.session.groupBy({ by: ["userId"], where: { userId: { in: ids }, expiresAt: { gt: new Date() } }, _count: true }),
    ]);
    const storageBy = new Map(storageRows.map((r) => [r.userId, r._sum.fileSize ?? 0]));
    const activeBy = new Map(lastActiveRows.map((r) => [r.userId, r._max.sessionEnd]));
    const sessionsBy = new Map(liveSessions.map((r) => [r.userId, r._count]));

    const items = rows.map(({ accounts, _count, ...u }) => ({
      ...u,
      role: u.role ?? "user",
      banned: Boolean(u.banned),
      providers: [...new Set(accounts.map((a) => a.providerId))],
      books: _count.books,
      highlights: _count.highlights,
      readingSessions: _count.readingSessions,
      storageBytes: storageBy.get(u.id) ?? 0,
      lastActiveAt: activeBy.get(u.id) ?? null,
      activeSessions: sessionsBy.get(u.id) ?? 0,
    }));
    if (q.sort === "lastActive") items.sort((a, b) => (b.lastActiveAt?.getTime() ?? 0) - (a.lastActiveAt?.getTime() ?? 0));
    return ok({ items, total, page: q.page, pageSize: q.pageSize });
  },
  { admin: true, rateLimit: 120 },
);
