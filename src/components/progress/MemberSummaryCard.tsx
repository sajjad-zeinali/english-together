import { Card, CardTitle } from '../ui/Card';
import { ProgressBar } from '../ui/ProgressBar';
import { formatDuration } from '../../lib/dates';
import { percentOfTarget, remainingMinutes, type SkillMinutes } from '../../lib/progress';
import { SkillBreakdown } from './SkillBreakdown';

interface MemberSummaryCardProps {
  name: string;
  minutes: number;
  target: number;
  bySkill: SkillMinutes;
  isSelf?: boolean;
}

export function MemberSummaryCard({
  name,
  minutes,
  target,
  bySkill,
  isSelf = false,
}: MemberSummaryCardProps) {
  const percent = percentOfTarget(minutes, target);

  return (
    <Card>
      <div className="mb-4 flex items-center justify-between gap-2">
        <CardTitle>{isSelf ? `${name} (you)` : name}</CardTitle>
        <span className="text-xs text-slate-500 dark:text-slate-400">Weekly target {formatDuration(target)}</span>
      </div>

      <div className="mb-2 flex items-baseline gap-2">
        <span className="text-3xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
          {formatDuration(minutes)}
        </span>
        <span className="text-sm font-medium text-indigo-600 dark:text-indigo-300">{percent}%</span>
      </div>
      <ProgressBar percent={percent} label={`${name} weekly progress`} />
      <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
        {remainingMinutes(minutes, target) === 0
          ? 'Weekly target reached.'
          : `${formatDuration(remainingMinutes(minutes, target))} to go this week.`}
      </p>

      <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
        <SkillBreakdown minutes={bySkill} />
      </div>
    </Card>
  );
}
