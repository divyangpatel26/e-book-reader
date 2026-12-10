#!/usr/bin/env node
/**
 * Generates samples/folio-sample-book.pdf — an original, CC0 (public-domain)
 * multi-chapter book with an embedded outline (table of contents), selectable
 * text and a few drawn figures. Used for manual testing and Playwright e2e.
 *
 *   node scripts/generate-sample-pdf.mjs [pages=120] [out=samples/folio-sample-book.pdf]
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { PDFDocument, PDFName, PDFNumber, PDFString, StandardFonts, rgb } from "pdf-lib";

const totalPages = Number(process.argv[2] ?? 120);
const out = process.argv[3] ?? "samples/folio-sample-book.pdf";

const paragraphs = [
  "The lighthouse keeper kept a ledger of every ship that passed the point, and over forty winters the ledger grew into a library of its own. Each entry recorded a name, a heading, and the weather, and in the margins he wrote what he guessed about the people aboard.",
  "Reading, he liked to say, is a way of keeping a light on for someone you will never meet. The words wait in the dark until a reader arrives, and then for a while two minds share the same small room.",
  "In spring the gulls returned before the fishing boats did. He counted them from the gallery rail, losing track somewhere past two hundred, and wrote the number down anyway because an honest estimate is better than no record at all.",
  "The village below changed slowly. A bakery became a post office, the post office became a bookshop, and the bookshop stayed a bookshop for longer than anyone expected, as if the town had decided that this, at least, was worth keeping.",
  "There is a particular silence that belongs to libraries and lighthouses alike: not the absence of sound but the presence of attention. The clock ticks, the lamp turns, and somewhere a page is being read for the first time.",
  "When the storms came he did not sleep. He trimmed the wick, wound the clockwork, and read aloud to the empty tower so that his own voice would keep him company until the sea calmed and the horizon came back.",
];

const chapterTitles = [
  "The Ledger", "Gulls in Spring", "The Bookshop", "A Night of Weather", "Clockwork",
  "Letters from the Mainland", "The Long Winter", "Visitors", "The Keeper's Daughter", "Charts and Soundings",
  "A Lamp Relit", "What the Tide Left", "The Last Entry", "Afterword",
];

const doc = await PDFDocument.create();
doc.setTitle("The Keeper's Ledger — Folio Sample Book");
doc.setAuthor("Folio Sample Press");
doc.setSubject("An original public-domain (CC0) sample book for testing the Folio reader.");
doc.setLanguage("en");
doc.setCreator("Folio sample generator");

const serif = await doc.embedFont(StandardFonts.TimesRoman);
const serifBold = await doc.embedFont(StandardFonts.TimesRomanBold);
const serifItalic = await doc.embedFont(StandardFonts.TimesRomanItalic);
const W = 432, H = 648; // 6x9in trade paperback
const margin = 54;

function wrap(text, font, size, width) {
  const words = text.split(/\s+/);
  const lines = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) > width) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

const chapterStarts = [];
const pagesPerChapter = Math.max(2, Math.floor((totalPages - 2) / chapterTitles.length));

// Cover page
{
  const p = doc.addPage([W, H]);
  p.drawRectangle({ x: 0, y: 0, width: W, height: H, color: rgb(0.16, 0.22, 0.3) });
  p.drawCircle({ x: W / 2, y: H * 0.62, size: 70, color: rgb(0.96, 0.78, 0.38) });
  p.drawRectangle({ x: W / 2 - 14, y: H * 0.2, width: 28, height: H * 0.36, color: rgb(0.95, 0.93, 0.88) });
  p.drawText("The Keeper's Ledger", { x: margin, y: H * 0.14, size: 30, font: serifBold, color: rgb(0.98, 0.96, 0.9) });
  p.drawText("Folio Sample Press · CC0 Public Domain", { x: margin, y: H * 0.09, size: 11, font: serifItalic, color: rgb(0.85, 0.85, 0.8) });
}

// Contents page
const contentsPage = doc.addPage([W, H]);

let pageNo = 3;
for (let c = 0; c < chapterTitles.length && pageNo <= totalPages; c++) {
  const remaining = chapterTitles.length - c;
  const count = c === chapterTitles.length - 1 ? Math.max(1, totalPages - pageNo + 1) : Math.min(pagesPerChapter, totalPages - pageNo + 1 - (remaining - 1));
  chapterStarts.push({ title: `Chapter ${c + 1}: ${chapterTitles[c]}`, index: doc.getPageCount() });
  for (let i = 0; i < count; i++, pageNo++) {
    const p = doc.addPage([W, H]);
    let y = H - margin;
    if (i === 0) {
      p.drawText(`Chapter ${c + 1}`, { x: margin, y: y - 10, size: 12, font: serifItalic, color: rgb(0.45, 0.3, 0.2) });
      p.drawText(chapterTitles[c], { x: margin, y: y - 40, size: 24, font: serifBold });
      y -= 80;
    }
    if (i === 1 && c % 3 === 0) {
      // A simple figure: bar chart of "ships per decade"
      const bars = [3, 7, 5, 9, 6, 4];
      p.drawText(`Figure ${c + 1}.1 — Ships recorded per decade`, { x: margin, y: y - 12, size: 10, font: serifItalic });
      bars.forEach((b, k) => p.drawRectangle({ x: margin + k * 50, y: y - 140, width: 32, height: b * 12, color: rgb(0.3, 0.45, 0.6) }));
      y -= 160;
    }
    let k = (c * 7 + i * 3) % paragraphs.length;
    while (y > margin + 40) {
      const lines = wrap(`${paragraphs[k]}`, serif, 11.5, W - margin * 2);
      if (y - lines.length * 16 < margin + 30) break;
      for (const line of lines) {
        p.drawText(line, { x: margin, y, size: 11.5, font: serif, lineHeight: 16 });
        y -= 16;
      }
      y -= 10;
      k = (k + 1) % paragraphs.length;
    }
    p.drawText(String(doc.getPageCount()), { x: W / 2 - 6, y: margin / 2, size: 9, font: serif, color: rgb(0.4, 0.4, 0.4) });
  }
}

// Fill the contents page
contentsPage.drawText("Contents", { x: margin, y: H - margin - 20, size: 22, font: serifBold });
chapterStarts.forEach((ch, i) => {
  const y = H - margin - 60 - i * 22;
  contentsPage.drawText(ch.title, { x: margin, y, size: 12, font: serif });
  contentsPage.drawText(String(ch.index + 1), { x: W - margin - 20, y, size: 12, font: serif });
});

// Embedded outline (table of contents) so the processing pipeline can extract it.
const pages = doc.getPages();
const outlinesRef = doc.context.nextRef();
const itemRefs = chapterStarts.map(() => doc.context.nextRef());
chapterStarts.forEach((ch, i) => {
  const dict = doc.context.obj({});
  dict.set(PDFName.of("Title"), PDFString.of(ch.title));
  dict.set(PDFName.of("Parent"), outlinesRef);
  if (i > 0) dict.set(PDFName.of("Prev"), itemRefs[i - 1]);
  if (i < itemRefs.length - 1) dict.set(PDFName.of("Next"), itemRefs[i + 1]);
  dict.set(PDFName.of("Dest"), doc.context.obj([pages[ch.index].ref, PDFName.of("Fit")]));
  doc.context.assign(itemRefs[i], dict);
});
const outlines = doc.context.obj({});
outlines.set(PDFName.of("Type"), PDFName.of("Outlines"));
outlines.set(PDFName.of("First"), itemRefs[0]);
outlines.set(PDFName.of("Last"), itemRefs[itemRefs.length - 1]);
outlines.set(PDFName.of("Count"), PDFNumber.of(itemRefs.length));
doc.context.assign(outlinesRef, outlines);
doc.catalog.set(PDFName.of("Outlines"), outlinesRef);

await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, await doc.save());
console.log(`Wrote ${out} (${doc.getPageCount()} pages, ${chapterStarts.length} chapters)`);
