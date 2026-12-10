/** In-book search helpers (pure, shared by API + tests). */

export function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function buildMatcher(query: string, opts: { caseSensitive: boolean; wholeWord: boolean }) {
  const body = escapeRegex(query.trim()).replace(/\s+/g, "\\s+");
  const source = opts.wholeWord ? `(?<![\\p{L}\\p{N}_])${body}(?![\\p{L}\\p{N}_])` : body;
  return new RegExp(source, opts.caseSensitive ? "gu" : "giu");
}

/** Postgres ARE pattern used to pre-filter pages in SQL. */
export function buildPgPattern(query: string, wholeWord: boolean) {
  const body = escapeRegex(query.trim()).replace(/\s+/g, "\\s+");
  return wholeWord ? `\\m${body}\\M` : body;
}

export interface SearchHit {
  page: number;
  index: number; // nth match on the page (0-based)
  snippet: string;
  matchStart: number; // within snippet
  matchLength: number;
}

export function findMatches(page: number, text: string, re: RegExp, contextChars = 60, limit = 50): SearchHit[] {
  const hits: SearchHit[] = [];
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text)) && hits.length < limit) {
    if (m[0].length === 0) {
      re.lastIndex++;
      continue;
    }
    const start = Math.max(0, m.index - contextChars);
    const end = Math.min(text.length, m.index + m[0].length + contextChars);
    const prefix = start > 0 ? "…" : "";
    const raw = text.slice(start, end).replace(/\s+/g, " ");
    // Recompute match offset after whitespace collapsing within the prefix part.
    const before = text.slice(start, m.index).replace(/\s+/g, " ");
    hits.push({
      page,
      index: i++,
      snippet: prefix + raw + (end < text.length ? "…" : ""),
      matchStart: prefix.length + before.length,
      matchLength: m[0].replace(/\s+/g, " ").length,
    });
  }
  return hits;
}
