import { trackingWindowForDate } from "../lib/trackingWindow.js";
import { trackingBreaks } from "../db/schema.js";
import { eq, and, gte, isNotNull, desc } from "drizzle-orm";
import { db } from "../db/index.js";
import { weights, logs, foods, nutritionDayStatuses } from "../db/schema.js";
import { scaleNutrition } from "../engine/nutrition.js";
import { computeTrend, addDaysToDateString } from "../engine/trendWeight.js";
import { householdDateString } from "../lib/householdDate.js";

// Shared by coach.ts's performCheckin() and programs.ts's program-generation
// routes — both need "the current trend weight" for a user.
export async function currentTrendKg(userId: string): Promise<number | null> {
  const weighIns = await db.select().from(weights).where(eq(weights.userId, userId)).orderBy(weights.date);
  if (weighIns.length === 0) return null;
  const trend = computeTrend(weighIns.map((w) => ({ date: w.date, weightKg: w.weightKg })));
  return trend[trend.length - 1].trendKg;
}

// Goals created before percentage-based rate persistence have a null percent
// and deliberately retain their historical fixed-kg behavior. New goals use
// this resolver everywhere calorie targets are generated.
export function goalRateKgPerWeek(goal: { targetRateKgPerWeek: number; targetRatePercentPerWeek: number | null }, trendWeightKg: number | null): number {
  return goal.targetRatePercentPerWeek !== null && trendWeightKg !== null
    ? (goal.targetRatePercentPerWeek / 100) * trendWeightKg
    : goal.targetRateKgPerWeek;
}

// Most recent non-null body fat % on file — not a trend/EWMA like weight,
// since entries are occasional (Navy tape/calipers/BIA), not daily. Carries
// forward as-is until the next reading.
export async function mostRecentBodyFatPercent(userId: string): Promise<number | null> {
  const [row] = await db
    .select()
    .from(weights)
    .where(and(eq(weights.userId, userId), isNotNull(weights.bodyFatPercent)))
    .orderBy(desc(weights.date))
    .limit(1);
  return row?.bodyFatPercent ?? null;
}

// programs.shiftedHighDays storage format — shared by programs.ts (writes on
// create) and coach.ts's performCheckin() (reads to preserve the choice
// across a check-in's program regeneration).
export function shiftedHighDaysJson(days: number[] | undefined): string | null {
  return days && days.length > 0 ? JSON.stringify(days) : null;
}

export function parseShiftedHighDays(json: string | null): number[] | undefined {
  if (!json) return undefined;
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

// Every program row crossing the API boundary gets shiftedHighDays parsed
// from its raw JSON-string column into a real array (or null) — the
// frontend works with number[] | null, not a string it'd have to parse
// itself. Used by both programs.ts's routes and coach.ts's /coach/status.
export function serializeProgram<T extends { shiftedHighDays: string | null; startedAt: string; endedAt: string | null }>(
  p: T
): Omit<T, "shiftedHighDays"> & { shiftedHighDays: number[] | null; startedDate: string; endedDate: string | null } {
  return {
    ...p,
    shiftedHighDays: parseShiftedHighDays(p.shiftedHighDays) ?? null,
    startedDate: householdDateString(new Date(p.startedAt)),
    endedDate: p.endedAt === null ? null : householdDateString(new Date(p.endedAt)),
  };
}

// UTC timestamps can fall on the previous date in the household timezone.
// Goal duration and target resolution need the household calendar date, so
// expose it once at the API boundary instead of slicing timestamps in clients.
export function serializeGoal<T extends { startedAt: string; endedAt: string | null }>(
  goal: T
): T & { startedDate: string; endedDate: string | null } {
  return {
    ...goal,
    startedDate: householdDateString(new Date(goal.startedAt)),
    endedDate: goal.endedAt === null ? null : householdDateString(new Date(goal.endedAt)),
  };
}

const CALORIE_LOOKBACK_DAYS = 28; // window for adaptive TDEE (needs 21 days of overlap; pad a bit for logging gaps)

// Today's logging is still in progress, so its running total is not a day's
// intake — it's whatever has been eaten so far. Nothing downstream can tell
// the difference: estimateAdaptiveTdee() counts it toward coverage and averages
// it in like any other day (found 2026-08-17 with 204 kcal logged by mid
// morning). trimmedMean() usually discards it as the window's low value, which
// is worse than it sounds — the trim is then spent on a partial day instead of
// the real outlier it exists to remove — and fluxKcal is untrimmed by design,
// so the same 204 more than doubled the Flux Range band (251 -> 584 kcal)
// purely because the day wasn't over yet.
//
// Dropped everywhere the TDEE engine reads, not patched at one call site: the
// same numbers feed the estimate, the coverage gates, the expenditure chart
// and the check-in narrative, and they have to agree. Cost is at most one day
// of a 21-day window, and only for a check-in run late enough that today was
// already complete.
function excludeToday<T extends { date: string }>(rows: T[], today: string): T[] {
  return rows.filter((row) => row.date < today);
}

// The raw weigh-in + windowed daily-calorie inputs estimateAdaptiveTdee()
// needs — shared by performCheckin() (an actual check-in) and the New
// Program wizard's Coached generation (which estimates TDEE the exact same
// way, just doesn't persist a checkins row for it).
export async function gatherAdaptiveTdeeInputs(userId: string) {
  const breaks = await db.select().from(trackingBreaks).where(eq(trackingBreaks.userId, userId));
  const tracking = trackingWindowForDate(breaks, householdDateString());
  const weighIns = await db.select().from(weights).where(eq(weights.userId, userId)).orderBy(weights.date);

  const today = householdDateString();
  const cutoff = addDaysToDateString(today, -CALORIE_LOOKBACK_DAYS);
  const logRows = await db
    .select({ log: logs, food: foods })
    .from(logs)
    .innerJoin(foods, eq(logs.foodId, foods.id))
    .where(and(eq(logs.userId, userId), gte(logs.date, cutoff)));

  const incompleteDates = new Set(
    (await db
      .select({ date: nutritionDayStatuses.date })
      .from(nutritionDayStatuses)
      .where(and(eq(nutritionDayStatuses.userId, userId), eq(nutritionDayStatuses.incomplete, true), gte(nutritionDayStatuses.date, cutoff))))
      .map((row) => row.date)
  );

  const caloriesByDate = new Map<string, number>();
  // Protein rides along on this same scan purely so the check-in narrative can
  // talk about it — nothing in the TDEE engine reads it. Summed over the
  // identical rows and exclusions as calories, so a day that counts for one
  // counts for the other.
  const proteinByDate = new Map<string, number>();
  for (const { log, food } of logRows) {
    if (incompleteDates.has(log.date) || trackingWindowForDate(breaks, log.date).paused) continue;
    const scaled = scaleNutrition(food, log.quantityGrams);
    caloriesByDate.set(log.date, (caloriesByDate.get(log.date) ?? 0) + scaled.calories);
    proteinByDate.set(log.date, (proteinByDate.get(log.date) ?? 0) + scaled.protein);
  }
  const dailyCalories = excludeToday(
    [...caloriesByDate.entries()].map(([date, calories]) => ({ date, calories })),
    today
  );
  const dailyProtein = excludeToday([...proteinByDate.entries()].map(([date, protein]) => ({ date, protein })), today);

  return {
    weighIns: weighIns.map((w) => ({ date: w.date, weightKg: w.weightKg })),
    dailyCalories,
    dailyProtein,
    trackingStartDate: tracking.startDate,
    trackingPaused: tracking.paused,
  };
}

// Same shape as gatherAdaptiveTdeeInputs, but for GET /api/coach/expenditure-daily's
// day-by-day backfill instead of a single "as of today" estimate: dailyCalories
// needs to reach back CALORIE_LOOKBACK_DAYS before the *start* of the requested
// window (not just before today), so estimateAdaptiveTdee's trailing window is
// fully populated even on the very first requested day.
export async function gatherDailyTdeeSeriesInputs(userId: string, days: number) {
  const breaks = await db.select().from(trackingBreaks).where(eq(trackingBreaks.userId, userId));
  const weighIns = await db.select().from(weights).where(eq(weights.userId, userId)).orderBy(weights.date);

  const today = householdDateString();
  const cutoff = addDaysToDateString(today, -(days + CALORIE_LOOKBACK_DAYS));
  const logRows = await db
    .select({ log: logs, food: foods })
    .from(logs)
    .innerJoin(foods, eq(logs.foodId, foods.id))
    .where(and(eq(logs.userId, userId), gte(logs.date, cutoff)));

  const incompleteDates = new Set(
    (await db
      .select({ date: nutritionDayStatuses.date })
      .from(nutritionDayStatuses)
      .where(and(eq(nutritionDayStatuses.userId, userId), eq(nutritionDayStatuses.incomplete, true), gte(nutritionDayStatuses.date, cutoff))))
      .map((row) => row.date)
  );

  const caloriesByDate = new Map<string, number>();
  for (const { log, food } of logRows) {
    if (incompleteDates.has(log.date) || trackingWindowForDate(breaks, log.date).paused) continue;
    const calories = scaleNutrition(food, log.quantityGrams).calories;
    caloriesByDate.set(log.date, (caloriesByDate.get(log.date) ?? 0) + calories);
  }
  // Same partial-day exclusion as gatherAdaptiveTdeeInputs above. It matters
  // here for one point specifically — the chart's newest — but that is the one
  // the Expenditure headline reads from, and it would have drifted downward
  // through each morning and recovered by evening.
  const dailyCalories = excludeToday(
    [...caloriesByDate.entries()].map(([date, calories]) => ({ date, calories })),
    today
  );

  return {
    weighIns: weighIns.map((w) => ({ date: w.date, weightKg: w.weightKg })),
    dailyCalories,
    breaks,
  };
}
