import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "./client";
import type { Goal } from "./goals";
import type { Program } from "./programs";
import type { Checkin } from "./coach";

export interface TrackingState {
  periods: { id: string; startedDate: string; resumedDate: string | null }[];
  savedGoal: Goal | null;
  savedProgram: Program | null;
  lastCheckin: Checkin | null;
}
export function useTracking() {
  return useQuery({ queryKey: ["tracking"], queryFn: () => apiFetch<TrackingState>("/tracking") });
}
export function useChangeTracking() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { mode: "weight_only" } | { mode: "calories"; goalChoice: "continue" | "new"; startingCalories?: number }) =>
      apiFetch<{ ok: boolean; goalId?: string | null }>(input.mode === "weight_only" ? "/tracking/pause" : "/tracking/resume", { method: "POST", body: JSON.stringify(input) }),
    onSuccess: async () => { await qc.invalidateQueries(); },
  });
}
