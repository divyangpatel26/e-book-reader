import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { ok, parseQuery, route } from "@/lib/api";
import { db } from "@/lib/db";
import { bookCardSelect, serializeBook } from "@/lib/server/books";

const query = z.object({
  q: z.string().max(200).optional(),
  sort: z.enum(["opened", "added", "title", "author", "pages", "size"]).default("added"),
  dir: z.enum(["asc", "desc"]).optional(),
  status: z.enum(["all", "not_started", "reading", "completed"]).default("all"),
  favorite: z.enum(["true", "false"]).optional(),
  archived: z.enum(["true", "false", "any"]).default("false"),
  collectionId: z.string().uuid().optional(),
  tag: z.string().max(60).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(48),
});

/** GET /api/books — paginated library with search, filter and sort. */
export const GET = route(async (req, { user }) => {
  const q = parseQuery(req, query);
  const where: Prisma.BookWhereInput = {
    userId: user.id,
    // Hide direct-upload reservations whose bytes haven't arrived (null-safe).
    AND: [{ OR: [{ processingStep: null }, { processingStep: { not: "Awaiting upload" } }] }],
  };
  if (q.archived !== "any") where.isArchived = q.archived === "true";
  if (q.favorite) where.isFavorite = q.favorite === "true";
  if (q.status !== "all") {
    where.readingStatus = ({ not_started: "NOT_STARTED", reading: "READING", completed: "COMPLETED" } as const)[q.status];
  }
  if (q.collectionId) where.collections = { some: { collectionId: q.collectionId } };
  if (q.tag) where.tags = { has: q.tag };
  if (q.q?.trim()) {
    const term = q.q.trim();
    where.OR = [
      { title: { contains: term, mode: "insensitive" } },
      { author: { contains: term, mode: "insensitive" } },
      { fileName: { contains: term, mode: "insensitive" } },
      { category: { contains: term, mode: "insensitive" } },
      { tags: { has: term.toLowerCase() } },
    ];
  }

  const dir = q.dir ?? (q.sort === "title" || q.sort === "author" ? "asc" : "desc");
  const orders: Record<typeof q.sort, Prisma.BookOrderByWithRelationInput[]> = {
    opened: [{ lastOpenedAt: { sort: dir, nulls: "last" } }, { createdAt: "desc" }],
    added: [{ createdAt: dir }],
    title: [{ title: dir }],
    author: [{ author: { sort: dir, nulls: "last" } }, { title: "asc" }],
    pages: [{ totalPages: dir }],
    size: [{ fileSize: dir }],
  };
  const orderBy = orders[q.sort];

  const [items, total] = await Promise.all([
    db.book.findMany({
      where,
      orderBy,
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
      select: { ...bookCardSelect, progress: { ...bookCardSelect.progress, where: { userId: user.id } } },
    }),
    db.book.count({ where }),
  ]);

  return ok({ items: items.map(serializeBook), total, page: q.page, pageSize: q.pageSize });
});
