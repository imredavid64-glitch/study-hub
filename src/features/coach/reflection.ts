/**
 * Daily reflection model: validation, upsert-by-day, and the summary/advice the
 * Reflection Log and Performance Coach read. Pure: no DOM, no storage.
 */
import { todayKey } from '../../core/util.js';

export interface Reflection {
  id: string;
  /** Local calendar day, YYYY-MM-DD. One reflection per day (saving again updates it). */
  date: string;
  /** 1-10 */
  mood: number;
  /** 1-10: how sure you feel about your material. */
  confidence: number;
  energy: number;
  stress: number;
  sleepHours: number;
  wentWell: string;
  toFix: string;
  createdAt: number;
  updatedAt: number;
}

export type ReflectionInput = Omit<Reflection, 'id' | 'createdAt' | 'updatedAt' | 'date'> & { date?: string };

export const MAX_REFLECTIONS = 730;
const TEXT_MAX = 1500;

const clampInt = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Coerce stored/untrusted data into a Reflection, or null when it is unusable. */
export function normalizeReflection(raw: unknown): Reflection | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const date = typeof r.date === 'string' && DATE_RE.test(r.date) ? r.date : null;
  if (!date) return null;
  const createdAt = typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : Date.parse(date) || 0;
  return {
    id: typeof r.id === 'string' && r.id ? r.id : `ref-${date}`,
    date,
    mood: clampInt(r.mood, 1, 10, 5),
    confidence: clampInt(r.confidence, 1, 10, 5),
    energy: clampInt(r.energy, 1, 10, 5),
    stress: clampInt(r.stress, 1, 10, 5),
    sleepHours: Math.min(14, Math.max(0, Math.round((Number(r.sleepHours) || 0) * 2) / 2)),
    wentWell: typeof r.wentWell === 'string' ? r.wentWell.slice(0, TEXT_MAX) : '',
    toFix: typeof r.toFix === 'string' ? r.toFix.slice(0, TEXT_MAX) : '',
    createdAt,
    updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : createdAt,
  };
}

export function normalizeReflections(raw: unknown): Reflection[] {
  const arr = Array.isArray(raw) ? raw : [];
  const byDate = new Map<string, Reflection>();
  for (const item of arr) {
    const r = normalizeReflection(item);
    if (r) byDate.set(r.date, r);
  }
  return sortReflections([...byDate.values()]).slice(0, MAX_REFLECTIONS);
}

/** Newest day first. */
export function sortReflections(list: readonly Reflection[]): Reflection[] {
  return [...list].sort((a, b) => b.date.localeCompare(a.date));
}

/** Add today's (or `input.date`'s) reflection; an existing entry for that day is updated in place. */
export function upsertReflection(list: readonly Reflection[], input: ReflectionInput, now = Date.now()): { list: Reflection[]; updated: boolean; entry: Reflection } {
  const date = input.date && DATE_RE.test(input.date) ? input.date : todayKey(new Date(now));
  const existing = list.find(r => r.date === date);
  const entry = normalizeReflection({
    ...input,
    date,
    id: existing?.id ?? `ref-${now.toString(36)}`,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  })!;
  const rest = list.filter(r => r.date !== date);
  return { list: sortReflections([entry, ...rest]).slice(0, MAX_REFLECTIONS), updated: !!existing, entry };
}

export function removeReflection(list: readonly Reflection[], id: string): Reflection[] {
  return list.filter(r => r.id !== id);
}

export interface ReflectionSummary {
  count: number;
  avgMood: number;
  avgConfidence: number;
  avgEnergy: number;
  avgStress: number;
  avgSleep: number;
  /** Second half minus first half of the window for mood (positive = improving); 0 when too few entries. */
  moodTrend: number;
  /** Most recent "what to fix" lines, de-duplicated. */
  recurringFixes: string[];
}

const avg = (xs: number[]): number => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : 0);

/** Summary of the latest `window` entries (newest-first input). */
export function summarizeReflections(list: readonly Reflection[], window = 7): ReflectionSummary {
  const recent = sortReflections(list).slice(0, window);
  const chronological = [...recent].reverse();
  let moodTrend = 0;
  if (chronological.length >= 4) {
    const half = Math.floor(chronological.length / 2);
    moodTrend = Math.round((avg(chronological.slice(-half).map(r => r.mood)) - avg(chronological.slice(0, half).map(r => r.mood))) * 10) / 10;
  }
  const fixes: string[] = [];
  for (const r of recent) {
    const line = r.toFix.trim().split('\n')[0]?.trim();
    if (line && !fixes.some(f => f.toLowerCase() === line.toLowerCase())) fixes.push(line.slice(0, 120));
  }
  return {
    count: recent.length,
    avgMood: avg(recent.map(r => r.mood)),
    avgConfidence: avg(recent.map(r => r.confidence)),
    avgEnergy: avg(recent.map(r => r.energy)),
    avgStress: avg(recent.map(r => r.stress)),
    avgSleep: avg(recent.map(r => r.sleepHours)),
    moodTrend,
    recurringFixes: fixes.slice(0, 3),
  };
}

/** Well-being advice from the summary (ported from the old coach rules, extended with confidence/sleep). */
export function reflectionAdvice(s: ReflectionSummary): string[] {
  if (s.count < 2) return ['Log at least 2 reflections to unlock well-being advice.'];
  const out: string[] = [];
  if (s.avgStress >= 7) out.push('Stress has been high. Cut tomorrow\'s target by a third, add a short walk or breathing break, and protect your sleep.');
  if (s.avgSleep > 0 && s.avgSleep < 6.5) out.push(`You average ${s.avgSleep}h of sleep. Memory consolidates during sleep, so an earlier night beats a late cram.`);
  if (s.avgEnergy <= 4) out.push('Energy is low. Put your hardest topic in the first 30 minutes after you feel most awake and keep sessions short (25 min).');
  if (s.avgConfidence <= 4) out.push('Confidence is low. Run a quick self-quiz on something you know to rebuild momentum, then tackle one weak topic.');
  else if (s.avgConfidence >= 8 && s.avgMood >= 7) out.push('You feel confident. Test that with a timed practice question set so the confidence is earned, not assumed.');
  if (s.moodTrend <= -1.5) out.push('Mood is trending down this week. Consider a lighter day and tell someone how it is going.');
  else if (s.moodTrend >= 1.5) out.push('Mood is trending up. Note what changed this week and repeat it.');
  if (s.recurringFixes.length) out.push(`Your recent "to fix" notes: ${s.recurringFixes.join('; ')}. Pick one and give it a specific time slot.`);
  if (!out.length) out.push('Balance looks steady. Keep logging so patterns show up early.');
  return out;
}

/** Plain-language one-liner for a log row. */
export function describeMood(mood: number): string {
  return mood >= 8 ? 'great' : mood >= 6 ? 'good' : mood >= 4 ? 'okay' : 'low';
}
