import AppLoading from "../components/AppLoading";
import ScreenErrorState from "../components/ScreenErrorState";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Scale, UtensilsCrossed } from "lucide-react";
import { useCoachStatus } from "../api/coach";
import { useChangeTracking, useTracking } from "../api/tracking";
import { kgToUnit, useWeightUnit } from "../lib/weightUnit";
import { kcalToUnit, unitToKcal, energyUnitLabel, useEnergyUnit } from "../lib/energyUnit";
import DecimalInput from "../components/DecimalInput";
import CollapsibleCard from "../components/CollapsibleCard";

function dateLabel(date: string) {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
export default function TrackingModeScreen() {
  const navigate = useNavigate();
  const status = useCoachStatus();
  const tracking = useTracking();
  const change = useChangeTracking();
  const { unit: weightUnit } = useWeightUnit();
  const { unit: energyUnit } = useEnergyUnit();
  const [choice, setChoice] = useState<"continue" | "new" | null>(null);
  const [calories, setCalories] = useState<string | null>(null);
  const [review, setReview] = useState(false);
  const paused = status.data?.profile?.trackingMode === "weight_only";
  const saved = tracking.data;
  const goal = saved?.savedGoal;
  const program = saved?.savedProgram;
  const average = program?.days.length ? program.days.reduce((sum, day) => sum + day.targetCalories, 0) / program.days.length : null;
  const selected = choice ?? (goal ? "continue" : "new");
  const startingValue = calories ?? (average !== null ? String(Math.round(kcalToUnit(average, energyUnit))) : "");
  const currentWeight = status.data?.trendWeightKg;
  const energy = (value: number) => `${Math.round(kcalToUnit(value, energyUnit)).toLocaleString()} ${energyUnitLabel(energyUnit)}`;
  const loading = status.isLoading || tracking.isLoading;
  const error = change.error ?? status.error ?? tracking.error;
  async function commit() {
    if (change.isPending || !status.data || !tracking.data) return;
    if (!paused) {
      await change.mutateAsync({ mode: "weight_only" });
      navigate("/");
    } else {
      const result = await change.mutateAsync({ mode: "calories", goalChoice: selected,
        ...(selected === "continue" && program ? { startingCalories: unitToKcal(Number(startingValue), energyUnit) } : {}),
      });
      navigate(selected === "new" ? "/strategy/new-goal" : result.goalId && !program ? "/strategy/new-program" : "/");
    }
  }
  const coverage = status.data?.expenditureCoverage;
  const primaryButton = "min-h-11 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-black active:opacity-80 disabled:opacity-50";

  return (
    <div className="min-h-dvh bg-dashboardBg pb-24">
      <header className="relative px-4 pt-5 pb-3 max-w-md mx-auto">
        <button aria-label="Back" onClick={() => navigate(-1)} className="absolute left-2 top-3 flex h-11 w-11 items-center justify-center"><ArrowLeft size={20} /></button>
        <h1 className="text-lg font-medium text-center">Tracking mode</h1>
      </header>
      <main className="px-4 max-w-md mx-auto space-y-3">
        {loading ? <AppLoading label="Loading tracking preferences…" /> : !status.data || !tracking.data ? <ScreenErrorState title="Couldn't load tracking preferences" onRetry={() => { void status.refetch(); void tracking.refetch(); }} /> : <>
          <section className="rounded-2xl border border-line bg-surface overflow-hidden">
            <div className="px-4 py-2.5 flex items-center gap-2 border-b border-line">
              {paused ? <Scale size={15} className="text-muted shrink-0" /> : <UtensilsCrossed size={15} className="text-muted shrink-0" />}
              <h2 className="text-sm font-medium flex-1">{paused ? "Weight only" : "Calories & weight"}</h2>
              <span className="text-xs text-accent">Current</span>
            </div>
            <div className="px-4 py-3 space-y-2 text-xs text-muted">
              <p>{paused ? "Weight tracking is active. Nutrition targets and check-ins are paused." : "Food and weight tracking with nutrition targets and check-ins."}</p>
              {currentWeight != null && <p className="flex items-center justify-between gap-3"><span>Trend weight</span><span className="text-ink tabular">{kgToUnit(currentWeight, weightUnit).toFixed(1)} {weightUnit}</span></p>}
              {status.data?.rebuildingExpenditure && coverage && (
                <div className="border-t border-line pt-2 space-y-1">
                  <p className="text-ink">Rebuilding expenditure estimate</p>
                  <p>{coverage.nutritionDays}/{coverage.nutritionDaysRequired} complete food days · {coverage.weighIns}/{coverage.weighInsRequired} weigh-ins. Starting targets stay in place.</p>
                </div>
              )}
            </div>
          </section>

          {!paused && <section className="rounded-2xl border border-line bg-surface overflow-hidden">
            <h2 className="px-4 py-2.5 border-b border-line text-sm font-medium">Switch to weight only</h2>
            <div className="px-4 py-3 space-y-3">
              <p className="text-xs text-muted">Pause nutrition targets and check-ins. Your goal, program and history stay saved for when you return.</p>
              {!review ? <button className={primaryButton} onClick={() => setReview(true)}>Switch to weight only</button> : <>
                <p className="text-xs text-muted">Start your nutrition break today?</p>
                <div className="flex flex-wrap items-center gap-2">
                  <button disabled={change.isPending} onClick={() => void commit().catch(() => {})} className={primaryButton}>{change.isPending ? "Saving…" : "Start weight-only mode"}</button>
                  <button onClick={() => setReview(false)} className="min-h-11 px-3 py-2 text-sm text-muted">Cancel</button>
                </div>
              </>}
            </div>
          </section>}

          {paused && <section className="rounded-2xl border border-line bg-surface overflow-hidden">
            <h2 className="px-4 py-2.5 border-b border-line text-sm font-medium">Resume calorie tracking</h2>
            <div className="px-4 py-3 space-y-3">
              <div className="space-y-2">
                {goal && <button aria-pressed={selected === "continue"} onClick={() => setChoice("continue")} className={`w-full text-left rounded-lg px-3 py-2 border ${selected === "continue" ? "border-accent bg-accent/10" : "border-line"}`}>
                  <p className="text-sm font-medium">Continue saved goal</p>
                  <p className="text-xs text-muted mt-0.5">{goal.goalType === "maintain" ? "Maintain weight" : `${goal.goalType === "cut" ? "Cut" : "Gain"} to ${kgToUnit(goal.goalWeightKg!, weightUnit).toFixed(1)} ${weightUnit}`}
                    {goal.goalType !== "maintain" && <> · {goal.targetRatePercentPerWeek != null ? `${Math.abs(goal.targetRatePercentPerWeek).toFixed(2)}%/week` : `${kgToUnit(Math.abs(goal.targetRateKgPerWeek), weightUnit).toFixed(2)} ${weightUnit}/week`}</>}
                  </p>
                </button>}
                <button aria-pressed={selected === "new"} onClick={() => setChoice("new")} className={`w-full text-left rounded-lg px-3 py-2 border ${selected === "new" ? "border-accent bg-accent/10" : "border-line"}`}>
                  <p className="text-sm font-medium">Start a new goal</p>
                  <p className="text-xs text-muted mt-0.5">Choose a new target and rate.</p>
                </button>
              </div>
              <p className="text-xs text-muted">Progress restarts from your current weight. Your full weight history stays saved.</p>
              {(saved?.lastCheckin || average !== null) && <div className="text-xs divide-y divide-line/60">
                {saved?.lastCheckin && <div className="flex items-center justify-between gap-3 py-2">
                  <div><p className="text-muted">Previous expenditure</p><p className="text-[11px] text-muted mt-0.5">{dateLabel(saved.lastCheckin.date)} · historical estimate</p></div>
                  <span className="tabular shrink-0">{energy(saved.lastCheckin.tdee)}</span>
                </div>}
                {average !== null && <div className="flex items-center justify-between gap-3 py-2">
                  <div><p className="text-muted">Saved daily target</p><p className="text-[11px] text-muted mt-0.5">{dateLabel(saved!.periods.find((p) => !p.resumedDate)?.startedDate ?? program!.startedDate)}</p></div>
                  <span className="tabular shrink-0">{energy(average)}</span>
                </div>}
              </div>}
              {selected === "continue" && program && <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm">Starting target ({energyUnitLabel(energyUnit)})</span>
                  <DecimalInput value={startingValue} onChange={setCalories} label={`Starting daily target (${energyUnitLabel(energyUnit)})`} allowDecimal={false} className="w-28 min-h-11 rounded-lg border border-line bg-dashboardCard px-3 py-2 text-sm text-right tabular" />
                </div>
                <p className="text-xs text-muted">Daily average; keeps your weekday pattern and macro split. Review for your current weight and activity.</p>
              </div>}
              <p className="text-xs text-muted">Check-ins resume with 11 complete food days and 2 weigh-ins since restarting, within the latest three weeks. Until then, starting targets stay fixed.</p>
              <button disabled={change.isPending || (selected === "continue" && !!program && !(Number(startingValue) > 0))} onClick={() => void commit().catch(() => {})} className={primaryButton}>{change.isPending ? "Resuming…" : selected === "new" ? "Resume & choose a goal" : "Confirm & resume tracking"}</button>
            </div>
          </section>}

          {!!saved?.periods.length && <CollapsibleCard label="Weight-only periods" defaultOpen={false}>
            <div className="divide-y divide-line/60">{saved.periods.map((period) => <p key={period.id} className="px-4 py-2.5 text-xs text-muted">{dateLabel(period.startedDate)} – {period.resumedDate ? `${dateLabel(period.resumedDate)} (resumed)` : "Now"}</p>)}</div>
          </CollapsibleCard>}
        </>}
        {error && <p role="alert" className="text-xs text-red-400">{error.message}</p>}
      </main>
    </div>
  );
}
