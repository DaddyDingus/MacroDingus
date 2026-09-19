// Shared waiting state for authentication, lazy routes, and first-load data.
// The short CSS entrance delay avoids a flash on warm loads; it never holds
// ready content back or extends the lifetime of the pending request.
export default function AppLoading({
  label = "Loading…",
  detail,
  fullScreen = false,
  compact = false,
}: {
  label?: string;
  detail?: string;
  fullScreen?: boolean;
  compact?: boolean;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`app-loading flex items-center justify-center ${
        compact ? "gap-3 py-5" : "flex-col gap-5 px-6 py-14"
      } ${fullScreen ? "min-h-dvh bg-canvas pb-28" : ""}`}
    >
      <svg
        viewBox="0 0 80 80"
        fill="none"
        aria-hidden="true"
        className={compact ? "h-8 w-8 shrink-0" : "h-20 w-20 shrink-0"}
      >
        <g stroke="currentColor" className="text-line" strokeWidth="1">
          <circle cx="40" cy="40" r="32" />
          <circle cx="40" cy="40" r="23" />
          <circle cx="40" cy="40" r="14" />
        </g>
        <g strokeLinecap="round" strokeWidth="3">
          <circle className="app-loading__arc app-loading__arc--outer" cx="40" cy="40" r="32" stroke="#D896FF" strokeDasharray="48 154" />
          <circle className="app-loading__arc app-loading__arc--middle" cx="40" cy="40" r="23" stroke="#F7D372" strokeDasharray="32 113" />
          <circle className="app-loading__arc app-loading__arc--inner" cx="40" cy="40" r="14" stroke="#EF8D6A" strokeDasharray="20 68" />
        </g>
        <circle cx="40" cy="40" r="3" fill="currentColor" className="text-ink" />
      </svg>
      <div className={compact ? "min-w-0" : "text-center"}>
        <p className="text-sm font-medium text-ink">{label}</p>
        {detail && <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-muted">{detail}</p>}
      </div>
    </div>
  );
}
