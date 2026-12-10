import "server-only";
import { z } from "zod";

export const HIGHLIGHT_COLORS = ["YELLOW", "GREEN", "BLUE", "PINK", "ORANGE", "PURPLE"] as const;

const rect = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0).max(1),
  h: z.number().min(0).max(1),
});

/** Positions are normalized to the unrotated page (0..1), independent of zoom. */
export const positionDataSchema = z.object({
  kind: z.enum(["text", "area"]),
  rects: z.array(rect).min(1).max(200),
});

export const highlightCreateSchema = z.object({
  id: z.string().uuid().optional(),
  pageNumber: z.number().int().min(1),
  highlightedText: z.string().max(10_000).default(""),
  highlightColor: z.enum(HIGHLIGHT_COLORS).default("YELLOW"),
  positionData: positionDataSchema,
  note: z.string().trim().max(10_000).optional(),
});

export const highlightInclude = {
  notes: { orderBy: { createdAt: "asc" as const } },
};
