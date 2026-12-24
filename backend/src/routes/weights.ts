import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { eq, and, gte } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { db } from "../db/index.js";
import { weights, users } from "../db/schema.js";
import { computeDenseTrend, addDaysToDateString } from "../engine/trendWeight.js";
import { householdDateString } from "../lib/householdDate.js";

// Optional integration for a separate app that consumes weight history.
// Matching by account name survives a database rebuild; both configuration
// values are required so a fresh fork never sends weight data anywhere.
const WEIGHT_SYNC_RELAY_URL = process.env.WEIGHT_SYNC_RELAY_URL?.trim() || null;
const WEIGHT_SYNC_USER_NAME = process.env.WEIGHT_SYNC_USER_NAME?.trim() || null;
const WEIGHT_SYNC_RELAY_KEY = (() => {
  const keyFile = process.env.WEIGHT_SYNC_RELAY_KEY_FILE?.trim();
  if (!keyFile) return null;
  try {
    return readFileSync(keyFile, "utf8").trim() || null;
  } catch {
    return null;
  }
})();

export async function pushWeightSync(userId: string) {
  if (!WEIGHT_SYNC_RELAY_URL || !WEIGHT_SYNC_USER_NAME || !WEIGHT_SYNC_RELAY_KEY) return;
  try {
    const [user] = await db.select().from(users).where(eq(users.id, userId));
    if (!user || user.name !== WEIGHT_SYNC_USER_NAME) return;

    const rows = await db.select().from(weights).where(eq(weights.userId, userId)).orderBy(weights.date);
    await fetch(WEIGHT_SYNC_RELAY_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-GymDaddy-Sync-Key": WEIGHT_SYNC_RELAY_KEY,
      },
      body: JSON.stringify({ weights: rows.map((r) => ({ date: r.date, weightKg: r.weightKg })) }),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    // Best-effort: the destination keeps its last successful snapshot.
  }
}

const weightInput = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  weightKg: z.number().positive().max(500),
  bodyFatPercent: z.number().min(3).max(70).nullable().optional(),
});

export function registerWeightRoutes(app: FastifyInstance) {
  // Batch upsert contract for a future Android Health Connect companion.
  // The native shell can read on-device WeightRecords, hand the normalized
  // daily values to the authenticated PWA, and make one same-origin request
  // rather than hundreds of individual mutations. Also useful for other
  // explicitly authorized importers; it does not grant any new auth path.
  app.post("/api/weights/import", async (req, reply) => {
    const parsed = z.object({ weights: z.array(weightInput).min(1).max(3650) }).safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const userId = req.userId!;
    let created = 0;
    let updated = 0;
    for (const item of parsed.data.weights) {
      const [existing] = await db
        .select()
        .from(weights)
        .where(and(eq(weights.userId, userId), eq(weights.date, item.date)));
      if (existing) {
        await db
          .update(weights)
          .set({
            weightKg: item.weightKg,
            ...(item.bodyFatPercent !== undefined ? { bodyFatPercent: item.bodyFatPercent } : {}),
          })
          .where(eq(weights.id, existing.id));
        updated++;
      } else {
        await db.insert(weights).values({
          id: randomUUID(),
          userId,
          date: item.date,
          weightKg: item.weightKg,
          bodyFatPercent: item.bodyFatPercent ?? null,
          createdAt: new Date().toISOString(),
        });
        created++;
      }
    }
    void pushWeightSync(userId);
    return { imported: parsed.data.weights.length, created, updated };
  });

  // Upsert: re-weighing on a day you've already logged corrects that day's
  // reading rather than creating a second entry — there's only ever one
  // scale weight per person per day.
  app.post("/api/weights", async (req, reply) => {
    const parsed = weightInput.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const userId = req.userId!;

    const [existing] = await db
      .select()
      .from(weights)
      .where(and(eq(weights.userId, userId), eq(weights.date, parsed.data.date)));

    if (existing) {
      await db
        .update(weights)
        .set({
          weightKg: parsed.data.weightKg,
          // omitted (undefined) leaves the existing value alone; explicit
          // null clears it — only overwrite when the field was sent at all.
          ...(parsed.data.bodyFatPercent !== undefined ? { bodyFatPercent: parsed.data.bodyFatPercent } : {}),
        })
        .where(eq(weights.id, existing.id));
      const [updated] = await db.select().from(weights).where(eq(weights.id, existing.id));
      void pushWeightSync(userId);
      return updated;
    }

    const id = randomUUID();
    await db.insert(weights).values({
      id,
      userId,
      date: parsed.data.date,
      weightKg: parsed.data.weightKg,
      bodyFatPercent: parsed.data.bodyFatPercent ?? null,
      createdAt: new Date().toISOString(),
    });
    const [created] = await db.select().from(weights).where(eq(weights.id, id));
    void pushWeightSync(userId);
    reply.code(201);
    return created;
  });

  app.get("/api/weights", async (req) => {
    const { days } = req.query as { days?: string };
    const userId = req.userId!;
    const take = Math.min(Number(days) || 90, 3650);
    const since = addDaysToDateString(householdDateString(), -take);

    return db
      .select()
      .from(weights)
      .where(and(eq(weights.userId, userId), gte(weights.date, since)))
      .orderBy(weights.date);
  });

  // Trend weight is computed from the FULL history every time, not just the
  // requested window — otherwise the EWMA would restart cold at the window
  // boundary and understate how settled the trend actually is. Only the
  // response is sliced to the requested range.
  //
  // Dense (one row per calendar day, not just weigh-in days) — the Weight
  // Trend chart plots a trend value for every day, matching MacroFactor's
  // own "recalculated daily" look. `weightKg` is null on implied days (see
  // computeDenseTrend's doc comment); every other consumer of this route
  // only ever reads `trendKg`, so the density change is transparent to them.
  app.get("/api/weights/trend", async (req) => {
    const { days } = req.query as { days?: string };
    const userId = req.userId!;
    const take = Math.min(Number(days) || 90, 3650);

    const all = await db.select().from(weights).where(eq(weights.userId, userId)).orderBy(weights.date);
    const trend = computeDenseTrend(all.map((w) => ({ date: w.date, weightKg: w.weightKg })));

    const since = addDaysToDateString(householdDateString(), -take);
    return trend.filter((t) => t.date >= since);
  });

  app.delete("/api/weights/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const userId = req.userId!;
    await db.delete(weights).where(and(eq(weights.id, id), eq(weights.userId, userId)));
    void pushWeightSync(userId);
    reply.code(204);
    return null;
  });
}
