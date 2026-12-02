import type { DateRange } from '../../lib/dates';
import { formatDuration } from '../../lib/dates';
import { Card, CardTitle } from '../ui/Card';

interface WeeklyBarsProps {
  weeks: DateRange[];
  selfSeries: number[];
  partnerSeries: number[];
  selfName: string;
  partnerName: string;
}

export function WeeklyBars({
  weeks,
  selfSeries,
  partnerSeries,
  selfName,
  partnerName,
}: WeeklyBarsProps) {
  const max = Math.max(1, ...selfSeries, ...partnerSeries);

  return (
    <Card>
      <CardTitle>Last {weeks.length} weeks</CardTitle>
      <div className="mt-5 flex items-end gap-2 sm:gap-4">
        {weeks.map((week, index) => {
          const self = selfSeries[index] ?? 0;
          const partner = partnerSeries[index] ?? 0;
          return (
            <div key={week.start} className="flex min-w-0 flex-1 flex-col items-center gap-2">
              <div
                className="flex h-32 w-full items-end justify-center gap-1 rounded-lg bg-slate-50/80 px-1 dark:bg-slate-800/40"
                aria-hidden="true"
              >
                <div
                  className="et-bar w-1/3 min-w-2 rounded-t bg-indigo-500"
                  style={{ height: `${(self / max) * 100}%`, animationDelay: `${index * 35}ms` }}
                  title={`${selfName}: ${formatDuration(self)}`}
                />
                <div
                  className="et-bar w-1/3 min-w-2 rounded-t bg-sky-400"
                  style={{ height: `${(partner / max) * 100}%`, animationDelay: `${index * 35 + 20}ms` }}
                  title={`${partnerName}: ${formatDuration(partner)}`}
                />
              </div>
              <span className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                {week.label.split(' – ')[0]}
              </span>
              <span className="sr-only">
                {week.label}: {selfName} {formatDuration(self)}, {partnerName}{' '}
                {formatDuration(partner)}
              </span>
            </div>
          );
        })}
      </div>
      <div className="mt-4 flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-indigo-500" /> You
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-sky-400" /> {partnerName}
        </span>
      </div>
    </Card>
  );
}
