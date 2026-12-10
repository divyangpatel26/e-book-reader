import { ok, parseJson, route } from "@/lib/api";
import { db } from "@/lib/db";
import { DEFAULT_PREFERENCES, preferencesPatchSchema, preferencesSchema, type Preferences } from "@/lib/preferences";

type Row = {
  theme: string;
  defaultReadingMode: string;
  fontSize: number;
  defaultZoomLevel: number;
  pageSpacing: number;
  settings: unknown;
  updatedAt: Date;
};

function toPrefs(row: Row | null): Preferences & { updatedAt: Date | null } {
  if (!row) return { ...DEFAULT_PREFERENCES, updatedAt: null };
  const merged = {
    ...DEFAULT_PREFERENCES,
    ...((row.settings as object) ?? {}),
    theme: row.theme,
    defaultReadingMode: row.defaultReadingMode,
    fontSize: row.fontSize,
    defaultZoomLevel: row.defaultZoomLevel,
    pageSpacing: row.pageSpacing,
  };
  const parsed = preferencesSchema.safeParse(merged);
  return { ...(parsed.success ? parsed.data : DEFAULT_PREFERENCES), updatedAt: row.updatedAt };
}

export const GET = route(async (_req, { user }) => {
  const row = await db.readingPreferences.findUnique({ where: { userId: user.id } });
  return ok(toPrefs(row));
});

export const PATCH = route(async (req, { user }) => {
  const patch = await parseJson(req, preferencesPatchSchema);
  const current = toPrefs(await db.readingPreferences.findUnique({ where: { userId: user.id } }));
  const { updatedAt: _u, ...currentPrefs } = current;
  const next = preferencesSchema.parse({ ...currentPrefs, ...patch });
  const { theme, defaultReadingMode, fontSize, defaultZoomLevel, pageSpacing, ...settings } = next;
  const cols = { theme, defaultReadingMode, fontSize, defaultZoomLevel, pageSpacing, settings };
  const row = await db.readingPreferences.upsert({
    where: { userId: user.id },
    create: { userId: user.id, ...cols },
    update: cols,
  });
  return ok(toPrefs(row));
});
