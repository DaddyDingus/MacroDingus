import type { ReactNode } from "react";

export interface ScreenTabOption<T extends string> {
  value: T;
  label: string;
  icon: ReactNode;
}

// Shared by Energy Balance (Expenditure/Calorie Targets) and Goal Progress
// (Scale Weight/Trend Weight) — both needed the same icon+label,
// underline-on-active tab header, so it lives here rather than being
// hand-rolled twice.
export default function ScreenTabs<T extends string>({
  options,
  value,
  onChange,
}: {
  options: ScreenTabOption<T>[];
  value: T;
  onChange: (v: T) => void;
}) {
  const active = options.findIndex(option => option.value === value);
  return (
    <div className="relative flex border-b border-line overflow-x-clip" role="group" aria-label="Chart view">
      {active >= 0 && <span aria-hidden="true" className="control-motion pointer-events-none absolute left-0 bottom-0 h-0.5 bg-accent"
        style={{width: 100 / options.length + "%", transform: "translateX(" + active * 100 + "%)"}} />}
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          aria-pressed={value === opt.value}
          className={`flex-1 min-w-0 min-h-11 flex items-center justify-center gap-1.5 py-3 text-sm font-medium transition-colors focus-visible:outline-offset-[-3px] ${
            value === opt.value ? "text-ink" : "text-muted"
          }`}
        >
          {opt.icon}
          {opt.label}
        </button>
      ))}
    </div>
  );
}
