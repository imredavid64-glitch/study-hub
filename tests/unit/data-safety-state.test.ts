import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { STORAGE_KEYS } from '../../src/core/config.js';
import { lsGet } from '../../src/core/util.js';

/** Map-backed localStorage (tests/setup.ts only installs vi.fn() stubs). */
function makeStorage(opts: { quotaKeys?: string[]; failAll?: boolean } = {}) {
  const data = new Map<string, string>();
  const storage = {
    data,
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => {
      if (opts.failAll || opts.quotaKeys?.includes(k)) throw new DOMException('quota', 'QuotaExceededError');
      data.set(k, String(v));
    },
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
  };
  return storage;
}

const realStorage = window.localStorage;
let storage: ReturnType<typeof makeStorage>;

async function freshState() {
  vi.resetModules();
  const mod = await import('../../src/core/state.js');
  return mod.state;
}

function installStorage(opts?: Parameters<typeof makeStorage>[0]) {
  storage = makeStorage(opts);
  (window as unknown as { localStorage: unknown }).localStorage = storage;
}

describe('state persistence data safety', () => {
  beforeEach(() => {
    installStorage();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    (window as unknown as { localStorage: unknown }).localStorage = realStorage;
    vi.restoreAllMocks();
  });

  it('a corrupt key does not stop the other keys from loading', async () => {
    storage.data.set(STORAGE_KEYS.SETTINGS, '{not json');
    storage.data.set(STORAGE_KEYS.TASKS, JSON.stringify([{ id: 't1', title: 'kept' }]));
    storage.data.set(STORAGE_KEYS.NOTES, JSON.stringify([{ id: 'n1', title: 'kept note' }]));
    const s = await freshState();
    expect(s.getState().tasks.map(t => t.id)).toEqual(['t1']);
    expect(s.getState().notes.map(n => n.id)).toEqual(['n1']);
    s.destroy();
  });

  it('keeps a copy of corrupt data before it is overwritten', async () => {
    storage.data.set(STORAGE_KEYS.GOALS, '[{"id":"g1",');
    const s = await freshState();
    s.persist();
    expect(storage.data.get(`${STORAGE_KEYS.GOALS}__corrupt`)).toBe('[{"id":"g1",');
    s.destroy();
  });

  it('ignores valid JSON of the wrong shape instead of crashing later', async () => {
    storage.data.set(STORAGE_KEYS.TASKS, '{"oops":1}');
    storage.data.set(STORAGE_KEYS.GOALS, 'null');
    const s = await freshState();
    expect(Array.isArray(s.getState().tasks)).toBe(true);
    expect(Array.isArray(s.getState().goals)).toBe(true);
    s.destroy();
  });

  it('one key hitting the quota does not stop the other keys from being saved', async () => {
    const s = await freshState();
    storage.data.clear();
    const failing = installQuota(STORAGE_KEYS.SESSIONS);
    s.addGoal({ title: 'G', subject: 'Math', deadline: Date.now() + 1, targetHours: 1, priority: 'low', status: 'active', progress: 0, milestones: [] });
    expect(s.persist()).toBe(false);
    expect(failing.data.has(STORAGE_KEYS.SESSIONS)).toBe(false);
    expect(failing.data.has(STORAGE_KEYS.GOALS)).toBe(true);
    expect(failing.data.has(STORAGE_KEYS.TASKS)).toBe(true);
    expect(failing.data.has(STORAGE_KEYS.CALIBRATION)).toBe(true);
    s.destroy();
  });

  it('setCurrentTab and setOnboardingStep do not throw when storage is full or blocked', async () => {
    const s = await freshState();
    installStorage({ failAll: true });
    expect(() => s.setCurrentTab('plan')).not.toThrow();
    expect(() => s.setOnboardingStep(3)).not.toThrow();
    expect(s.getState().currentTab).toBe('plan');
    expect(s.getState().onboardingStep).toBe(3);
    s.destroy();
  });

  it('the user profile survives a reload instead of becoming the demo user', async () => {
    const s = await freshState();
    s.setUser({
      id: 'u-real', name: 'Dana', major: 'Biology', weeklyTargetHours: 9, targetGpa: 3.5, subjects: ['Biology'],
      interests: '', learningStyle: 'mixed', difficulties: '', goals: '', xp: 42, currentStreak: 1, longestStreak: 2,
      totalStudyMinutes: 5, createdAt: 1, updatedAt: 1,
    });
    s.setOnboardingStep(3);
    s.destroy();
    const reloaded = await freshState();
    expect(reloaded.getState().user?.name).toBe('Dana');
    expect(reloaded.getState().user?.xp).toBe(42);
    reloaded.destroy();
  });

  it('reset() forgets the profile and onboarding flag', async () => {
    const s = await freshState();
    s.setOnboardingStep(3);
    s.persist();
    expect(storage.data.get(STORAGE_KEYS.ONBOARDING_COMPLETE)).toBe('true');
    s.reset();
    expect(storage.data.has(STORAGE_KEYS.ONBOARDING_COMPLETE)).toBe(false);
    expect(storage.data.has(STORAGE_KEYS.USER)).toBe(false);
    s.destroy();
    const reloaded = await freshState();
    expect(reloaded.getState().onboardingStep).toBe(0);
    expect(reloaded.getState().user).toBeNull();
    reloaded.destroy();
  });

  it('flushes to storage when the page is hidden', async () => {
    const s = await freshState();
    storage.data.clear();
    s.addGoal({ title: 'Flush me', subject: 'Math', deadline: Date.now() + 1, targetHours: 1, priority: 'low', status: 'active', progress: 0, milestones: [] });
    window.dispatchEvent(new Event('pagehide'));
    expect(storage.data.get(STORAGE_KEYS.GOALS)).toContain('Flush me');
    s.destroy();
  });
});

function installQuota(key: string) {
  installStorage({ quotaKeys: [key] });
  return storage;
}

describe('lsGet shape guard', () => {
  beforeEach(() => installStorage());
  afterEach(() => {
    (window as unknown as { localStorage: unknown }).localStorage = realStorage;
  });

  it('returns the fallback for null, wrong-type, and corrupt values', () => {
    storage.data.set('a', 'null');
    storage.data.set('b', '[1,2]');
    storage.data.set('c', '"str"');
    storage.data.set('d', '{broken');
    expect(lsGet<Record<string, number>>('a', {})).toEqual({});
    expect(lsGet<Record<string, number>>('b', {})).toEqual({});
    expect(lsGet<number[]>('c', [])).toEqual([]);
    expect(lsGet<number>('d', 7)).toBe(7);
  });

  it('still returns well-formed values, including for null fallbacks', () => {
    storage.data.set('a', '{"x":1}');
    storage.data.set('b', '"voice-uri"');
    storage.data.set('c', '3');
    expect(lsGet<Record<string, number>>('a', {})).toEqual({ x: 1 });
    expect(lsGet<string | null>('b', null)).toBe('voice-uri');
    expect(lsGet<number>('c', 1)).toBe(3);
  });
});
