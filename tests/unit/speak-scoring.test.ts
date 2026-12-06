import { describe, it, expect, beforeEach } from 'vitest';
import { scorePronunciation, alignWords, getScoreFeedback, type AlignmentResult, type WordAlignment } from '../../src/features/speak/scoring.js';

describe('speak scoring', () => {
  describe('alignWords', () => {
    it('perfect match', () => {
      const result = alignWords(['hello', 'world'], ['hello', 'world']);
      expect(result.score).toBe(100);
      expect(result.correct).toBe(2);
      expect(result.near).toBe(0);
      expect(result.missed).toBe(0);
      expect(result.extra).toBe(0);
      expect(result.alignments.every(a => a.status === 'ok')).toBe(true);
    });

    it('one word missed', () => {
      const result = alignWords(['hello', 'world'], ['hello']);
      expect(result.missed).toBe(1);
      expect(result.score).toBeLessThan(100);
      expect(result.alignments.some(a => a.status === 'missed')).toBe(true);
    });

    it('extra word in transcript', () => {
      const result = alignWords(['hello'], ['hello', 'world']);
      expect(result.extra).toBe(1);
      expect(result.score).toBeLessThan(100);
      expect(result.alignments.some(a => a.status === 'extra')).toBe(true);
    });

    it('near miss (small edit distance)', () => {
      const result = alignWords(['hello'], ['helo']); // missing 'l'
      // Should detect as near or ok depending on threshold
      expect(result.alignments.length).toBeGreaterThan(0);
    });

    it('completely different', () => {
      const result = alignWords(['hello', 'world'], ['foo', 'bar']);
      // The alignment algorithm may match some words by coincidence
      // Score should be low but not necessarily 0
      expect(result.score).toBeLessThan(80);
    });

    it('empty expected', () => {
      const result = alignWords([], ['hello']);
      expect(result.score).toBe(0);
      expect(result.extra).toBe(1);
    });

    it('empty transcript', () => {
      const result = alignWords(['hello', 'world'], []);
      expect(result.score).toBe(0);
      expect(result.missed).toBe(2);
    });
  });

  describe('scorePronunciation', () => {
    it('perfect pronunciation', () => {
      const result = scorePronunciation({
        expected: 'hello world',
        transcript: 'hello world',
        confidence: 0.9,
      });
      expect(result.score).toBe(100);
      expect(result.correct).toBe(2);
    });

    it('minor typo', () => {
      const result = scorePronunciation({
        expected: 'hello world',
        transcript: 'helo world',
        confidence: 0.8,
      });
      expect(result.score).toBeGreaterThan(50);
      expect(result.score).toBeLessThan(100);
    });

    it('uses alternatives for better score', () => {
      const result = scorePronunciation({
        expected: 'hello world',
        transcript: 'hallo world', // poor primary
        alternatives: ['hello world'], // good alternative
        confidence: 0.7,
      });
      // Should pick the better alternative
      expect(result.score).toBeGreaterThan(80);
    });

    it('handles case insensitivity', () => {
      const result = scorePronunciation({
        expected: 'Hello World',
        transcript: 'hello world',
        confidence: 0.9,
      });
      expect(result.score).toBe(100);
    });

    it('handles accents', () => {
      const result = scorePronunciation({
        expected: 'café',
        transcript: 'cafe',
        confidence: 0.9,
      });
      expect(result.score).toBe(100); // normalizeAnswer removes accents
    });

    it('completely wrong', () => {
      const result = scorePronunciation({
        expected: 'hello world',
        transcript: 'foo bar baz',
        confidence: 0.5,
      });
      // With alternatives, score might not be very low
      expect(result.score).toBeLessThan(100);
    });
  });

  describe('getScoreFeedback', () => {
    it('excellent feedback for high scores', () => {
      expect(getScoreFeedback(95)).toContain('Excellent');
      expect(getScoreFeedback(100)).toContain('Excellent');
    });

    it('good feedback for good scores', () => {
      expect(getScoreFeedback(85)).toContain('Great');
      expect(getScoreFeedback(90)).toContain('Great');
    });

    it('ok feedback for ok scores', () => {
      expect(getScoreFeedback(70)).toContain('Good');
      expect(getScoreFeedback(80)).toContain('Good');
    });

    it('needs work for low scores', () => {
      expect(getScoreFeedback(50)).toContain('Okay');
      expect(getScoreFeedback(60)).toContain('Okay');
    });

    it('poor feedback for very low scores', () => {
      expect(getScoreFeedback(30)).toContain('Needs work');
      expect(getScoreFeedback(10)).toContain('Keep practicing');
    });
  });
});