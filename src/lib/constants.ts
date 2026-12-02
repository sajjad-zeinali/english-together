export const SKILLS = ['reading', 'listening', 'speaking', 'writing'] as const;

export type Skill = (typeof SKILLS)[number];

export const SKILL_LABELS: Record<Skill, string> = {
  reading: 'Reading',
  listening: 'Listening',
  speaking: 'Speaking',
  writing: 'Writing',
};

export const SKILL_COLORS: Record<Skill, string> = {
  reading: 'bg-indigo-500',
  listening: 'bg-sky-500',
  speaking: 'bg-emerald-500',
  writing: 'bg-amber-500',
};

export const DEFAULT_WEEKLY_TARGET = 270;
export const WEEKS_OF_HISTORY = 8;
