export interface RangePreset {
  label: string;
  days: number;
}

export default function RangeToggle({
  presets,
  value,
  onChange,
}: {
  presets: RangePreset[];
  value: number;
  onChange: (days: number) => void;
}) {
  return (
    <div role="group" aria-label="Chart range" className="flex flex-wrap gap-1 px-1 min-w-0">
      {presets.map((p) => (
        <button
          key={p.days}
          type="button"
          aria-pressed={value === p.days}
          onClick={() => onChange(p.days)}
          className={`min-h-11 min-w-11 text-xs px-2.5 py-1 rounded-full border active:opacity-60 ${
            value === p.days ? "border-accent text-accent" : "border-line text-muted"
          }`}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}
