import { z } from "zod";

/**
 * Reader preferences. "Fixed layout" settings apply to the original PDF pages;
 * "reflow" settings only apply to reflowable text mode.
 */
export const preferencesSchema = z.object({
  // General / theme
  theme: z.enum(["system", "light", "dark", "sepia", "paper", "contrast"]).default("system"),
  defaultReadingMode: z.enum(["continuous", "single", "double", "horizontal", "reflow"]).default("continuous"),
  // Fixed layout (PDF)
  defaultZoomLevel: z.number().min(0.25).max(5).default(1),
  fitMode: z.enum(["width", "page", "custom"]).default("width"),
  pageSpacing: z.number().int().min(0).max(64).default(16),
  readerWidth: z.number().int().min(480).max(2400).default(960),
  brightness: z.number().min(0.4).max(1).default(1),
  pageBackground: z.enum(["original", "theme"]).default("theme"),
  pageTransition: z.enum(["slide", "fade", "curl", "none"]).default("slide"),
  scrollDirection: z.enum(["vertical", "horizontal"]).default("vertical"),
  toolbarAutoHide: z.boolean().default(true),
  // Reflow (text) mode
  fontFamily: z.enum(["serif", "sans", "dyslexic", "mono"]).default("serif"),
  fontSize: z.number().int().min(12).max(40).default(19),
  lineHeight: z.number().min(1).max(2.5).default(1.65),
  paragraphSpacing: z.number().min(0).max(3).default(1),
  textAlign: z.enum(["left", "justify"]).default("left"),
  margins: z.number().int().min(0).max(160).default(32),
  // Activity tracking
  idleTimeoutSeconds: z.number().int().min(30).max(1800).default(120),
});

export type Preferences = z.infer<typeof preferencesSchema>;
export const DEFAULT_PREFERENCES: Preferences = preferencesSchema.parse({});
export const preferencesPatchSchema = preferencesSchema.partial();
