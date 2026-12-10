"use client";
import type * as PdfjsLib from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";

export type { PDFDocumentProxy };

let lib: Promise<typeof PdfjsLib> | null = null;

/** Lazily loads pdf.js in the browser and points it at our self-hosted worker. */
export function getPdfjs() {
  lib ??= import("pdfjs-dist").then((m) => {
    m.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
    return m;
  });
  return lib;
}

const assetOptions = {
  cMapUrl: "/pdfjs/cmaps/",
  cMapPacked: true,
  standardFontDataUrl: "/pdfjs/standard_fonts/",
  wasmUrl: "/pdfjs/wasm/",
  iccUrl: "/pdfjs/iccs/",
};

/**
 * Opens a PDF either from bytes (offline copy) or from a signed URL using HTTP
 * range requests — pdf.js fetches only the chunks needed for visible pages, so
 * a 1,000-page book opens quickly without downloading the whole file first.
 */
export async function openDocument(source: { url: string } | { data: Uint8Array }) {
  const pdfjs = await getPdfjs();
  const task = pdfjs.getDocument({
    ...assetOptions,
    ...("url" in source
      ? { url: source.url, rangeChunkSize: 256 * 1024, disableAutoFetch: true, disableStream: true, withCredentials: false }
      : { data: source.data }),
    enableXfa: false,
  });
  return { task, doc: await task.promise };
}

export const HIGHLIGHT_STYLES: Record<string, { bg: string; swatch: string; label: string }> = {
  YELLOW: { bg: "rgba(250, 204, 21, 0.42)", swatch: "#facc15", label: "Yellow" },
  GREEN: { bg: "rgba(74, 222, 128, 0.40)", swatch: "#4ade80", label: "Green" },
  BLUE: { bg: "rgba(96, 165, 250, 0.40)", swatch: "#60a5fa", label: "Blue" },
  PINK: { bg: "rgba(244, 114, 182, 0.40)", swatch: "#f472b6", label: "Pink" },
  ORANGE: { bg: "rgba(251, 146, 60, 0.42)", swatch: "#fb923c", label: "Orange" },
  PURPLE: { bg: "rgba(167, 139, 250, 0.42)", swatch: "#a78bfa", label: "Purple" },
};
