import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { ok, parseQuery, route } from "@/lib/api";
import { db } from "@/lib/db";

const query = z.object({
  q: z.string().max(200).optional(),
  status: z.enum(["all", "PENDING", "PROCESSING", "READY", "FAILED"]).default("all"),
  userId: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

/** GET /api/admin/books — every uploaded book (metadata only; no reading content). */
export const GET = route(
  async (req) => {
    const q = parseQuery(req, query);
    const where: Prisma.BookWhereInput = {};
    if (q.status !== "all") where.processingStatus = q.status;
    if (q.userId) where.userId = q.userId;
    if (q.q?.trim()) {
      const t = q.q.trim();
      where.OR = [
        { title: { contains: t, mode: "insensitive" } },
        { author: { contains: t, mode: "insensitive" } },
        { fileName: { contains: t, mode: "insensitive" } },
        { user: { email: { contains: t, mode: "insensitive" } } },
      ];
    }
    const [items, total] = await Promise.all([
      db.book.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        select: {
          id: true,
          title: true,
          author: true,
          fileName: true,
          fileSize: true,
          totalPages: true,
          processingStatus: true,
          processingStep: true,
          processingError: true,
          hasTextLayer: true,
          createdAt: true,
          updatedAt: true,
          user: { select: { id: true, email: true, name: true } },
        },
      }),
      db.book.count({ where }),
    ]);
    return ok({ items, total, page: q.page, pageSize: q.pageSize });
  },
  { admin: true, rateLimit: 120 },
);
