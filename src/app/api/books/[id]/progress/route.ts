import { z } from "zod";
import { ApiError, ok, parseJson, route } from "@/lib/api";
import { db } from "@/lib/db";
import { clamp01, clampPage, computePercentage, decideProgressWrite, READING_MODES } from "@/lib/progress/core";
import { getOwnedBook } from "@/lib/server/books";

type P = { id: string };

const progressSelect = {
  currentPage: true,
  normalizedScrollPosition: true,
  progressPercentage: true,
  zoomLevel: true,
  readingMode: true,
  textAnchor: true,
  version: true,
  lastReadAt: true,
  deviceId: true,
  completedAt: true,
} as const;

/** GET /api/books/:id/progress — the authoritative reading position (null if never opened). */
export const GET = route<P>(async (_req, { user, params }) => {
  await getOwnedBook(user.id, params.id);
  const progress = await db.readingProgress.findUnique({
    where: { userId_bookId: { userId: user.id, bookId: params.id } },
    select: progressSelect,
  });
  return ok(progress);
});

const writeSchema = z.object({
  currentPage: z.number().int().min(1),
  normalizedScrollPosition: z.number().min(0).max(1),
  zoomLevel: z.number().min(0.1).max(8),
  readingMode: z.enum(READING_MODES as [string, ...string[]]),
  textAnchor: z.string().max(200).nullish(),
  baseVersion: z.number().int().min(0),
  clientUpdatedAt: z.string().datetime({ offset: true }),
  deviceId: z.string().min(4).max(64),
});

/**
 * PUT /api/books/:id/progress — optimistic-concurrency write.
 * 200 { progress }           accepted (new version)
 * 409 { error.details.server } conflict; client decides (stale offline data never overwrites newer progress)
 * Also accepts POST so navigator.sendBeacon() can deliver a final flush on page unload.
 */
async function write(req: Request, { user, params }: { user: { id: string }; params: P }) {
  const book = await getOwnedBook(user.id, params.id);
  const body = await parseJson(req, writeSchema);

  const now = Date.now();
  // Guard against client clock skew: never accept a timestamp from the future.
  const clientAt = new Date(Math.min(Date.parse(body.clientUpdatedAt), now));
  const page = clampPage(body.currentPage, book.totalPages);
  const offset = clamp01(body.normalizedScrollPosition);
  const pct = computePercentage(page, offset, book.totalPages);
  const finished = book.totalPages > 0 && page === book.totalPages;

  for (let attempt = 0; attempt < 3; attempt++) {
    const current = await db.readingProgress.findUnique({
      where: { userId_bookId: { userId: user.id, bookId: book.id } },
      select: { ...progressSelect, id: true },
    });
    const decision = decideProgressWrite(current, { ...body, clientUpdatedAt: clientAt.toISOString() });

    if (decision.kind === "conflict") {
      const { id: _id, ...server } = current!;
      throw new ApiError(409, "progress_conflict", "Newer reading progress exists on another device.", {
        reason: decision.reason,
        server,
      });
    }

    const data = {
      currentPage: page,
      normalizedScrollPosition: offset,
      progressPercentage: pct,
      zoomLevel: body.zoomLevel,
      readingMode: body.readingMode,
      textAnchor: body.textAnchor ?? null,
      lastReadAt: clientAt,
      deviceId: body.deviceId,
      ...(finished && !current?.completedAt ? { completedAt: new Date() } : {}),
    };

    let saved;
    if (decision.kind === "create") {
      try {
        saved = await db.readingProgress.create({
          data: { ...data, userId: user.id, bookId: book.id, version: 1 },
          select: progressSelect,
        });
      } catch (e) {
        if ((e as { code?: string }).code === "P2002") continue; // created concurrently — retry as update
        throw e;
      }
    } else {
      // Compare-and-swap on version: only succeeds if nobody wrote since we read.
      const res = await db.readingProgress.updateMany({
        where: { id: current!.id, version: current!.version },
        data: { ...data, version: { increment: 1 } },
      });
      if (res.count === 0) continue;
      saved = await db.readingProgress.findUniqueOrThrow({ where: { id: current!.id }, select: progressSelect });
    }

    await db.book.update({
      where: { id: book.id },
      data: {
        lastOpenedAt: new Date(),
        readingStatus: finished ? "COMPLETED" : book.readingStatus === "NOT_STARTED" ? "READING" : book.readingStatus,
      },
    });
    return ok(saved);
  }
  throw new ApiError(409, "retry", "Progress changed concurrently. Please retry.");
}

export const PUT = route<P>(write, { rateLimit: 600 });
export const POST = route<P>(write, { rateLimit: 600 });
