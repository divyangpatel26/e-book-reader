import { errorResponse, route } from "@/lib/api";
import { getOwnedBook } from "@/lib/server/books";
import { storage } from "@/lib/storage";

/** GET /api/books/:id/cover — the generated first-page thumbnail (owner only, privately cached). */
export const GET = route<{ id: string }>(
  async (_req, { user, params }) => {
    const book = await getOwnedBook(user.id, params.id);
    if (!book.coverImageKey) return errorResponse(404, "not_found", "No cover");
    const obj = await storage().get(book.coverImageKey);
    if (!obj) return errorResponse(404, "not_found", "No cover");
    return new Response(obj.body, {
      headers: {
        "Content-Type": "image/jpeg",
        "Content-Length": String(obj.size),
        // URL carries ?v=<updatedAt>, so it is safe to cache privately for a long time.
        "Cache-Control": "private, max-age=604800, immutable",
      },
    });
  },
  { rateLimit: 1200 },
);
