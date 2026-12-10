import "server-only";
import { storage, storageKeys } from "./index";

export async function deleteUserFiles(userId: string) {
  await storage().deletePrefix(storageKeys.userPrefix(userId));
}

export async function deleteBookFiles(userId: string, bookId: string) {
  await storage().deletePrefix(storageKeys.bookPrefix(userId, bookId));
}
