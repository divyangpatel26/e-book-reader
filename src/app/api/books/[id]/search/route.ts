import { z } from "zod";
import { ok, parseQuery, route } from "@/lib/api";
import { db } from "@/lib/db";
import { buildMatcher, buildPgPattern, findMatches, type SearchHit } from "@/lib/search";
import { getOwnedBook } from "@/lib/server/books";

const query = z.object({
  q: z.string().trim().min(1).max(200),
  caseSensitive: z.enum(["true", "false"]).default("false"),
  wholeWord: z.enum(["true", "false"]).default("false"),
});

const MAX_HITS = 500;

/** GET /api/books/:id/search?q= — full-text search over extracted page text. */
export const GET = route<{ id: string }>(
  async (req, { user, params }) => {
    const book = await getOwnedBook(user.id, params.id);
    const q = parseQuery(req, query);
    const caseSensitive = q.caseSensitive === "true";
    const wholeWord = q.wholeWord === "true";
    const pattern = buildPgPattern(q.q, wholeWord);

    const rows = caseSensitive
      ? await db.$queryRaw<{ page_number: number; text: string }[]>`
          SELECT page_number, text FROM book_pages
          WHERE book_id = ${book.id}::uuid AND text ~ ${pattern}
          ORDER BY page_number LIMIT 2000`
      : await db.$queryRaw<{ page_number: number; text: string }[]>`
          SELECT page_number, text FROM book_pages
          WHERE book_id = ${book.id}::uuid AND text ~* ${pattern}
          ORDER BY page_number LIMIT 2000`;

    const re = buildMatcher(q.q, { caseSensitive, wholeWord });
    const hits: SearchHit[] = [];
    let total = 0;
    for (const r of rows) {
      const pageHits = findMatches(r.page_number, r.text, re);
      total += pageHits.length;
      for (const h of pageHits) if (hits.length < MAX_HITS) hits.push(h);
    }
    return ok({
      query: q.q,
      hits,
      totalMatches: total,
      pagesWithMatches: rows.length,
      truncated: total > hits.length,
      searchable: book.hasTextLayer,
    });
  },
  { rateLimit: 120 },
);
