import type { DateRange } from '../../lib/dates';
import { formatDuration } from '../../lib/dates';
import { formatJalaliWeekTick } from '../../lib/jalali';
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
      <div className="mt-5 grid grid-cols-8 gap-1.5 sm:gap-3 md:gap-4">
        {weeks.map((week, index) => {
          const self = selfSeries[index] ?? 0;
          const partner = partnerSeries[index] ?? 0;
          return (
            <div key={week.start} className="flex min-w-0 flex-col items-center gap-2">
              <div
                className="flex h-32 w-full items-end justify-center gap-0.5 rounded-lg bg-slate-50/80 px-0.5 sm:gap-1 sm:px-1 dark:bg-slate-800/40"
                aria-hidden="true"
              >
                <div
                  className="et-bar w-1/3 min-w-[3px] rounded-t bg-indigo-500 sm:min-w-2"
                  style={{ height: `${(self / max) * 100}%`, animationDelay: `${index * 35}ms` }}
                  title={`${selfName}: ${formatDuration(self)}`}
                />
                <div
                  className="et-bar w-1/3 min-w-[3px] rounded-t bg-sky-400 sm:min-w-2"
                  style={{ height: `${(partner / max) * 100}%`, animationDelay: `${index * 35 + 20}ms` }}
                  title={`${partnerName}: ${formatDuration(partner)}`}
                />
              </div>
              <div className="relative h-5 w-full" aria-hidden="true" title={week.label}>
                <span
                  className={`absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] tabular-nums text-slate-500 sm:text-[11px] dark:text-slate-400 ${
                    index % 2 !== 0 ? 'hidden sm:block' : 'block'
                  }`}
                >
                  <span className="lg:hidden">{formatJalaliWeekTick(week.start)}</span>
                  <span className="hidden lg:inline">{week.label.split(' – ')[0]}</span>
                </span>
              </div>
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
