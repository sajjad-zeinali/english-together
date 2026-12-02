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
      className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200/90 dark:bg-slate-700/80"
    >
      <div
        className={`et-progress-fill h-full rounded-full ${colorClass}`}
        style={{ width: `${capped}%` }}
      />
    </div>
  );
}
