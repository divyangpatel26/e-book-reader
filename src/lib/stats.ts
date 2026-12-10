/** Pure statistics helpers (unit tested). Dates are "YYYY-MM-DD" strings in the user's timezone. */

export function dayKey(d: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export function addDays(key: string, n: number) {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Current streak: consecutive days with reading activity ending today — or
 * yesterday, so a streak isn't "broken" before the user has had a chance to read today.
 */
export function computeStreak(activeDays: Set<string>, today: string) {
  let cursor = activeDays.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (activeDays.has(cursor)) {
    streak++;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

export function longestStreak(activeDays: Set<string>) {
  const sorted = [...activeDays].sort();
  let best = 0, run = 0;
  let prev: string | null = null;
  for (const d of sorted) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  return best;
}

export function fillDays(map: Map<string, number>, endKey: string, days: number) {
  const out: { date: string; value: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const k = addDays(endKey, -i);
    out.push({ date: k, value: map.get(k) ?? 0 });
  }
  return out;
}

export function isValidTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** ISO week start (Monday) for a day key. */
export function weekStart(key: string) {
  const d = new Date(`${key}T12:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  return addDays(key, -dow);
}
