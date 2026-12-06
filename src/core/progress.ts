/**
 * Shared XP / activity layer so every module feeds the same profile, streak
 * and analytics instead of keeping private scoreboards.
 */
import { state } from './state.js';
import { lsGet, lsSet, todayKey } from './util.js';

const ACTIVITY_KEY = 'studyhub_v2_activity';
const MODULE_PREFIX = 'studyhub_v2_mod_';

export interface DayActivity {
  xp: number;
  answers: number;
  correct: number;
  minutes: number;
  /** Per-module XP, for "where did my time go" breakdowns. */
  byModule: Record<string, number>;
}

type ActivityLog = Record<string, DayActivity>;
type Listener = () => void;
const listeners = new Set<Listener>();

function emptyDay(): DayActivity {
  return { xp: 0, answers: 0, correct: 0, minutes: 0, byModule: {} };
}

function load(): ActivityLog {
  return lsGet<ActivityLog>(ACTIVITY_KEY, {});
}

function update(fn: (day: DayActivity) => void): void {
  const log = load();
  const key = todayKey();
  const day = log[key] ?? emptyDay();
  fn(day);
  log[key] = day;
  // Keep ~1 year so storage stays small.
  const keys = Object.keys(log).sort();
  while (keys.length > 366) delete log[keys.shift()!];
  lsSet(ACTIVITY_KEY, log);
  listeners.forEach(l => l());
}

export const progress = {
  /** Award XP to the profile and log it against a module (e.g. 'mastery'). */
  award(xp: number, module: string): void {
    if (xp <= 0) return;
    state.addXP(xp);
    update(d => {
      d.xp += xp;
      d.byModule[module] = (d.byModule[module] ?? 0) + xp;
    });
  },

  /** Log answered items (for accuracy stats). */
  answered(correct: boolean, n = 1): void {
    update(d => {
      d.answers += n;
      if (correct) d.correct += n;
    });
  },

  /** Log study time in minutes (fractions ok). */
  minutes(m: number): void {
    if (m > 0) update(d => void (d.minutes += m));
  },

  today(): DayActivity {
    return load()[todayKey()] ?? emptyDay();
  },

  history(days = 30): Array<{ date: string } & DayActivity> {
    const log = load();
    const out: Array<{ date: string } & DayActivity> = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = todayKey(d);
      out.push({ date: key, ...(log[key] ?? emptyDay()) });
    }
    return out;
  },

  /** Consecutive days (ending today or yesterday) with any activity. */
  streakDays(): number {
    const log = load();
    let streak = 0;
    const d = new Date();
    if (!(log[todayKey(d)]?.xp > 0)) d.setDate(d.getDate() - 1);
    while (log[todayKey(d)]?.xp > 0) {
      streak++;
      d.setDate(d.getDate() - 1);
    }
    return streak;
  },

  subscribe(fn: Listener): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  /** Small per-module persisted blobs (settings, unlocked levels…). Not for big data — use db for that. */
  moduleGet<T>(name: string, fallback: T): T {
    return lsGet<T>(MODULE_PREFIX + name, fallback);
  },

  moduleSet(name: string, value: unknown): void {
    lsSet(MODULE_PREFIX + name, value);
  },
};

/** Level curve shared everywhere: level n needs n*100 total XP more than n-1. */
export function levelFromXp(xp: number): { level: number; into: number; needed: number } {
  let level = 1;
  let remaining = Math.max(0, xp);
  while (remaining >= level * 100) {
    remaining -= level * 100;
    level++;
  }
  return { level, into: remaining, needed: level * 100 };
}
