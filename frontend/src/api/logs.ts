import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "./client";
import type { DayLog, Food, LogEntry, Nutrition } from "./types";
import { localIsoNoTz } from "../lib/date";
import { scaleNutrition, sumNutrition } from "../lib/nutrition";

export function useDayLog(date: string) {
  return useQuery({
    queryKey: ["logs", date],
    queryFn: () => apiFetch<DayLog>(`/logs?date=${date}`),
  });
}

export function useSmartHistory(time: string) {
  return useQuery({
    queryKey: ["smart-history", time],
    queryFn: () =>
      apiFetch<{ basis: string; foods: Food[] }>(`/logs/smart-history?time=${encodeURIComponent(time)}`),
  });
}

function withEntries(date: string, entries: LogEntry[], incomplete = false): DayLog {
  return { date, entries, totals: sumNutrition(entries.map((e) => e.nutrition)), incomplete };
}

export interface DayHistory extends Nutrition {
  date: string;
  // Distinguishes a genuinely logged zero-calorie day from a dense-fill gap.
  // Energy Balance must never interpret a missed food-log day as zero intake.
  logged: boolean;
  incomplete: boolean;
}

export function useSetDayIncomplete(date: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (incomplete: boolean) =>
      apiFetch<{ date: string; incomplete: boolean }>("/logs/day-status", {
        method: "PUT",
        body: JSON.stringify({ date, incomplete }),
      }),
    onSuccess: (result) => {
      qc.setQueryData<DayLog>(["logs", date], (old) => (old ? { ...old, incomplete: result.incomplete } : old));
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === "logs" && q.queryKey[1] !== date });
      qc.invalidateQueries({ queryKey: ["coach"] });
    },
  });
}

export function useLogsHistory(days: number) {
  return useQuery({
    // v3 adds DayHistory.incomplete. Keep it in the key so a persisted dense
    // response cannot briefly make Energy Balance treat old zero-fill rows
    // as real days while the background refetch is still in flight.
    queryKey: ["logs", "history", "v3", days],
    queryFn: () => apiFetch<DayHistory[]>(`/logs/history?days=${days}`),
  });
}

// Full-history distinct logged dates, for the Habits logging-consistency
// calendar and CalendarJumpSheet's date dots — deliberately not
// `useLogsHistory`, which is dense/zero-filled and capped at a year; this is
// sparse and unbounded. `enabled` defaults to true but TodayScreen (an eager,
// hot-path screen) passes false until its CalendarJumpSheet actually opens,
// so this doesn't add a request to every Food Log load.
export function useLoggedDates(enabled = true) {
  return useQuery({
    queryKey: ["logs", "logged-dates"],
    queryFn: () => apiFetch<{ dates: string[] }>("/logs/logged-dates"),
    enabled,
  });
}

export function useAddLog(date: string) {
  const qc = useQueryClient();
  return useMutation({
    // loggedAt override lets a caller log this under a specific time instead
    // of "now" — used by the Food Log's per-group "+" button so an item
    // added there joins that group's own time instead of always landing at
    // the moment the sheet happened to be opened.
    mutationFn: (input: {
      food: Food;
      quantityGrams: number;
      loggedAt?: string;
      unitType?: string;
      unitMeasureName?: string;
    }) =>
      apiFetch<LogEntry>("/logs", {
        method: "POST",
        body: JSON.stringify({
          date,
          foodId: input.food.id,
          quantityGrams: input.quantityGrams,
          loggedAt: input.loggedAt ?? localIsoNoTz(),
          unitType: input.unitType,
          unitMeasureName: input.unitMeasureName,
        }),
      }),
    onMutate: async (input) => {
      await qc.cancelQueries({ queryKey: ["logs", date] });
      const tempId = `temp-${crypto.randomUUID()}`;
      const optimistic: LogEntry = {
        id: tempId,
        quantityGrams: input.quantityGrams,
        loggedAt: input.loggedAt ?? localIsoNoTz(),
        food: input.food,
        nutrition: scaleNutrition(input.food, input.quantityGrams),
        unitType: input.unitType ?? null,
        unitMeasureName: input.unitMeasureName ?? null,
      };
      qc.setQueryData<DayLog>(["logs", date], (old) =>
        withEntries(date, [...(old?.entries ?? []), optimistic], old?.incomplete ?? false)
      );
      return { tempId };
    },
    onError: (_err, _input, ctx) => {
      if (!ctx) return;
      // Remove only this request's optimistic row. Restoring a whole-day
      // snapshot can erase another add that succeeded in the meantime, and
      // a missing snapshot used to leave a failed first add visible forever.
      qc.setQueryData<DayLog>(["logs", date], (old) => old
        ? withEntries(date, old.entries.filter((entry) => entry.id !== ctx.tempId), old.incomplete)
        : old);
    },
    onSuccess: (serverEntry, _input, ctx) => {
      qc.setQueryData<DayLog>(["logs", date], (old) => {
        if (!old) return old;
        return withEntries(
          date,
          old.entries.map((e) => (e.id === ctx.tempId ? serverEntry : e)),
          old.incomplete
        );
      });
      // Dashboard/detail queries (history averages, energy balance, adaptive
      // TDEE backfill) derive from this day's totals but aren't keyed by
      // `date`, so they never see the setQueryData above — refetch them
      // directly. `["logs", date]` is excluded, already handled above.
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === "logs" && q.queryKey[1] !== date });
      qc.invalidateQueries({ queryKey: ["coach"] });
      qc.invalidateQueries({ queryKey: ["foods", serverEntry.food.id, "last-quantity"] });
    },
  });
}

export function useUpdateLogQuantity(date: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; quantityGrams: number; unitType?: string; unitMeasureName?: string }) =>
      apiFetch<LogEntry>(`/logs/${input.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          quantityGrams: input.quantityGrams,
          unitType: input.unitType,
          unitMeasureName: input.unitMeasureName,
        }),
      }),
    onMutate: async (input) => {
      await qc.cancelQueries({ queryKey: ["logs", date] });
      const previous = qc.getQueryData<DayLog>(["logs", date])?.entries.find((entry) => entry.id === input.id);
      qc.setQueryData<DayLog>(["logs", date], (old) => {
        if (!old) return old;
        return withEntries(
          date,
          old.entries.map((e) =>
            e.id === input.id
              ? { ...e, quantityGrams: input.quantityGrams, nutrition: scaleNutrition(e.food, input.quantityGrams) }
              : e
          ),
          old.incomplete
        );
      });
      return { previous };
    },
    onError: (_err, _input, ctx) => {
      const previous = ctx?.previous;
      if (!previous) return;
      qc.setQueryData<DayLog>(["logs", date], (old) => old
        ? withEntries(date, old.entries.map((entry) => entry.id === previous.id ? previous : entry), old.incomplete)
        : old);
    },
    onSuccess: (serverEntry) => {
      // Persist the server's unit metadata too: without this, reopening a
      // freshly saved "2 servings" entry could still show its previous unit.
      qc.setQueryData<DayLog>(["logs", date], (old) => old
        ? withEntries(date, old.entries.map((entry) => entry.id === serverEntry.id ? serverEntry : entry), old.incomplete)
        : old);
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === "logs" && q.queryKey[1] !== date });
      qc.invalidateQueries({ queryKey: ["coach"] });
      qc.invalidateQueries({ queryKey: ["foods", serverEntry.food.id, "last-quantity"] });
    },
  });
}

export function useBulkAddLog(date: string) {
  const qc = useQueryClient();
  return useMutation({
    // Same loggedAt override as useAddLog above, applied to every entry in
    // the batch — the Food Log's "+" button stages/commits through this
    // path (the plate's normal multi-item commit), so it needs the override
    // too, not just the single-item useAddLog.
    mutationFn: (input: {
      entries: { food: Food; quantityGrams: number; unitType?: string; unitMeasureName?: string }[];
      loggedAt?: string;
    }) =>
      apiFetch<{ entries: LogEntry[] }>("/logs/bulk", {
        method: "POST",
        body: JSON.stringify({
          date,
          loggedAt: input.loggedAt ?? localIsoNoTz(),
          entries: input.entries.map((e) => ({
            foodId: e.food.id,
            quantityGrams: e.quantityGrams,
            unitType: e.unitType,
            unitMeasureName: e.unitMeasureName,
          })),
        }),
      }),
    onMutate: async (input) => {
      await qc.cancelQueries({ queryKey: ["logs", date] });
      const optimisticEntries: LogEntry[] = input.entries.map((e) => ({
        id: `temp-${crypto.randomUUID()}`,
        quantityGrams: e.quantityGrams,
        loggedAt: input.loggedAt ?? localIsoNoTz(),
        food: e.food,
        nutrition: scaleNutrition(e.food, e.quantityGrams),
        unitType: e.unitType ?? null,
        unitMeasureName: e.unitMeasureName ?? null,
      }));
      qc.setQueryData<DayLog>(["logs", date], (old) =>
        withEntries(date, [...(old?.entries ?? []), ...optimisticEntries], old?.incomplete ?? false)
      );
      return { tempIds: optimisticEntries.map((e) => e.id) };
    },
    onError: (_err, _input, ctx) => {
      if (!ctx) return;
      qc.setQueryData<DayLog>(["logs", date], (old) => old
        ? withEntries(date, old.entries.filter((entry) => !ctx.tempIds.includes(entry.id)), old.incomplete)
        : old);
    },
    onSuccess: (data, _input, ctx) => {
      qc.setQueryData<DayLog>(["logs", date], (old) => {
        if (!old) return old;
        const remaining = old.entries.filter((e) => !ctx.tempIds.includes(e.id));
        return withEntries(date, [...remaining, ...data.entries], old.incomplete);
      });
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === "logs" && q.queryKey[1] !== date });
      qc.invalidateQueries({ queryKey: ["coach"] });
      for (const entry of data.entries) {
        qc.invalidateQueries({ queryKey: ["foods", entry.food.id, "last-quantity"] });
      }
    },
  });
}

export interface RecentDay {
  date: string;
  calories: number;
  entryCount: number;
}

export function useRecentDays() {
  return useQuery({
    queryKey: ["logs", "recent-days"],
    queryFn: () => apiFetch<RecentDay[]>("/logs/recent-days"),
  });
}

export function useCopyDay(targetDate: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { sourceDate: string }) =>
      apiFetch<{ copied: number }>("/logs/copy", {
        method: "POST",
        body: JSON.stringify({ sourceDate: input.sourceDate, targetDate, loggedAt: localIsoNoTz() }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === "logs" });
      qc.invalidateQueries({ queryKey: ["coach"] });
    },
  });
}

// Copies existing entries to a new date/time by recreating them via
// /logs/bulk (the frontend already has each entry's foodId/quantityGrams in
// hand from the selection, so there's no need for a separate "copy by id"
// endpoint) — backs the Food Log's per-entry/per-group "copy to…" actions.
// Not tied to one fixed target date the way useCopyDay is, since the target
// varies per tap (now/today/tomorrow/a custom date+time).
export function useCopyLogEntries() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { date: string; loggedAt: string; items: { foodId: string; quantityGrams: number; unitType?: string; unitMeasureName?: string }[] }) =>
      apiFetch<{ entries: LogEntry[] }>("/logs/bulk", {
        method: "POST",
        body: JSON.stringify({ date: input.date, loggedAt: input.loggedAt, entries: input.items }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === "logs" });
      qc.invalidateQueries({ queryKey: ["coach"] });
    },
  });
}

// Moves existing entries in place (date and/or loggedAt) — backs "move to…"
// and "modify timestamp" (which omits `date`, leaving the entry on the same
// day). Invalidates every logs-prefixed query rather than just the source or
// target date, since either (or both) may not be the currently viewed day.
export function useMoveLogEntries() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { ids: string[]; date?: string; loggedAt: string }) =>
      apiFetch<{ entries: LogEntry[] }>("/logs/bulk-move", {
        method: "PATCH",
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === "logs" });
      qc.invalidateQueries({ queryKey: ["coach"] });
    },
  });
}

export function useDeleteLog(date: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch<null>(`/logs/${id}`, { method: "DELETE" }),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: ["logs", date] });
      const previous = qc.getQueryData<DayLog>(["logs", date])?.entries.find((entry) => entry.id === id);
      qc.setQueryData<DayLog>(["logs", date], (old) =>
        old ? withEntries(date, old.entries.filter((e) => e.id !== id), old.incomplete) : old
      );
      return { previous };
    },
    onError: (_err, _id, ctx) => {
      const previous = ctx?.previous;
      if (!previous) return;
      qc.setQueryData<DayLog>(["logs", date], (old) => old && !old.entries.some((entry) => entry.id === previous.id)
        ? withEntries(date, [...old.entries, previous], old.incomplete)
        : old);
    },
    onSuccess: () => {
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === "logs" && q.queryKey[1] !== date });
      qc.invalidateQueries({ queryKey: ["coach"] });
    },
  });
}

// Deletes a whole selection (a single entry or a time-group) in one request —
// backs LogActionBar's "Delete" chip. Not optimistic like useDeleteLog above
// (that one's scoped to a single known date's cache entry); a selection's
// entries are already on the currently-viewed date in practice, but a plain
// invalidate-everything-logs-prefixed is simpler and matches
// useCopyLogEntries/useMoveLogEntries's own approach for the same reason —
// none of these bulk ops are worth a bespoke optimistic-cache patch.
export function useDeleteLogEntries() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => apiFetch<null>("/logs/bulk", { method: "DELETE", body: JSON.stringify({ ids }) }),
    onSuccess: () => {
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === "logs" });
      qc.invalidateQueries({ queryKey: ["coach"] });
    },
  });
}
