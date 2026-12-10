import { describe, expect, it } from "vitest";
import {
  buildContinuousLayout,
  fitScale,
  mergeLineRects,
  positionFromScroll,
  rotateRect,
  scrollForPosition,
  spreadFor,
  unrotateRect,
  type Rotation,
} from "@/lib/reader/geometry";

describe("rotation", () => {
  const r = { x: 0.1, y: 0.2, w: 0.3, h: 0.05 };
  it.each([0, 90, 180, 270] as Rotation[])("rotate/unrotate round-trips at %i°", (rot) => {
    const back = unrotateRect(rotateRect(r, rot), rot);
    expect(back.x).toBeCloseTo(r.x);
    expect(back.y).toBeCloseTo(r.y);
    expect(back.w).toBeCloseTo(r.w);
    expect(back.h).toBeCloseTo(r.h);
  });
  it("rotates 90° clockwise", () => {
    expect(rotateRect({ x: 0, y: 0, w: 0.5, h: 0.1 }, 90)).toMatchObject({ x: 0.9, y: 0, w: expect.closeTo(0.1), h: 0.5 });
  });
});

describe("continuous layout + position", () => {
  const sizes = Array.from({ length: 350 }, () => [612, 792] as [number, number]);

  it("restores the same position at different zoom levels and screen sizes", () => {
    const desktop = buildContinuousLayout(sizes, 1.5, 0, 16);
    const st = scrollForPosition(desktop, 124, 0.5, 900);
    const pos = positionFromScroll(desktop, st, 900);
    expect(pos.page).toBe(124);
    expect(pos.offset).toBeCloseTo(0.5, 4);

    const phone = buildContinuousLayout(sizes, 0.55, 0, 8);
    const st2 = scrollForPosition(phone, pos.page, pos.offset, 700);
    const pos2 = positionFromScroll(phone, st2, 700);
    expect(pos2.page).toBe(124);
    expect(pos2.offset).toBeCloseTo(0.5, 4);
  });

  it("handles mixed page sizes and the first page", () => {
    const mixed: [number, number][] = [[612, 792], [792, 612], [612, 1008]];
    const l = buildContinuousLayout(mixed, 1, 90, 10);
    expect(l.widths[0]).toBe(792);
    expect(positionFromScroll(l, 0, 800).page).toBe(1);
    const st = scrollForPosition(l, 3, 0.25, 800);
    expect(positionFromScroll(l, st, 800)).toMatchObject({ page: 3 });
  });
});

describe("page-edge rounding", () => {
  it("a position at the very top of a page survives sub-pixel scroll rounding", () => {
    const l = buildContinuousLayout(Array.from({ length: 50 }, () => [612, 792] as [number, number]), 1.37, 0, 16);
    const st = scrollForPosition(l, 33, 0, 777);
    for (const rounded of [st, Math.floor(st), st - 0.6, Math.ceil(st)]) {
      expect(positionFromScroll(l, rounded, 777).page).toBe(33);
    }
  });
});

describe("fitScale", () => {
  it("fits width and page", () => {
    const sizes: [number, number][] = [[600, 800]];
    expect(fitScale({ pageSizes: sizes, rotation: 0, containerWidth: 1248, containerHeight: 900, maxWidth: 5000, fit: "width" })).toBeCloseTo(2);
    expect(fitScale({ pageSizes: sizes, rotation: 0, containerWidth: 1248, containerHeight: 848, maxWidth: 5000, fit: "page" })).toBeCloseTo(1);
  });
});

describe("spreads", () => {
  it("pairs pages after the cover", () => {
    expect(spreadFor(1, 10)).toEqual([1]);
    expect(spreadFor(2, 10)).toEqual([2, 3]);
    expect(spreadFor(3, 10)).toEqual([2, 3]);
    expect(spreadFor(10, 10)).toEqual([10]);
  });
});

describe("mergeLineRects", () => {
  it("merges adjacent glyph boxes on a line and keeps separate lines", () => {
    const merged = mergeLineRects([
      { x: 0.1, y: 0.1, w: 0.1, h: 0.02 },
      { x: 0.2, y: 0.1, w: 0.1, h: 0.02 },
      { x: 0.1, y: 0.14, w: 0.3, h: 0.02 },
    ]);
    expect(merged).toHaveLength(2);
    expect(merged[0].w).toBeCloseTo(0.2);
  });
});
