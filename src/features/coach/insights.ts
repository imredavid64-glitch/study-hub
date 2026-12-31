/**
 * Performance Coach: turns the study-session log (and optional reflections)
 * into concrete observations and next actions. Pure and deterministic. All
 * day arithmetic uses the local calendar so results match what the user sees.
 */
import type { StudySession } from '../../core/types.js';
import { reflectionAdvice, summarizeReflections, type Reflection } from './reflection.js';

export type TimeBucket = 'morning' | 'afternoon' | 'evening' | 'night';

export interface BucketStat {
  bucket: TimeBucket;
  label: string;
  sessions: number;
  minutes: number;
  avgQuality: number;
}

export interface SubjectStat {
  subject: string;
  sessions: number;
  minutes: number;
  /** Share of all minutes, percent. */
  share: number;
  avgQuality: number;
  /** Whole days since the last session (0 = today). */
  daysSince: number;
}

export interface Insights {
  totalSessions: number;
  totalMinutes: number;
  avgQuality: number;
  minutesLast7: number;
  minutesPrev7: number;
  buckets: BucketStat[];
  /** Null until at least two sessions fall in one bucket. */
  bestBucket: BucketStat | null;
  subjects: SubjectStat[];
  currentStreak: number;
  longestStreak: number;
  nextActions: string[];
}

export interface InsightOptions {
  now?: number;
  reflections?: readonly Reflection[];
}

const BUCKET_LABELS: Record<TimeBucket, string> = {
  morning: 'Morning (5am-12pm)',
  afternoon: 'Afternoon (12-5pm)',
  evening: 'Evening (5-10pm)',
  night: 'Night (10pm-5am)',
};

export function bucketOf(ts: number): TimeBucket {
  const h = new Date(ts).getHours();
  if (h >= 5 && h < 12) return 'morning';
  if (h >= 12 && h < 17) return 'afternoon';
  if (h >= 17 && h < 22) return 'evening';
  return 'night';
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** Local midnight at the start of the day containing `ts`. */
function dayStart(ts: number): number {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Whole local calendar days from `a` to `b` (DST-safe). */
function daysBetween(a: number, b: number): number {
  const da = new Date(a);
  const db = new Date(b);
  const ua = Date.UTC(da.getFullYear(), da.getMonth(), da.getDate());
  const ub = Date.UTC(db.getFullYear(), db.getMonth(), db.getDate());
  return Math.round((ub - ua) / 86_400_000);
}

const validSession = (s: StudySession): boolean => !!s && Number.isFinite(s.startedAt) && Number.isFinite(s.actualMinutes) && s.actualMinutes >= 0;

/** Streaks over distinct study days. The current streak may end today or yesterday. */
export function computeStreaks(sessions: readonly StudySession[], now = Date.now()): { current: number; longest: number } {
  const days = [...new Set(sessions.filter(validSession).map(s => daysBetween(0, s.startedAt) - daysBetween(0, now)))].sort((a, b) => b - a);
  // `days` holds offsets from today: 0 = today, -1 = yesterday, ...
  if (!days.length) return { current: 0, longest: 0 };
  let longest = 1;
  let run = 1;
  for (let i = 1; i < days.length; i++) {
    run = days[i - 1] - days[i] === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  let current = 0;
  if (days[0] >= -1 && days[0] <= 0) {
    current = 1;
    for (let i = 1; i < days.length && days[i - 1] - days[i] === 1; i++) current++;
  }
  return { current, longest };
}

export function computeInsights(sessions: readonly StudySession[], opts: InsightOptions = {}): Insights {
  const now = opts.now ?? Date.now();
  const list = sessions.filter(validSession);
  const totalMinutes = list.reduce((s, x) => s + x.actualMinutes, 0);
  const quality = (xs: StudySession[]): number => (xs.length ? round1(xs.reduce((s, x) => s + (x.quality || 0), 0) / xs.length) : 0);

  const today = dayStart(now);
  const within = (s: StudySession, fromDays: number, toDays: number): boolean => {
    const age = daysBetween(s.startedAt, today);
    return age >= fromDays && age < toDays;
  };
  const minutesLast7 = list.filter(s => within(s, 0, 7)).reduce((a, s) => a + s.actualMinutes, 0);
  const minutesPrev7 = list.filter(s => within(s, 7, 14)).reduce((a, s) => a + s.actualMinutes, 0);

  const buckets: BucketStat[] = (Object.keys(BUCKET_LABELS) as TimeBucket[]).map(bucket => {
    const xs = list.filter(s => bucketOf(s.startedAt) === bucket);
    return { bucket, label: BUCKET_LABELS[bucket], sessions: xs.length, minutes: xs.reduce((a, s) => a + s.actualMinutes, 0), avgQuality: quality(xs) };
  });
  const eligible = buckets.filter(b => b.sessions >= 2);
  const bestBucket = eligible.length ? [...eligible].sort((a, b) => b.avgQuality - a.avgQuality || b.minutes - a.minutes || a.bucket.localeCompare(b.bucket))[0] : null;

  const bySubject = new Map<string, StudySession[]>();
  for (const s of list) {
    const key = (s.subject || 'General').trim() || 'General';
    bySubject.set(key, [...(bySubject.get(key) ?? []), s]);
  }
  const subjects: SubjectStat[] = [...bySubject.entries()]
    .map(([subject, xs]) => {
      const minutes = xs.reduce((a, s) => a + s.actualMinutes, 0);
      const last = Math.max(...xs.map(s => s.startedAt));
      return { subject, sessions: xs.length, minutes, share: totalMinutes ? Math.round((minutes / totalMinutes) * 100) : 0, avgQuality: quality(xs), daysSince: Math.max(0, daysBetween(last, now)) };
    })
    .sort((a, b) => b.minutes - a.minutes || a.subject.localeCompare(b.subject));

  const { current, longest } = computeStreaks(list, now);
  const base: Insights = {
    totalSessions: list.length,
    totalMinutes,
    avgQuality: quality(list),
    minutesLast7,
    minutesPrev7,
    buckets,
    bestBucket,
    subjects,
    currentStreak: current,
    longestStreak: longest,
    nextActions: [],
  };
  base.nextActions = buildNextActions(base, opts.reflections ?? []);
  return base;
}

/** Up to five concrete actions, most important first. */
function buildNextActions(i: Insights, reflections: readonly Reflection[]): string[] {
  const actions: string[] = [];
  if (i.totalSessions === 0) {
    actions.push('Log your first study session below. Even 20 minutes gives the coach something to work with.');
    return actions;
  }
  const lastDays = i.subjects.length ? Math.min(...i.subjects.map(s => s.daysSince)) : 0;
  if (i.currentStreak === 0) actions.push(`You have not studied in ${lastDays} day${lastDays === 1 ? '' : 's'}. Start with one 15-minute session today to restart your streak.`);
  else if (i.currentStreak < i.longestStreak) actions.push(`Day ${i.currentStreak} of your streak (best: ${i.longestStreak}). Study today to keep it alive.`);

  const neglected = i.subjects.filter(s => s.daysSince >= 7).sort((a, b) => b.daysSince - a.daysSince)[0];
  if (neglected && i.subjects.length > 1) actions.push(`${neglected.subject} has not been touched for ${neglected.daysSince} days. Book a 25-minute review of it before it fades.`);

  const weak = i.subjects.filter(s => s.sessions >= 2 && s.avgQuality < 6).sort((a, b) => a.avgQuality - b.avgQuality)[0];
  if (weak) actions.push(`${weak.subject} sessions average quality ${weak.avgQuality}/10. Switch to active recall (close the notes and quiz yourself) there.`);

  const top = i.subjects[0];
  if (top && i.subjects.length > 1 && top.share > 60) actions.push(`${top.share}% of your time goes to ${top.subject}. Move one session to ${i.subjects[i.subjects.length - 1].subject} this week.`);

  if (i.bestBucket) actions.push(`You study best in the ${i.bestBucket.bucket} (quality ${i.bestBucket.avgQuality}/10 over ${i.bestBucket.sessions} sessions). Schedule your hardest topic then.`);
  else if (i.totalSessions >= 2) actions.push('Log a few more sessions at different times of day and the coach will find your best study window.');

  if (i.minutesPrev7 > 0 && i.minutesLast7 < i.minutesPrev7 * 0.6) actions.push(`Study time is down to ${i.minutesLast7} min from ${i.minutesPrev7} min the week before. Add one extra short session to close the gap.`);
  else if (i.minutesLast7 === 0 && i.currentStreak > 0) actions.push('Nothing logged in the last 7 days; schedule two sessions this week.');

  if (i.avgQuality > 0 && i.avgQuality < 5.5 && !weak) actions.push(`Average session quality is ${i.avgQuality}/10. Try shorter blocks (25 min) with a clear goal for each.`);

  if (reflections.length) {
    const advice = reflectionAdvice(summarizeReflections(reflections));
    const first = advice.find(a => !a.startsWith('Log at least') && !a.startsWith('Balance looks'));
    if (first) actions.push(first);
  }
  if (!actions.length) actions.push('You are on track. Keep the rhythm and raise the challenge: add a timed practice set to your next session.');
  return actions.slice(0, 5);
}
