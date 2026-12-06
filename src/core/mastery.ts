/**
 * Mastery engine: per-item learning progress for any StudySet.
 *
 * Leitner-style boxes with session-aware scheduling (new → learning →
 * reviewing → mastered). Deliberately simple and explainable: a wrong answer
 * drops the item back so it returns within the session; a right one pushes
 * the next review out (10 min → 1 d → 3 d → 1 w → 2 w → 5 w).
 */
import { db } from './db.js';
import { progress } from './progress.js';
import { DAY_MS, clamp, shuffle } from './util.js';
import type { StudySet } from './library.js';

export type MasteryStage = 'new' | 'learning' | 'reviewing' | 'mastered';

export interface MasteryRecord {
  setId: string;
  itemId: string;
  /** 0 = just missed/new, 6 = deeply known. */
  box: number;
  due: number;
  seen: number;
  correct: number;
  wrong: number;
  streak: number;
  lapses: number;
  lastSeen: number;
  /** Rolling average response time in ms (0 until measured). */
  avgMs: number;
}

const INTERVALS_MS = [0, 10 * 60_000, DAY_MS, 3 * DAY_MS, 7 * DAY_MS, 14 * DAY_MS, 35 * DAY_MS];
export const MASTERED_BOX = 5;

const key = (setId: string, itemId: string) => `${setId}:${itemId}`;
const cache = new Map<string, Map<string, MasteryRecord>>();

export interface MasterySummary {
  total: number;
  new: number;
  learning: number;
  reviewing: number;
  mastered: number;
  due: number;
  /** 0–100, weights boxes so partial knowledge counts. */
  percent: number;
}

export interface QueueOptions {
  /** Include items not yet due (for extra practice). Default true. */
  includeFuture?: boolean;
  /** Max brand-new items per queue. Default 5 (don't flood the learner). */
  maxNew?: number;
}

export const mastery = {
  stage(rec: MasteryRecord | undefined): MasteryStage {
    if (!rec || rec.seen === 0) return 'new';
    if (rec.box >= MASTERED_BOX) return 'mastered';
    if (rec.box >= 2) return 'reviewing';
    return 'learning';
  },

  /** Load (and cache) every record for a set. */
  async load(setId: string): Promise<Map<string, MasteryRecord>> {
    const hit = cache.get(setId);
    if (hit) return hit;
    const entries = await db.entries<MasteryRecord>('mastery');
    const map = new Map<string, MasteryRecord>();
    for (const [k, rec] of entries) if (k.startsWith(`${setId}:`)) map.set(rec.itemId, rec);
    cache.set(setId, map);
    return map;
  },

  /**
   * Record an answer. `easy` = answered instantly/confidently (jumps a box
   * further). Awards XP through the shared progress layer.
   */
  async record(
    setId: string,
    itemId: string,
    result: { correct: boolean; ms?: number; easy?: boolean },
  ): Promise<MasteryRecord> {
    const recs = await mastery.load(setId);
    const now = Date.now();
    const prev = recs.get(itemId);
    const rec: MasteryRecord = prev
      ? { ...prev }
      : { setId, itemId, box: 0, due: now, seen: 0, correct: 0, wrong: 0, streak: 0, lapses: 0, lastSeen: now, avgMs: 0 };

    const wasMastered = rec.box >= MASTERED_BOX;
    rec.seen++;
    rec.lastSeen = now;
    if (result.ms && result.ms > 0) rec.avgMs = rec.avgMs ? Math.round(rec.avgMs * 0.7 + result.ms * 0.3) : Math.round(result.ms);

    if (result.correct) {
      rec.correct++;
      rec.streak++;
      rec.box = clamp(rec.box + (result.easy && rec.seen > 1 ? 2 : 1), 0, INTERVALS_MS.length - 1);
    } else {
      rec.wrong++;
      rec.streak = 0;
      if (rec.box >= 2) rec.lapses++;
      rec.box = rec.box >= MASTERED_BOX ? 2 : Math.max(0, rec.box - 2);
    }
    // First-time answers stay in the near-term loop so the learner sees them again this session.
    rec.due = now + INTERVALS_MS[rec.box];

    recs.set(itemId, rec);
    await db.put('mastery', key(setId, itemId), rec);

    progress.answered(result.correct);
    if (result.correct) progress.award(rec.box >= MASTERED_BOX && !wasMastered ? 10 : 2, 'mastery');
    return rec;
  },

  summary(set: StudySet, recs: Map<string, MasteryRecord>): MasterySummary {
    const now = Date.now();
    const s: MasterySummary = { total: set.items.length, new: 0, learning: 0, reviewing: 0, mastered: 0, due: 0, percent: 0 };
    let score = 0;
    for (const item of set.items) {
      const rec = recs.get(item.id);
      s[mastery.stage(rec)]++;
      if (rec && rec.seen > 0 && rec.due <= now) s.due++;
      score += rec ? Math.min(rec.box, MASTERED_BOX) / MASTERED_BOX : 0;
    }
    s.percent = s.total ? Math.round((score / s.total) * 100) : 0;
    return s;
  },

  /**
   * Ordered item ids for a study session: overdue reviews (most overdue
   * first), then items still being learned, then a few new ones, then the
   * rest as extra practice.
   */
  queue(set: StudySet, recs: Map<string, MasteryRecord>, size: number, opts: QueueOptions = {}): string[] {
    const now = Date.now();
    const maxNew = opts.maxNew ?? 5;
    const overdue: Array<[number, string]> = [];
    const learning: string[] = [];
    const fresh: string[] = [];
    const future: Array<[number, string]> = [];
    for (const item of set.items) {
      const rec = recs.get(item.id);
      if (!rec || rec.seen === 0) fresh.push(item.id);
      else if (rec.due <= now) {
        if (rec.box < 2) learning.push(item.id);
        else overdue.push([rec.due, item.id]);
      } else future.push([rec.due, item.id]);
    }
    overdue.sort((a, b) => a[0] - b[0]);
    future.sort((a, b) => a[0] - b[0]);
    const out = [
      ...shuffle(learning),
      ...overdue.map(o => o[1]),
      ...fresh.slice(0, maxNew),
      ...(opts.includeFuture === false ? [] : future.map(f => f[1])),
    ];
    return out.slice(0, size);
  },

  async reset(setId: string): Promise<void> {
    const recs = await mastery.load(setId);
    await Promise.all([...recs.keys()].map(id => db.delete('mastery', key(setId, id))));
    recs.clear();
  },

  /** Drop the in-memory cache (call after bulk external changes like import). */
  invalidate(setId?: string): void {
    if (setId) cache.delete(setId);
    else cache.clear();
  },
};
