import type { FastifyInstance } from "fastify";
import { createHash } from "node:crypto";
import { eq, and } from "drizzle-orm";
import { z } from "zod";
import { db, sqlite } from "../db/index.js";
import { diaryReceipts, foods, logs, weights } from "../db/schema.js";
import { pushWeightSync } from "./weights.js";

const when = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const log = z.object({
  id: z.string().min(1).max(128), foodId: z.string().min(1).max(256),
  loggedAt: z.string().min(10).max(64), quantityGrams: z.number().positive().finite(),
  unitType: z.string().max(128).nullable(), unitMeasureName: z.string().max(512).nullable(),
});
const weight = z.object({
  id: z.string().min(1).max(128), weightKg: z.number().positive().max(500),
  bodyFatPercent: z.number().min(3).max(70).nullable(),
});
const command = z.object({
  receipt: z.string().uuid(), date: when,
  change: z.discriminatedUnion("kind", [
    z.object({kind: z.literal("add"), entries: z.array(log.extend({id: z.string().uuid()})).min(1).max(50)}),
    z.object({kind: z.literal("edit"), before: log, after: log.nullable()}),
    z.object({kind: z.literal("weight"), before: weight.nullable(), after: weight}),
  ]),
});
class Changed extends Error {}

// Apply only a typed diary change. The receipt and the complete meal must
// commit together, even if the device never receives the server response.
export function registerDiaryRoutes(app: FastifyInstance) {
  app.post("/api/diary/sync", async (req, reply) => {
    const userId = req.userId;
    if (!userId || req.headers["x-macrodaddy-owner"] !== userId)
      return reply.code(412).send({error: "Check the signed-in account."});
    const parsed = command.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({error:"Check the saved diary entry."});
    const {receipt, date, change} = parsed.data;
    const payloadHash = createHash("sha256").update(JSON.stringify(parsed.data)).digest("hex");
    try {
      const applied = sqlite.transaction(() => {
        const prior = db.select().from(diaryReceipts).where(and(
          eq(diaryReceipts.userId, userId), eq(diaryReceipts.receipt, receipt))).get();
        if (prior) {
          if (prior.payloadHash !== payloadHash) throw new Changed();
          return false;
        }
        const createdAt = new Date().toISOString();
        if (change.kind === "add") {
          for (const entry of change.entries) {
            if (!db.select({id: foods.id}).from(foods).where(eq(foods.id, entry.foodId)).get()) throw new Changed();
            db.insert(logs).values({ ...entry, date, userId, createdAt }).run();
          }
        } else if (change.kind === "edit") {
          const {before, after} = change;
          const match = and(eq(logs.id, before.id), eq(logs.userId, userId), eq(logs.date, date));
          const current = db.select().from(logs).where(match).get();
          if (!current || current.foodId !== before.foodId || current.loggedAt !== before.loggedAt ||
              current.quantityGrams !== before.quantityGrams || current.unitType !== before.unitType ||
              current.unitMeasureName !== before.unitMeasureName) throw new Changed();
          if (after) db.update(logs).set({ quantityGrams: after.quantityGrams,
            unitType: after.unitType, unitMeasureName: after.unitMeasureName }).where(match).run();
          else db.delete(logs).where(match).run();
        } else {
          const {before, after} = change;
          const match = and(eq(weights.userId, userId), eq(weights.date, date));
          const current = db.select().from(weights).where(match).get();
          if (current) {
            if (!before || current.id !== before.id || current.id !== after.id ||
                current.weightKg !== before.weightKg || current.bodyFatPercent !== before.bodyFatPercent) throw new Changed();
            db.update(weights).set({weightKg: after.weightKg, bodyFatPercent: after.bodyFatPercent}).where(match).run();
          } else {
            if (before || !z.string().uuid().safeParse(after.id).success) throw new Changed();
            db.insert(weights).values({...after, date, userId, createdAt}).run();
          }
        }
        db.insert(diaryReceipts).values({userId, receipt, payloadHash}).run();
        return true;
      }).immediate();
      if (applied && change.kind === "weight") void pushWeightSync(userId);
      return { receipt };
    } catch (e) {
      if (e instanceof Changed || (e instanceof Error && "code" in e && String(e.code).startsWith("SQLITE_CONSTRAINT")))
        return reply.code(409).send({error:"This diary entry no longer matches the saved copy."});
      throw e;
    }
  });
}
