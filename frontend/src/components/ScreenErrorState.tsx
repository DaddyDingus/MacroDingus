import { RefreshCw } from "lucide-react";

export default function ScreenErrorState({
  title = "Couldn't load this screen",
  detail = "Please check your connection and try again.",
  onRetry,
  onBack,
  fullScreen = false,
  retrying = false,
}: {
  title?: string;
  detail?: string;
  onRetry: () => void;
  onBack?: () => void;
  fullScreen?: boolean;
  retrying?: boolean;
}) {
  return (
    <div className={`flex flex-col items-center justify-center px-6 py-10 text-center ${fullScreen ? "min-h-[70dvh]" : ""}`}>
      <span className="grid h-11 w-11 place-items-center rounded-full bg-surface-raised text-muted" aria-hidden="true">
        <RefreshCw size={20} strokeWidth={1.8} />
      </span>
      <p role="alert" className="mt-4 text-sm font-medium text-ink">{title}</p>
      <p className="mt-1 text-xs leading-relaxed text-muted">{detail}</p>
      <button onClick={onRetry} disabled={retrying} className="mt-5 min-h-11 rounded-full bg-accent px-6 text-sm font-semibold text-black active:opacity-75 disabled:opacity-50">{retrying ? "Trying again…" : "Try again"}</button>
      {onBack && <button onClick={onBack} className="mt-2 min-h-11 px-6 text-sm text-muted active:opacity-75">Go back</button>}
    </div>
  );
}
