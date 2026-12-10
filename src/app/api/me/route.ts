import { ok, route } from "@/lib/api";
import { db } from "@/lib/db";
import { googleEnabled } from "@/lib/env";

/** GET /api/me — profile, linked sign-in methods and storage usage. */
export const GET = route(async (_req, { user }) => {
  const [u, accounts, usage] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: user.id }, select: { id: true, name: true, email: true, image: true, createdAt: true } }),
    db.account.findMany({ where: { userId: user.id }, select: { providerId: true } }),
    db.book.aggregate({ where: { userId: user.id }, _sum: { fileSize: true }, _count: true }),
  ]);
  return ok({
    ...u,
    providers: accounts.map((a) => a.providerId),
    googleEnabled,
    storageBytes: usage._sum.fileSize ?? 0,
    bookCount: usage._count,
  });
});
