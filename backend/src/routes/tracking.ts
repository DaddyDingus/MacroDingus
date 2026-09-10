import type { FastifyInstance } from "fastify";
import { and, desc, eq, isNull } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "../db/index.js";
import { checkins, goals, profiles, programDays, programs, trackingBreaks, weights } from "../db/schema.js";
import { householdDateString } from "../lib/householdDate.js";
import { computeTrend, KCAL_PER_KG } from "../engine/trendWeight.js";
import { goalRateKgPerWeek, serializeGoal, serializeProgram } from "./shared.js";

const resumeInput = z.object({
  goalChoice: z.enum(["continue", "new"]),
  startingCalories: z.number().min(1).max(20000).optional(),
});

export function registerTrackingRoutes(app: FastifyInstance) {
  app.addHook("preHandler", async (req, reply) => {
    if (!req.userId || !["POST", "PATCH"].includes(req.method) || !/^\/api\/(goals|programs|event-plans|adjustments)(?:\/|$)/.test(req.url.split("?")[0])) return;
    const profile = db.select().from(profiles).where(eq(profiles.userId, req.userId)).get();
    if (profile?.trackingMode === "weight_only") return reply.code(409).send({ error: "Resume calorie tracking before changing your nutrition plan." });
  });
  app.get("/api/tracking", async (req) => {
    const userId = req.userId!;
    const periods = db.select().from(trackingBreaks).where(eq(trackingBreaks.userId, userId)).orderBy(desc(trackingBreaks.createdAt)).all();
    const current = periods.find((p) => p.resumedDate === null);
    const goal = current?.goalId ? db.select().from(goals).where(and(eq(goals.id, current.goalId), eq(goals.userId, userId))).get() : null;
    const program = current?.programId ? db.select().from(programs).where(and(eq(programs.id, current.programId), eq(programs.userId, userId))).get() : null;
    const days = program ? db.select().from(programDays).where(eq(programDays.programId, program.id)).orderBy(programDays.dayOfWeek).all() : [];
    const lastCheckin = db.select().from(checkins).where(eq(checkins.userId, userId)).orderBy(desc(checkins.date)).get();
    return { periods, savedGoal: goal ? serializeGoal(goal) : null, savedProgram: program ? { ...serializeProgram(program), days } : null, lastCheckin: lastCheckin ?? null };
  });

  app.post("/api/tracking/pause", async (req, reply) => {
    const userId = req.userId!;
    const result = db.transaction((tx) => {
      const profile = tx.select().from(profiles).where(eq(profiles.userId, userId)).get();
      if (!profile) return { error: "Set up your profile first." };
      if (profile.trackingMode === "weight_only") return { ok: true };
      const now = new Date().toISOString();
      const goal = tx.select().from(goals).where(and(eq(goals.userId, userId), isNull(goals.endedAt))).get();
      const program = tx.select().from(programs).where(and(eq(programs.userId, userId), isNull(programs.endedAt))).get();
      tx.insert(trackingBreaks).values({ id: randomUUID(), userId, startedDate: householdDateString(), goalId: goal?.id, programId: program?.id, createdAt: now }).run();
      tx.update(goals).set({ endedAt: now }).where(and(eq(goals.userId, userId), isNull(goals.endedAt))).run();
      tx.update(programs).set({ endedAt: now }).where(and(eq(programs.userId, userId), isNull(programs.endedAt))).run();
      tx.update(profiles).set({ trackingMode: "weight_only", updatedAt: now }).where(eq(profiles.userId, userId)).run();
      return { ok: true };
    });
    return "error" in result ? reply.code(400).send(result) : result;
  });

  app.post("/api/tracking/resume", async (req, reply) => {
    const parsed = resumeInput.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "Choose how to resume and a valid starting calorie target." });
    const userId = req.userId!;
    const result = db.transaction((tx) => {
      const profile = tx.select().from(profiles).where(eq(profiles.userId, userId)).get();
      const period = tx.select().from(trackingBreaks).where(and(eq(trackingBreaks.userId, userId), isNull(trackingBreaks.resumedDate))).get();
      if (!profile || profile.trackingMode !== "weight_only" || !period) return { error: "Calorie tracking is already active. Refresh to see your current mode." };
      const today = householdDateString();
      const now = new Date().toISOString();
      const weighIns = tx.select().from(weights).where(eq(weights.userId, userId)).orderBy(weights.date).all();
      const trend = computeTrend(weighIns);
      const trendKg = trend.at(-1)?.trendKg ?? null;
      let goalId: string | null = null;
      if (parsed.data.goalChoice === "continue") {
        const goal = period.goalId ? tx.select().from(goals).where(and(eq(goals.id, period.goalId), eq(goals.userId, userId))).get() : null;
        if (!goal) return { error: "Your saved goal is no longer available. Choose a new goal." };
        if (trendKg === null) return { error: "Log a weight before resuming your saved goal." };
        if (goal.goalWeightKg !== null && ((goal.goalType === "cut" && goal.goalWeightKg >= trendKg) || (goal.goalType === "bulk" && goal.goalWeightKg <= trendKg))) {
          return { error: "Your weight has passed the saved target. Choose a new goal for this tracking period." };
        }
        const program = period.programId ? tx.select().from(programs).where(and(eq(programs.id, period.programId), eq(programs.userId, userId))).get() : null;
        const days = program ? tx.select().from(programDays).where(eq(programDays.programId, program.id)).all() : [];
        if (program && (days.length !== 7 || parsed.data.startingCalories === undefined)) return { error: "Review your starting calorie target before continuing." };
        goalId = randomUUID();
        tx.insert(goals).values({ ...goal, id: goalId, startWeightKg: trendKg, startedAt: now, endedAt: null, createdAt: now }).run();
        if (program && days.length === 7) {
          const average = days.reduce((sum, day) => sum + day.targetCalories, 0) / 7;
          const startingCalories = parsed.data.startingCalories!;
          const factor = average > 0 ? startingCalories / average : 1;
          const programId = randomUUID();
          tx.insert(programs).values({ ...program, id: programId, goalId, startedAt: now, endedAt: null, createdAt: now,
            initialTdeeOverrideKcal: startingCalories - goalRateKgPerWeek(goal, trendKg) * KCAL_PER_KG / 7,
          }).run();
          // Preserve the saved weekday distribution and macro proportions.
          // Fresh adaptive check-ins can subsequently update coached programs.
          for (const day of days) tx.insert(programDays).values({ ...day, id: randomUUID(), programId,
            targetCalories: average > 0 ? Math.round(day.targetCalories * factor) : startingCalories,
            targetProteinG: Math.round(day.targetProteinG * factor * 10) / 10,
            targetCarbsG: Math.round(day.targetCarbsG * factor * 10) / 10,
            targetFatG: Math.round(day.targetFatG * factor * 10) / 10,
          }).run();
        }
      }
      tx.update(trackingBreaks).set({ resumedDate: today }).where(eq(trackingBreaks.id, period.id)).run();
      tx.update(profiles).set({ trackingMode: "calories", trackingStartedDate: today, trackingStartTrendKg: trendKg, checkinIgnoredForDate: null, updatedAt: now }).where(eq(profiles.userId, userId)).run();
      return { ok: true, goalId };
    });
    return "error" in result ? reply.code(409).send(result) : result;
  });
}
