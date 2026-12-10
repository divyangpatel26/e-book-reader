// Copies the pdf.js worker, character maps, standard fonts and wasm decoders
// into public/pdfjs so the browser reader can load them from our own origin
// (required by the CSP and for offline use). Runs automatically before dev/build.
import { cp, mkdir, rm } from "node:fs/promises";

const src = "node_modules/pdfjs-dist";
const dest = "public/pdfjs";
await rm(dest, { recursive: true, force: true });
await mkdir(dest, { recursive: true });
await cp(`${src}/build/pdf.worker.min.mjs`, `${dest}/pdf.worker.min.mjs`);
for (const dir of ["cmaps", "standard_fonts", "wasm", "iccs"]) {
  await cp(`${src}/${dir}`, `${dest}/${dir}`, { recursive: true });
}
console.log("pdf.js assets copied to public/pdfjs");
