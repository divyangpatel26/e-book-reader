import { z } from "zod";
import { badRequest, notFound, ok, parseJson, route } from "@/lib/api";
import { db } from "@/lib/db";

type P = { id: string };

const schema = z.object({
  action: z.enum(["add", "remove", "move"]),
  bookIds: z.array(z.string().uuid()).min(1).max(500),
  /** for "move": the collection the books are moved out of */
  fromCollectionId: z.string().uuid().optional(),
});

/** POST /api/collections/:id/books — add, remove, or move books (from another collection) into this one. */
export const POST = route<P>(async (req, { user, params }) => {
  if (!z.string().uuid().safeParse(params.id).success) throw notFound("Collection");
  const target = await db.collection.findFirst({ where: { id: params.id, userId: user.id } });
  if (!target) throw notFound("Collection");
  const body = await parseJson(req, schema);
  const books = await db.book.findMany({ where: { id: { in: body.bookIds }, userId: user.id }, select: { id: true } });
  const ids = books.map((b) => b.id);

  if (body.action === "remove") {
    await db.collectionBook.deleteMany({ where: { collectionId: target.id, bookId: { in: ids } } });
  } else {
    await db.$transaction(async (tx) => {
      if (body.action === "move") {
        if (!body.fromCollectionId) throw badRequest("fromCollectionId is required to move books");
        const from = await tx.collection.findFirst({ where: { id: body.fromCollectionId, userId: user.id } });
        if (!from) throw notFound("Source collection");
        await tx.collectionBook.deleteMany({ where: { collectionId: from.id, bookId: { in: ids } } });
      }
      await tx.collectionBook.createMany({
        data: ids.map((bookId) => ({ bookId, collectionId: target.id })),
        skipDuplicates: true,
      });
    });
  }
  return ok({ affected: ids.length });
});
