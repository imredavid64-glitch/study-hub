import { describe, expect, it } from 'vitest';
import type { StudySession } from '../../src/core/types';
import { bucketOf, computeInsights, computeStreaks } from '../../src/features/coach/insights';
import { buildSessionPayload, filterSessions, subjectsOf, totalsOf } from '../../src/features/coach/sessions';

// Local-time dates so the tests do not depend on the machine's timezone.
const NOW = new Date(2026, 5, 15, 20, 0).getTime(); // Mon 15 Jun 2026, 20:00
const at = (daysAgo: number, hour: number): number => new Date(2026, 5, 15 - daysAgo, hour, 0).getTime();

let n = 0;
function session(daysAgo: number, hour: number, subject: string, minutes: number, quality: number): StudySession {
  return {
    id: `s${n++}`,
    userId: 'u',
    subject,
    mode: 'notes',
    plannedMinutes: minutes,
    actualMinutes: minutes,
    quality: quality as StudySession['quality'],
    startedAt: at(daysAgo, hour),
    createdAt: at(daysAgo, hour),
  };
}

describe('bucketOf', () => {
  it('maps hours to parts of the day', () => {
    expect(bucketOf(at(0, 4))).toBe('night');
    expect(bucketOf(at(0, 5))).toBe('morning');
    expect(bucketOf(at(0, 11))).toBe('morning');
    expect(bucketOf(at(0, 12))).toBe('afternoon');
    expect(bucketOf(at(0, 17))).toBe('evening');
    expect(bucketOf(at(0, 22))).toBe('night');
  });
});

describe('computeStreaks', () => {
  it('counts consecutive days ending today', () => {
    const s = [session(0, 9, 'A', 30, 7), session(1, 9, 'A', 30, 7), session(2, 9, 'A', 30, 7), session(5, 9, 'A', 30, 7)];
    expect(computeStreaks(s, NOW)).toEqual({ current: 3, longest: 3 });
  });

  it('keeps the streak alive if the last session was yesterday', () => {
    expect(computeStreaks([session(1, 9, 'A', 30, 7), session(2, 9, 'A', 30, 7)], NOW).current).toBe(2);
  });

  it('is zero once a day is missed, and tracks the longest run', () => {
    const s = [session(2, 9, 'A', 30, 7), session(3, 9, 'A', 30, 7), session(4, 9, 'A', 30, 7), session(8, 9, 'A', 30, 7)];
    expect(computeStreaks(s, NOW)).toEqual({ current: 0, longest: 3 });
  });

  it('counts several sessions on one day once and handles empty input', () => {
    expect(computeStreaks([session(0, 8, 'A', 10, 5), session(0, 18, 'A', 10, 5)], NOW)).toEqual({ current: 1, longest: 1 });
    expect(computeStreaks([], NOW)).toEqual({ current: 0, longest: 0 });
  });
});

describe('computeInsights', () => {
  const fixture = [
    session(0, 9, 'Maths', 60, 9),
    session(1, 10, 'Maths', 45, 8),
    session(2, 9, 'Maths', 50, 9),
    session(3, 21, 'Biology', 30, 4),
    session(4, 22, 'Biology', 30, 5),
    session(5, 14, 'Maths', 40, 6),
    session(20, 9, 'History', 30, 7),
  ];
  const i = computeInsights(fixture, { now: NOW });

  it('totals sessions, minutes and quality', () => {
    expect(i.totalSessions).toBe(7);
    expect(i.totalMinutes).toBe(285);
    expect(i.avgQuality).toBeCloseTo(6.9, 1);
  });

  it('finds the best time of day by average quality', () => {
    expect(i.bestBucket?.bucket).toBe('morning');
    expect(i.bestBucket?.avgQuality).toBeCloseTo(8.3, 1);
    expect(i.buckets.find(b => b.bucket === 'night')!.sessions).toBe(1); // 22:00 counts as night
  });

  it('needs two sessions in a bucket before naming a best time', () => {
    const one = computeInsights([session(0, 9, 'A', 30, 9), session(1, 14, 'A', 30, 5)], { now: NOW });
    expect(one.bestBucket).toBeNull();
  });

  it('computes subject shares, weekly minutes and streak', () => {
    expect(i.subjects[0].subject).toBe('Maths');
    expect(i.subjects[0].share).toBe(Math.round((195 / 285) * 100));
    expect(i.subjects.reduce((s, x) => s + x.share, 0)).toBeGreaterThanOrEqual(99);
    expect(i.subjects.find(s => s.subject === 'History')!.daysSince).toBe(20);
    expect(i.minutesLast7).toBe(255);
    expect(i.minutesPrev7).toBe(0);
    expect(i.currentStreak).toBe(6);
  });

  it('produces concrete, prioritised next actions', () => {
    expect(i.nextActions.length).toBeGreaterThan(0);
    expect(i.nextActions.length).toBeLessThanOrEqual(5);
    const joined = i.nextActions.join('\n');
    expect(joined).toMatch(/History has not been touched for 20 days/);
    expect(joined).toMatch(/Biology sessions average quality 4\.5\/10/);
    expect(joined).toMatch(/best in the morning/i);
  });

  it('flags an over-concentrated subject', () => {
    const lopsided = [session(0, 9, 'Maths', 120, 8), session(1, 9, 'Maths', 120, 8), session(2, 9, 'Art', 20, 8)];
    const out = computeInsights(lopsided, { now: NOW });
    expect(out.nextActions.join('\n')).toMatch(/of your time goes to Maths/);
  });

  it('tells a lapsed student to restart', () => {
    const out = computeInsights([session(10, 9, 'Maths', 30, 7)], { now: NOW });
    expect(out.currentStreak).toBe(0);
    expect(out.nextActions[0]).toMatch(/not studied in 10 days/);
  });

  it('handles no sessions and ignores invalid rows', () => {
    const empty = computeInsights([], { now: NOW });
    expect(empty.totalSessions).toBe(0);
    expect(empty.nextActions[0]).toMatch(/first study session/);
    const bad = computeInsights([{ ...session(0, 9, 'A', 30, 5), startedAt: NaN }], { now: NOW });
    expect(bad.totalSessions).toBe(0);
  });

  it('adds reflection-based advice when reflections are present', () => {
    const refl = [1, 2, 3].map(d => ({
      id: `r${d}`, date: `2026-06-${15 - d}`, mood: 5, confidence: 5, energy: 5, stress: 9, sleepHours: 5, wentWell: '', toFix: '', createdAt: 0, updatedAt: 0,
    }));
    const out = computeInsights(fixture, { now: NOW, reflections: refl });
    expect(out.nextActions.join('\n')).toMatch(/Stress has been high|sleep/i);
  });
});

describe('session logging helpers', () => {
  it('validates the form', () => {
    const bad = buildSessionPayload({ subject: ' ', method: 'reading', minutes: 0, quality: 11 });
    expect(bad.ok).toBe(false);
    expect(Object.keys(bad.errors).sort()).toEqual(['minutes', 'quality', 'subject']);
    expect(buildSessionPayload({ subject: 'A', method: 'x', minutes: 900, quality: 5 }).errors.minutes).toMatch(/12 hours/);
  });

  it('builds a payload with start time derived from the end time and mapped mode', () => {
    const r = buildSessionPayload({ subject: ' Maths ', topic: ' ', method: 'flashcards', minutes: 45.4, quality: 7.6, notes: ' hi ', endedAt: NOW }, NOW);
    expect(r.ok).toBe(true);
    expect(r.payload).toMatchObject({ subject: 'Maths', topic: undefined, mode: 'cards', actualMinutes: 45, plannedMinutes: 45, quality: 8, notes: 'hi', endedAt: NOW, startedAt: NOW - 45 * 60_000 });
  });

  it('defaults unknown methods to custom and ignores a future end time', () => {
    const r = buildSessionPayload({ subject: 'A', method: '???', minutes: 10, quality: 5, endedAt: NOW + 3_600_000 }, NOW);
    expect(r.payload!.mode).toBe('custom');
    expect(r.payload!.endedAt).toBe(NOW);
  });

  it('lists subjects, filters and totals', () => {
    const list = [session(2, 9, 'Maths', 30, 6), session(0, 9, 'Biology', 60, 8), session(1, 9, 'maths', 30, 8)];
    expect(subjectsOf(list)).toEqual(['Biology', 'maths']);
    expect(filterSessions(list, 'MATHS')).toHaveLength(2);
    expect(filterSessions(list, 'all')[0].subject).toBe('Biology');
    expect(totalsOf(list)).toEqual({ count: 3, minutes: 120, avgQuality: 7.3 });
    expect(totalsOf([])).toEqual({ count: 0, minutes: 0, avgQuality: 0 });
  });
});
