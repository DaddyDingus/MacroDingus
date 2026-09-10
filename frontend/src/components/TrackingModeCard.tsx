import { useNavigate } from "react-router-dom";
import { Scale, ChevronRight } from "lucide-react";
import { useCoachStatus } from "../api/coach";

export default function TrackingModeCard() {
  const status = useCoachStatus();
  const navigate = useNavigate();
  if (!status.data?.profile) return null;
  const paused = status.data.profile.trackingMode === "weight_only";
  const coverage = status.data.expenditureCoverage;
  return (
    <button onClick={() => navigate("/more/tracking")} className="w-full rounded-2xl bg-surface border border-line px-4 py-2.5 text-left active:bg-surface-raised">
      <span className="flex items-center gap-2 min-h-6">
        <Scale size={15} strokeWidth={2} className="text-muted shrink-0" />
        <span className="text-sm font-medium flex-1">Tracking mode</span>
        <span className="text-xs text-muted">{paused ? "Weight only" : "Calories & weight"}</span>
        <ChevronRight size={16} strokeWidth={2.5} className="text-muted shrink-0" />
      </span>
      {status.data.rebuildingExpenditure && (
        <span className="block text-xs text-muted mt-1">
          Rebuilding · {coverage.nutritionDays}/{coverage.nutritionDaysRequired} food days · {coverage.weighIns}/{coverage.weighInsRequired} weigh-ins
        </span>
      )}
    </button>
  );
}
