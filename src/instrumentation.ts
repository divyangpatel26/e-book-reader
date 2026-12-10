/**
 * On server start, re-queue books whose processing was interrupted (e.g. the
 * server restarted mid-upload). The original PDF is already in storage, so it
 * is simply processed again.
 */
export async function register() {
  // Serverless instances come and go; retries there happen via the "Retry processing" action instead.
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.SKIP_RECOVERY === "1" || process.env.VERCEL) return;
  setTimeout(async () => {
    try {
      const { db } = await import("./lib/db");
      const { reprocessBook } = await import("./lib/pdf/process");
      // Direct-upload reservations whose bytes never arrived: drop after a day.
      const { storage } = await import("./lib/storage");
      const abandoned = await db.book.findMany({
        where: { processingStep: "Awaiting upload", createdAt: { lt: new Date(Date.now() - 24 * 3600_000) } },
        select: { id: true, storageKey: true },
      });
      for (const b of abandoned) {
        await storage().delete(b.storageKey).catch(() => undefined);
        await db.book.delete({ where: { id: b.id } }).catch(() => undefined);
      }
      const stuck = await db.book.findMany({
        where: {
          processingStatus: { in: ["PENDING", "PROCESSING"] },
          OR: [{ processingStep: null }, { processingStep: { not: "Awaiting upload" } }],
          updatedAt: { lt: new Date(Date.now() - 2 * 60_000) },
        },
        select: { id: true },
        take: 20,
      });
      for (const b of stuck) {
        console.info(`[recovery] re-processing interrupted book ${b.id}`);
        await reprocessBook(b.id).catch((e) => console.error("[recovery] failed", b.id, e));
      }
    } catch (e) {
      console.error("[recovery] skipped", e);
    }
  }, 5_000);
}
