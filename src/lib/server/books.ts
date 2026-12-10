import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { ApiError, notFound } from "../api";
import { db } from "../db";

/** Fetches a book only if it belongs to the user. Unknown and foreign ids both 404. */
export async function getOwnedBook(userId: string, bookId: string) {
  if (!z.string().uuid().safeParse(bookId).success) throw notFound("Book");
  const book = await db.book.findFirst({ where: { id: bookId, userId } });
  if (!book) throw notFound("Book");
  return book;
}

export async function assertOwnedBook(userId: string, bookId: string) {
  if (!z.string().uuid().safeParse(bookId).success) throw notFound("Book");
  const count = await db.book.count({ where: { id: bookId, userId } });
  if (!count) throw notFound("Book");
}

export function assertReady(book: { processingStatus: string }) {
  if (book.processingStatus !== "READY") {
    throw new ApiError(409, "not_ready", "This book is still being processed.");
  }
}

export const bookCardSelect = {
  id: true,
  title: true,
  author: true,
  description: true,
  fileName: true,
  fileSize: true,
  totalPages: true,
  category: true,
  tags: true,
  coverImageKey: true,
  processingStatus: true,
  processingStep: true,
  processingError: true,
  readingStatus: true,
  isFavorite: true,
  isArchived: true,
  hasTextLayer: true,
  lastOpenedAt: true,
  createdAt: true,
  updatedAt: true,
  progress: {
    select: {
      currentPage: true,
      progressPercentage: true,
      lastReadAt: true,
      version: true,
    },
  },
  collections: { select: { collectionId: true } },
} satisfies Prisma.BookSelect;

type BookCardRow = Prisma.BookGetPayload<{ select: typeof bookCardSelect }>;

export function serializeBook(b: BookCardRow) {
  const p = b.progress[0];
  return {
    id: b.id,
    title: b.title,
    author: b.author,
    description: b.description,
    fileName: b.fileName,
    fileSize: b.fileSize,
    totalPages: b.totalPages,
    category: b.category,
    tags: b.tags,
    coverUrl: b.coverImageKey ? `/api/books/${b.id}/cover?v=${b.updatedAt.getTime()}` : null,
    processingStatus: b.processingStatus,
    processingStep: b.processingStep,
    processingError: b.processingError,
    readingStatus: b.readingStatus,
    isFavorite: b.isFavorite,
    isArchived: b.isArchived,
    hasTextLayer: b.hasTextLayer,
    lastOpenedAt: b.lastOpenedAt,
    createdAt: b.createdAt,
    progress: p
      ? {
          currentPage: p.currentPage,
          percentage: p.progressPercentage,
          lastReadAt: p.lastReadAt,
          version: p.version,
        }
      : null,
    collectionIds: b.collections.map((c) => c.collectionId),
  };
}

export type BookCard = ReturnType<typeof serializeBook>;
