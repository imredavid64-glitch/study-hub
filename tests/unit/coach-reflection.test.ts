import { describe, expect, it } from 'vitest';
import {
  MAX_REFLECTIONS,
  normalizeReflection,
  normalizeReflections,
  reflectionAdvice,
  removeReflection,
  summarizeReflections,
  upsertReflection,
  type Reflection,
  type ReflectionInput,
} from '../../src/features/coach/reflection';
import { coachStore, ESSAYS_DOC, PREFS_DOC, REFLECTIONS_DOC } from '../../src/features/coach/store';
import { db } from '../../src/core/db';

const NOW = new Date(2026, 5, 15, 21, 0).getTime();
const input = (over: Partial<ReflectionInput> = {}): ReflectionInput => ({
  mood: 6, confidence: 5, energy: 6, stress: 4, sleepHours: 7, wentWell: 'Did the questions', toFix: 'Start earlier', ...over,
});

describe('upsertReflection', () => {
  it('adds a reflection for today', () => {
    const { list, updated, entry } = upsertReflection([], input(), NOW);
    expect(updated).toBe(false);
    expect(list).toHaveLength(1);
    expect(entry.date).toBe('2026-06-15');
    expect(entry.createdAt).toBe(NOW);
  });

  it('updates in place when saving again the same day', () => {
    const first = upsertReflection([], input(), NOW);
    const second = upsertReflection(first.list, input({ mood: 9, wentWell: 'Great' }), NOW + 60_000);
    expect(second.updated).toBe(true);
    expect(second.list).toHaveLength(1);
    expect(second.entry.id).toBe(first.entry.id);
    expect(second.entry.mood).toBe(9);
    expect(second.entry.createdAt).toBe(NOW);
    expect(second.entry.updatedAt).toBe(NOW + 60_000);
  });

  it('keeps newest day first and honours an explicit valid date', () => {
    let list: Reflection[] = [];
    list = upsertReflection(list, input({ date: '2026-06-10' }), NOW).list;
    list = upsertReflection(list, input(), NOW).list;
    list = upsertReflection(list, input({ date: 'bad-date' }), NOW).list; // falls back to today
    expect(list.map(r => r.date)).toEqual(['2026-06-15', '2026-06-10']);
  });

  it('clamps numbers and trims overlong text', () => {
    const { entry } = upsertReflection([], input({ mood: 99, stress: -5, sleepHours: 40, wentWell: 'x'.repeat(5000) }), NOW);
    expect(entry.mood).toBe(10);
    expect(entry.stress).toBe(1);
    expect(entry.sleepHours).toBe(14);
    expect(entry.wentWell).toHaveLength(1500);
  });

  it('removes by id and caps the list', () => {
    const { list, entry } = upsertReflection([], input(), NOW);
    expect(removeReflection(list, entry.id)).toEqual([]);
    const many = Array.from({ length: MAX_REFLECTIONS + 10 }, (_, i) => ({ date: new Date(2000, 0, 1 + i).toISOString().slice(0, 10), mood: 5 }));
    expect(normalizeReflections(many)).toHaveLength(MAX_REFLECTIONS);
  });
});

describe('normalizeReflection(s)', () => {
  it('rejects junk and dedupes by date', () => {
    expect(normalizeReflection(null)).toBeNull();
    expect(normalizeReflection({ date: 'yesterday' })).toBeNull();
    expect(normalizeReflection({ date: '2026-01-01' })!.mood).toBe(5);
    const list = normalizeReflections([{ date: '2026-01-01', mood: 3 }, { date: '2026-01-01', mood: 8 }, 7, { date: '2026-01-02' }]);
    expect(list.map(r => r.date)).toEqual(['2026-01-02', '2026-01-01']);
    expect(list[1].mood).toBe(8);
    expect(normalizeReflections('x')).toEqual([]);
  });
});

describe('summaries and advice', () => {
  const mk = (day: number, over: Partial<ReflectionInput> = {}): Reflection =>
    upsertReflection([], input({ date: `2026-06-${String(day).padStart(2, '0')}`, ...over }), NOW).entry;

  it('averages the window and detects the mood trend', () => {
    const list = [mk(1, { mood: 3 }), mk(2, { mood: 3 }), mk(3, { mood: 8 }), mk(4, { mood: 8 })];
    const s = summarizeReflections(list);
    expect(s.count).toBe(4);
    expect(s.avgMood).toBe(5.5);
    expect(s.moodTrend).toBe(5);
    expect(summarizeReflections([mk(1)]).moodTrend).toBe(0);
  });

  it('collects distinct recent fixes', () => {
    const s = summarizeReflections([mk(1, { toFix: 'Sleep more\nand more' }), mk(2, { toFix: 'sleep more' }), mk(3, { toFix: 'Phone away' })]);
    expect(s.recurringFixes.map(f => f.toLowerCase())).toEqual(['phone away', 'sleep more']);
  });

  it('gives targeted advice', () => {
    const stressed = summarizeReflections([mk(1, { stress: 9, sleepHours: 5 }), mk(2, { stress: 8, sleepHours: 5 })]);
    const text = reflectionAdvice(stressed).join(' ');
    expect(text).toMatch(/Stress has been high/);
    expect(text).toMatch(/5h of sleep/);
    expect(reflectionAdvice(summarizeReflections([mk(1)]))[0]).toMatch(/at least 2/);
  });
});

describe('coachStore (db misc collection)', () => {
  it('round-trips reflections and keeps the documented doc ids', async () => {
    const { list } = upsertReflection([], input(), NOW);
    await coachStore.saveReflections(list);
    expect(await coachStore.loadReflections()).toEqual(list);
    const raw = await db.get<{ version: number; items: unknown[] }>('misc', REFLECTIONS_DOC);
    expect(raw?.version).toBe(1);
    expect(REFLECTIONS_DOC).toBe('coach-reflections-v1');
    expect(ESSAYS_DOC).toBe('coach-essays-v1');
  });

  it('survives corrupt documents and defaults prefs to AI on', async () => {
    await db.put('misc', REFLECTIONS_DOC, { version: 1, items: 'garbage' });
    expect(await coachStore.loadReflections()).toEqual([]);
    await db.put('misc', ESSAYS_DOC, 42);
    expect(await coachStore.loadEssays()).toEqual([]);
    await db.put('misc', PREFS_DOC, undefined);
    expect((await coachStore.loadPrefs()).useAI).toBe(true);
    await coachStore.savePrefs({ useAI: false });
    expect((await coachStore.loadPrefs()).useAI).toBe(false);
  });
});
