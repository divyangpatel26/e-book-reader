// Renders public/icons/icon.svg to the PNG sizes the PWA manifest needs.
import { readFile, writeFile } from "node:fs/promises";
import { createCanvas, loadImage } from "@napi-rs/canvas";
const svg = await readFile("public/icons/icon.svg");
const img = await loadImage(svg);
for (const size of [192, 512]) {
  const c = createCanvas(size, size);
  c.getContext("2d").drawImage(img, 0, 0, size, size);
  await writeFile(`public/icons/icon-${size}.png`, c.toBuffer("image/png"));
  // maskable: add safe-zone padding
  const m = createCanvas(size, size);
  const ctx = m.getContext("2d");
  ctx.fillStyle = "#7a2e22";
  ctx.fillRect(0, 0, size, size);
  const pad = size * 0.1;
  ctx.drawImage(img, pad, pad, size - pad * 2, size - pad * 2);
  await writeFile(`public/icons/maskable-${size}.png`, m.toBuffer("image/png"));
}
console.log("icons written");
