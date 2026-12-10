import { z } from "zod";
import { ok, parseJson, parseQuery, route } from "@/lib/api";
import { db } from "@/lib/db";
import { getStatistics } from "@/lib/server/statistics";
import { addDays, isValidTimeZone } from "@/lib/stats";

const GOAL_TYPES = ["DAILY_MINUTES", "DAILY_PAGES", "MONTHLY_BOOKS", "YEARLY_BOOKS"] as const;

/** GET /api/goals?tz= — goals with live progress, completion state and streaks. */
export const GET = route(async (req, { user }) => {
  const { tz: rawTz } = parseQuery(req, z.object({ tz: z.string().max(64).default("UTC") }));
  const tz = isValidTimeZone(rawTz) ? rawTz : "UTC";
  const [goals, stats] = await Promise.all([
    db.readingGoal.findMany({ where: { userId: user.id, status: { not: "ARCHIVED" } }, orderBy: { createdAt: "asc" } }),
    getStatistics(user.id, tz),
  ]);
  const minutesByDay = new Map(stats.heatmap.map((d) => [d.date, d.seconds / 60]));
  const pagesByDay = new Map(stats.daily.map((d) => [d.date, d.pages]));

  const streakFor = (map: Map<string, number>, target: number) => {
    let cursor = (map.get(stats.today) ?? 0) >= target ? stats.today : addDays(stats.today, -1);
    let n = 0;
    while ((map.get(cursor) ?? 0) >= target) {
      n++;
      cursor = addDays(cursor, -1);
    }
    return n;
  };

  return ok(
    goals.map((g) => {
      let current = 0;
      let period = "";
      let streak: number | null = null;
      let history: { date: string; met: boolean }[] = [];
      switch (g.goalType) {
        case "DAILY_MINUTES":
          current = Math.floor(stats.summary.todaySeconds / 60);
          period = "today";
          streak = streakFor(minutesByDay, g.targetValue);
          history = stats.heatmap.slice(-14).map((d) => ({ date: d.date, met: d.seconds / 60 >= g.targetValue }));
          break;
        case "DAILY_PAGES":
          current = stats.summary.todayPages;
          period = "today";
          streak = streakFor(pagesByDay, g.targetValue);
          history = stats.daily.slice(-14).map((d) => ({ date: d.date, met: d.pages >= g.targetValue }));
          break;
        case "MONTHLY_BOOKS":
          current = stats.summary.booksCompletedThisMonth;
          period = "this month";
          break;
        case "YEARLY_BOOKS":
          current = stats.summary.booksCompletedThisYear;
          period = "this year";
          break;
      }
      return {
        ...g,
        current,
        period,
        streak,
        history,
        percentage: Math.min(100, Math.round((current / g.targetValue) * 100)),
        achieved: current >= g.targetValue,
      };
    }),
  );
});

const createSchema = z.object({
  goalType: z.enum(GOAL_TYPES),
  targetValue: z.number().int().min(1).max(100_000),
  endDate: z.string().datetime({ offset: true }).nullish(),
});

export const POST = route(async (req, { user }) => {
  const body = await parseJson(req, createSchema);
  const goal = await db.readingGoal.create({
    data: {
      userId: user.id,
      goalType: body.goalType,
      targetValue: body.targetValue,
      endDate: body.endDate ? new Date(body.endDate) : null,
    },
  });
  return ok(goal, { status: 201 });
});
