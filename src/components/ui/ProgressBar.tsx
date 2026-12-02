interface ProgressBarProps {
  percent: number;
  colorClass?: string;
  label?: string;
}

export function ProgressBar({
  percent,
  colorClass = 'bg-indigo-600',
  label = 'Progress',
}: ProgressBarProps) {
  const capped = Math.max(0, Math.min(100, percent));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={capped}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
    >
      <div
        className={`h-full rounded-full transition-all ${colorClass}`}
        style={{ width: `${capped}%` }}
      />
    </div>
  );
}
