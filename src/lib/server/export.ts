import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { normalizeRotation, unrotateRect } from "../reader/geometry";

export interface ExportBook {
  title: string;
  author: string | null;
  highlights: {
    pageNumber: number;
    highlightedText: string;
    highlightColor: string;
    createdAt: Date;
    notes: { content: string }[];
  }[];
  notes: { pageNumber: number; content: string; createdAt: Date }[];
  bookmarks: { pageNumber: number; title: string; description: string | null }[];
}

type Entry = { page: number; kind: "highlight" | "note" | "bookmark"; text: string; note?: string[]; color?: string };

function entries(b: ExportBook): Entry[] {
  const out: Entry[] = [
    ...b.highlights.map((h) => ({
      page: h.pageNumber,
      kind: "highlight" as const,
      text: h.highlightedText,
      note: h.notes.map((n) => n.content),
      color: h.highlightColor.toLowerCase(),
    })),
    ...b.notes.map((n) => ({ page: n.pageNumber, kind: "note" as const, text: n.content })),
    ...b.bookmarks.map((m) => ({
      page: m.pageNumber,
      kind: "bookmark" as const,
      text: m.title + (m.description ? ` — ${m.description}` : ""),
    })),
  ];
  return out.sort((a, b) => a.page - b.page);
}

export function toMarkdown(books: ExportBook[]) {
  const lines: string[] = [`# Highlights & Notes`, ``, `_Exported from Folio on ${new Date().toISOString().slice(0, 10)}_`, ``];
  for (const b of books) {
    lines.push(`## ${b.title}${b.author ? ` — ${b.author}` : ""}`, "");
    for (const e of entries(b)) {
      if (e.kind === "highlight") {
        lines.push(`> ${e.text.replace(/\n+/g, " ")}`, ">", `> — p. ${e.page} · ${e.color}`, "");
        for (const n of e.note ?? []) lines.push(`**Note:** ${n}`, "");
      } else if (e.kind === "note") {
        lines.push(`**Note (p. ${e.page}):** ${e.text}`, "");
      } else {
        lines.push(`🔖 **Bookmark (p. ${e.page}):** ${e.text}`, "");
      }
    }
  }
  return lines.join("\n");
}

export function toText(books: ExportBook[]) {
  const lines: string[] = [`HIGHLIGHTS & NOTES`, `Exported from Folio on ${new Date().toISOString().slice(0, 10)}`, ""];
  for (const b of books) {
    lines.push("=".repeat(60), `${b.title}${b.author ? ` — ${b.author}` : ""}`, "=".repeat(60), "");
    for (const e of entries(b)) {
      if (e.kind === "highlight") {
        lines.push(`[p. ${e.page}] "${e.text.replace(/\n+/g, " ")}"`);
        for (const n of e.note ?? []) lines.push(`    Note: ${n}`);
      } else if (e.kind === "note") lines.push(`[p. ${e.page}] Note: ${e.text}`);
      else lines.push(`[p. ${e.page}] Bookmark: ${e.text}`);
      lines.push("");
    }
  }
  return lines.join("\n");
}

/** Standard PDF fonts only cover WinAnsi; replace anything else so export never fails. */
function winAnsi(font: PDFFont, s: string) {
  let out = "";
  for (const ch of s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"')) {
    try {
      font.encodeText(ch);
      out += ch;
    } catch {
      out += "?";
    }
  }
  return out;
}

export async function toPdf(books: ExportBook[]) {
  const doc = await PDFDocument.create();
  doc.setTitle("Highlights & Notes — Folio");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);
  const W = 595, H = 842, M = 56, width = W - M * 2;
  let page = doc.addPage([W, H]);
  let y = H - M;

  const write = (text: string, f: PDFFont, size: number, color = rgb(0.1, 0.1, 0.1), indent = 0) => {
    const words = winAnsi(f, text).split(/\s+/);
    let line = "";
    const flush = () => {
      if (y < M) {
        page = doc.addPage([W, H]);
        y = H - M;
      }
      page.drawText(line, { x: M + indent, y, size, font: f, color });
      y -= size * 1.45;
      line = "";
    };
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (f.widthOfTextAtSize(next, size) > width - indent && line) {
        flush();
        line = w;
      } else line = next;
    }
    if (line) flush();
  };

  write("Highlights & Notes", bold, 22);
  write(`Exported from Folio on ${new Date().toISOString().slice(0, 10)}`, italic, 10, rgb(0.4, 0.4, 0.4));
  y -= 12;
  for (const b of books) {
    y -= 8;
    write(b.title + (b.author ? ` — ${b.author}` : ""), bold, 15);
    y -= 4;
    for (const e of entries(b)) {
      if (e.kind === "highlight") {
        write(`"${e.text.replace(/\n+/g, " ")}"`, font, 11, rgb(0.15, 0.15, 0.15), 8);
        write(`p. ${e.page} · ${e.color}`, italic, 9, rgb(0.45, 0.45, 0.45), 8);
        for (const n of e.note ?? []) write(`Note: ${n}`, font, 10, rgb(0.25, 0.3, 0.45), 16);
      } else if (e.kind === "note") {
        write(`Note (p. ${e.page}): ${e.text}`, font, 10, rgb(0.25, 0.3, 0.45), 8);
      } else {
        write(`Bookmark (p. ${e.page}): ${e.text}`, font, 10, rgb(0.45, 0.3, 0.2), 8);
      }
      y -= 6;
    }
  }
  return Buffer.from(await doc.save());
}

const COLOR_RGB: Record<string, [number, number, number]> = {
  YELLOW: [1, 0.86, 0.2],
  GREEN: [0.45, 0.85, 0.45],
  BLUE: [0.4, 0.7, 1],
  PINK: [1, 0.5, 0.75],
  ORANGE: [1, 0.65, 0.3],
  PURPLE: [0.7, 0.5, 1],
};

/** A copy of the original PDF with highlights drawn in. The stored original is never modified. */
export async function annotatedCopy(
  original: Uint8Array,
  highlights: { pageNumber: number; highlightColor: string; positionData: unknown }[],
) {
  const doc = await PDFDocument.load(original, { ignoreEncryption: false, updateMetadata: false });
  const pages = doc.getPages();
  for (const h of highlights) {
    const page = pages[h.pageNumber - 1];
    if (!page) continue;
    const box = page.getCropBox();
    const pos = h.positionData as { rects?: { x: number; y: number; w: number; h: number }[] };
    const [r, g, b] = COLOR_RGB[h.highlightColor] ?? COLOR_RGB.YELLOW;
    // Stored rects are relative to the page as displayed (incl. its /Rotate); map back to PDF space.
    const intrinsic = normalizeRotation(page.getRotation().angle);
    for (const shown of pos.rects ?? []) {
      const rect = unrotateRect(shown, intrinsic);
      page.drawRectangle({
        x: box.x + rect.x * box.width,
        y: box.y + box.height - (rect.y + rect.h) * box.height,
        width: rect.w * box.width,
        height: rect.h * box.height,
        color: rgb(r, g, b),
        opacity: 0.35,
        blendMode: undefined,
      });
    }
  }
  return Buffer.from(await doc.save());
}
