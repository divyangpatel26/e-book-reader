import { z } from "zod";
import { badRequest, ok, parseJson, route } from "@/lib/api";
import { db } from "@/lib/db";
import { deleteBookFiles } from "@/lib/storage/cleanup";

const schema = z.object({
  bookIds: z.array(z.string().uuid()).min(1).max(500),
  action: z.enum(["favorite", "unfavorite", "archive", "unarchive", "delete", "addToCollection", "removeFromCollection", "markCompleted", "markUnread"]),
  collectionId: z.string().uuid().optional(),
});

/** POST /api/books/bulk — bulk book management. Only the caller's books are affected. */
export const POST = route(async (req, { user }) => {
  const body = await parseJson(req, schema);
  const owned = await db.book.findMany({
    where: { id: { in: body.bookIds }, userId: user.id },
    select: { id: true },
  });
  const ids = owned.map((b) => b.id);
  const where = { id: { in: ids }, userId: user.id };

  switch (body.action) {
    case "favorite":
    case "unfavorite":
      await db.book.updateMany({ where, data: { isFavorite: body.action === "favorite" } });
      break;
    case "archive":
    case "unarchive":
      await db.book.updateMany({ where, data: { isArchived: body.action === "archive" } });
      break;
    case "markCompleted":
      await db.book.updateMany({ where, data: { readingStatus: "COMPLETED" } });
      break;
    case "markUnread":
      await db.book.updateMany({ where, data: { readingStatus: "NOT_STARTED" } });
      break;
    case "delete":
      await db.book.deleteMany({ where });
      await Promise.all(ids.map((id) => deleteBookFiles(user.id, id).catch(() => undefined)));
      break;
    case "addToCollection":
    case "removeFromCollection": {
      if (!body.collectionId) throw badRequest("collectionId is required");
      const col = await db.collection.findFirst({ where: { id: body.collectionId, userId: user.id } });
      if (!col) throw badRequest("Unknown collection");
      if (body.action === "addToCollection") {
        await db.collectionBook.createMany({
          data: ids.map((bookId) => ({ bookId, collectionId: col.id })),
          skipDuplicates: true,
        });
      } else {
        await db.collectionBook.deleteMany({ where: { collectionId: col.id, bookId: { in: ids } } });
      }
      break;
    }
  }
  return ok({ affected: ids.length });
});
