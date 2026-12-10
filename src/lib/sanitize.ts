/**
 * Sanitizes untrusted strings extracted from PDFs (metadata, outline, page text)
 * before storing them. React escapes on render, but we also strip control
 * characters, markup and absurd lengths so data stays clean for exports/APIs.
 */
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFD]/g;

export function sanitizeText(value: unknown, maxLength = 500): string {
  if (typeof value !== "string") return "";
  return value
    .replace(CONTROL, "")
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

/** Page text keeps line breaks (for reflow mode) but strips control chars. */
export function sanitizePageText(value: string, maxLength = 100_000): string {
  return value
    .replace(CONTROL, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .slice(0, maxLength);
}

export function titleFromFileName(fileName: string) {
  const base = fileName.replace(/\.pdf$/i, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
  return sanitizeText(base, 200) || "Untitled book";
}

export function safeFileName(fileName: string) {
  const cleaned = fileName.replace(/[/\\?%*:|"<>\u0000-\u001F]/g, "_").trim();
  return (cleaned || "book.pdf").slice(0, 200);
}
