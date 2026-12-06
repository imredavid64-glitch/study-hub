import { describe, it, expect } from 'vitest';
import { calculateLoopDuration, generateShadowingTimeline, compareShadowing, DEFAULT_SHADOWING_SETTINGS, SHADOWING_RATES, SHADOWING_REPEATS, type ShadowingSettings, type StudyItem } from '../../src/features/speak/shadowing.js';

describe('speak shadowing', () => {
  const createTestItem = (prompt: string): StudyItem => ({
    id: 'test-1',
    prompt,
    answer: 'Test answer',
  });

  describe('calculateLoopDuration', () => {
    it('calculates duration for short phrase', () => {
      const item = createTestItem('Hello world');
      const duration = calculateLoopDuration(item, DEFAULT_SHADOWING_SETTINGS);
      // ~2 words at 150 wpm = 0.8s at 1.0x, at 0.7x = ~1.14s per rep
      // 3 reps + 2 pauses of 1500ms = ~3.4s + 3s = ~6.4s
      expect(duration).toBeGreaterThan(5000);
      expect(duration).toBeLessThan(10000);
    });

    it('calculates duration for longer phrase', () => {
      const item = createTestItem('This is a much longer phrase with many words to practice shadowing');
      const duration = calculateLoopDuration(item, DEFAULT_SHADOWING_SETTINGS);
      // ~13 words at 150 wpm = 5.2s at 1.0x, at 0.7x = ~7.4s per rep
      // 3 reps + 2 pauses = ~22s + 3s = ~25s
      expect(duration).toBeGreaterThan(20000);
      expect(duration).toBeLessThan(40000);
    });

    it('respects rate setting', () => {
      const item = createTestItem('Hello world this is a test');
      const slowSettings: ShadowingSettings = { ...DEFAULT_SHADOWING_SETTINGS, rate: 0.5 };
      const fastSettings: ShadowingSettings = { ...DEFAULT_SHADOWING_SETTINGS, rate: 1.0 };

      const slowDuration = calculateLoopDuration(item, slowSettings);
      const fastDuration = calculateLoopDuration(item, fastSettings);

      expect(slowDuration).toBeGreaterThan(fastDuration);
    });

    it('respects repeat count', () => {
      const item = createTestItem('Hello world');
      const fewReps: ShadowingSettings = { ...DEFAULT_SHADOWING_SETTINGS, repeatCount: 1 };
      const manyReps: ShadowingSettings = { ...DEFAULT_SHADOWING_SETTINGS, repeatCount: 5 };

      const fewDuration = calculateLoopDuration(item, fewReps);
      const manyDuration = calculateLoopDuration(item, manyReps);

      expect(manyDuration).toBeGreaterThan(fewDuration);
    });

    it('respects pause setting', () => {
      const item = createTestItem('Hello world');
      const shortPause: ShadowingSettings = { ...DEFAULT_SHADOWING_SETTINGS, pauseMs: 500 };
      const longPause: ShadowingSettings = { ...DEFAULT_SHADOWING_SETTINGS, pauseMs: 3000 };

      const shortDuration = calculateLoopDuration(item, shortPause);
      const longDuration = calculateLoopDuration(item, longPause);

      expect(longDuration).toBeGreaterThan(shortDuration);
    });
  });

  describe('generateShadowingTimeline', () => {
    it('generates correct number of events', () => {
      const item = createTestItem('Hello world');
      const timeline = generateShadowingTimeline(item, DEFAULT_SHADOWING_SETTINGS);

      // 3 play events + 2 pause events + 1 record-start + 1 record-end = 7
      expect(timeline.length).toBe(7);
    });

    it('has correct event types in order', () => {
      const item = createTestItem('Hello world');
      const timeline = generateShadowingTimeline(item, DEFAULT_SHADOWING_SETTINGS);

      expect(timeline[0].type).toBe('play');
      expect(timeline[1].type).toBe('pause');
      expect(timeline[2].type).toBe('play');
      expect(timeline[3].type).toBe('pause');
      expect(timeline[4].type).toBe('play');
      expect(timeline[5].type).toBe('record-start');
      expect(timeline[6].type).toBe('record-end');
    });

    it('assigns repetition numbers', () => {
      const item = createTestItem('Hello world');
      const timeline = generateShadowingTimeline(item, DEFAULT_SHADOWING_SETTINGS);

      const playEvents = timeline.filter(e => e.type === 'play');
      expect(playEvents[0].repetition).toBe(0);
      expect(playEvents[1].repetition).toBe(1);
      expect(playEvents[2].repetition).toBe(2);
    });

    it('times are monotonically increasing', () => {
      const item = createTestItem('Hello world this is a test');
      const timeline = generateShadowingTimeline(item, DEFAULT_SHADOWING_SETTINGS);

      for (let i = 1; i < timeline.length; i++) {
        expect(timeline[i].timeMs).toBeGreaterThanOrEqual(timeline[i - 1].timeMs);
      }
    });

    it('record-end is after record-start', () => {
      const item = createTestItem('Hello world');
      const timeline = generateShadowingTimeline(item, DEFAULT_SHADOWING_SETTINGS);

      const recordStart = timeline.find(e => e.type === 'record-start')!;
      const recordEnd = timeline.find(e => e.type === 'record-end')!;
      expect(recordEnd.timeMs).toBeGreaterThan(recordStart.timeMs);
    });
  });

  describe('compareShadowing', () => {
    it('returns good score for matching timing', () => {
      const result = compareShadowing('hello world', 'hello world', 5000, 5000);
      expect(result.score).toBeGreaterThan(80);
      expect(result.feedback).toContain('Great timing');
      expect(result.timingDiffMs).toBe(0);
    });

    it('penalizes slower speech', () => {
      const result = compareShadowing('hello world', 'hello world', 5000, 7000); // 2s slower
      expect(result.score).toBeLessThan(85);
      expect(result.feedback).toContain('slower');
      expect(result.timingDiffMs).toBe(2000);
    });

    it('penalizes faster speech', () => {
      const result = compareShadowing('hello world', 'hello world', 5000, 3000); // 2s faster
      expect(result.score).toBeLessThan(85);
      expect(result.feedback).toContain('faster');
      expect(result.timingDiffMs).toBe(-2000);
    });

    it('caps penalty', () => {
      const result = compareShadowing('hello world', 'hello world', 5000, 15000); // 10s slower
      expect(result.score).toBeGreaterThanOrEqual(0);
      expect(result.score).toBeLessThanOrEqual(100);
    });
  });

  describe('constants', () => {
    it('has expected rates', () => {
      expect(SHADOWING_RATES).toEqual([0.5, 0.7, 1.0, 1.25]);
    });

    it('has expected repeat counts', () => {
      expect(SHADOWING_REPEATS).toEqual([1, 2, 3, 4, 5]);
    });

    it('has sensible defaults', () => {
      expect(DEFAULT_SHADOWING_SETTINGS.rate).toBe(0.7);
      expect(DEFAULT_SHADOWING_SETTINGS.repeatCount).toBe(3);
      expect(DEFAULT_SHADOWING_SETTINGS.pauseMs).toBe(1500);
      expect(DEFAULT_SHADOWING_SETTINGS.autoAdvance).toBe(false);
    });
  });
});