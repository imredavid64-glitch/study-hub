import { describe, it, expect } from 'vitest';
import { computeMetrics, generateSummary, getSpeakingGrade, getFillerWords, type SpeakingMetrics } from '../../src/features/speak/metrics.js';

describe('speak metrics', () => {
  describe('computeMetrics', () => {
    it('basic English metrics', () => {
      const transcript = 'Hello world this is a test of the speaking metrics system';
      const metrics = computeMetrics(transcript, 30000, 'en-US'); // 30 seconds

      // Count: Hello world this is a test of the speaking metrics system = 11 words
      expect(metrics.totalWords).toBe(11);
      expect(metrics.wpm).toBe(22); // 11 words / 0.5 min = 22
      expect(metrics.durationSec).toBe(30);
      expect(metrics.fillerCount).toBe(0);
      expect(metrics.uniqueWordRatio).toBeCloseTo(1.0, 1); // all unique
      expect(metrics.avgWordLength).toBeGreaterThan(3);
    });

    it('detects English fillers', () => {
      const transcript = 'Um hello uh world like you know this is a test';
      const metrics = computeMetrics(transcript, 30000, 'en-US');

      expect(metrics.fillerCount).toBeGreaterThan(0);
      expect(metrics.fillersFound.length).toBeGreaterThan(0);
      expect(metrics.fillersFound).toContain('um');
      expect(metrics.fillersFound).toContain('uh');
      expect(metrics.fillersFound).toContain('like');
      expect(metrics.fillersFound).toContain('you know');
    });

    it('detects multi-word fillers', () => {
      const transcript = 'I mean this is like you know a test';
      const metrics = computeMetrics(transcript, 30000, 'en-US');

      expect(metrics.fillersFound).toContain('i mean');
      expect(metrics.fillersFound).toContain('you know');
    });

    it('detects Spanish fillers', () => {
      const transcript = 'Este hola pues bueno o sea es una prueba';
      const metrics = computeMetrics(transcript, 30000, 'es-ES');

      expect(metrics.fillerCount).toBeGreaterThan(0);
      expect(metrics.fillersFound.some(f => ['este', 'pues', 'bueno', 'o sea'].includes(f))).toBe(true);
    });

    it('detects French fillers', () => {
      const transcript = 'Euh bonjour ben quoi tu vois';
      const metrics = computeMetrics(transcript, 30000, 'fr-FR');

      expect(metrics.fillerCount).toBeGreaterThan(0);
      expect(metrics.fillersFound.some(f => ['euh', 'ben', 'quoi', 'tu vois'].includes(f))).toBe(true);
    });

    it('calculates unique word ratio correctly', () => {
      const transcript = 'hello hello hello world world'; // 5 words, 2 unique
      const metrics = computeMetrics(transcript, 30000, 'en-US');

      expect(metrics.totalWords).toBe(5);
      expect(metrics.uniqueWords).toBe(2);
      expect(metrics.uniqueWordRatio).toBeCloseTo(0.4, 1);
    });

    it('handles empty transcript', () => {
      const metrics = computeMetrics('', 30000, 'en-US');

      expect(metrics.totalWords).toBe(0);
      expect(metrics.wpm).toBe(0);
      expect(metrics.fillerCount).toBe(0);
      expect(metrics.uniqueWordRatio).toBe(0);
      expect(metrics.avgWordLength).toBe(0);
      expect(metrics.longestWord).toBe('');
    });

    it('handles very short duration', () => {
      const metrics = computeMetrics('hello world', 100, 'en-US'); // 100ms

      expect(metrics.durationSec).toBe(1); // minimum 1 second
      // 2 words / (1/60) min = 120 WPM
      expect(metrics.wpm).toBe(120);
    });

    it('finds longest word', () => {
      const transcript = 'hi hello world extraordinary';
      const metrics = computeMetrics(transcript, 30000, 'en-US');

      expect(metrics.longestWord).toBe('extraordinary');
    });

    it('falls back to English for unknown language', () => {
      const transcript = 'Um hello uh world';
      const metrics = computeMetrics(transcript, 30000, 'xx-YY');

      expect(metrics.fillerCount).toBeGreaterThan(0);
      expect(metrics.fillersFound).toContain('um');
      expect(metrics.fillersFound).toContain('uh');
    });
  });

  describe('generateSummary', () => {
    it('includes pace assessment', () => {
      const metrics: SpeakingMetrics = {
        wpm: 130, // In the "Natural conversational pace" range (120-149)
        totalWords: 100,
        durationSec: 46,
        fillerCount: 2,
        fillersFound: [],
        uniqueWordRatio: 0.7,
        uniqueWords: 70,
        avgWordLength: 5,
        longestWord: 'test',
      };
      const summary = generateSummary(metrics);
      expect(summary).toContain('Natural conversational pace');
    });

    it('assesses slow pace', () => {
      const metrics: SpeakingMetrics = {
        wpm: 60,
        totalWords: 30,
        durationSec: 30,
        fillerCount: 0,
        fillersFound: [],
        uniqueWordRatio: 0.5,
        uniqueWords: 15,
        avgWordLength: 4,
        longestWord: 'test',
      };
      const summary = generateSummary(metrics);
      expect(summary).toContain('Slow pace');
    });

    it('assesses filler frequency', () => {
      const lowFillers: SpeakingMetrics = {
        wpm: 120, totalWords: 100, durationSec: 50, fillerCount: 1, fillersFound: [],
        uniqueWordRatio: 0.6, uniqueWords: 60, avgWordLength: 5, longestWord: 'test',
      };
      expect(generateSummary(lowFillers)).toContain('very few fillers');

      const highFillers: SpeakingMetrics = {
        wpm: 120, totalWords: 100, durationSec: 50, fillerCount: 15, fillersFound: [],
        uniqueWordRatio: 0.6, uniqueWords: 60, avgWordLength: 5, longestWord: 'test',
      };
      expect(generateSummary(highFillers)).toContain('frequent fillers');
    });

    it('assesses vocabulary diversity', () => {
      const rich: SpeakingMetrics = {
        wpm: 120, totalWords: 100, durationSec: 50, fillerCount: 2, fillersFound: [],
        uniqueWordRatio: 0.8, uniqueWords: 80, avgWordLength: 5, longestWord: 'test',
      };
      expect(generateSummary(rich)).toContain('rich vocabulary');

      const repetitive: SpeakingMetrics = {
        wpm: 120, totalWords: 100, durationSec: 50, fillerCount: 2, fillersFound: [],
        uniqueWordRatio: 0.2, uniqueWords: 20, avgWordLength: 5, longestWord: 'test',
      };
      expect(generateSummary(repetitive)).toContain('repetitive vocabulary');
    });
  });

  describe('getSpeakingGrade', () => {
    it('A grade for excellent metrics', () => {
      const metrics: SpeakingMetrics = {
        wpm: 140, totalWords: 100, durationSec: 43, fillerCount: 1, fillersFound: [],
        uniqueWordRatio: 0.8, uniqueWords: 80, avgWordLength: 5, longestWord: 'test',
      };
      expect(getSpeakingGrade(metrics)).toBe('A');
    });

    it('B grade for good metrics', () => {
      // 120 wpm (no penalty), 3 fillers/100 = 0.03 filler rate (-5), 0.6 unique ratio (no penalty)
      // score = 100 - 5 = 95 -> A. Need slightly worse to get B
      const metrics: SpeakingMetrics = {
        wpm: 110, totalWords: 100, durationSec: 55, fillerCount: 8, fillersFound: [],
        uniqueWordRatio: 0.6, uniqueWords: 60, avgWordLength: 5, longestWord: 'test',
      };
      // 110 wpm (no penalty), 8/100 = 0.08 filler rate (-5), 0.6 unique (no penalty) = 90 -> A
      // Let's try 0.08 filler rate gives -5, still 95
      // Need filler rate > 0.1 for -15: 11 fillers
      const metrics2: SpeakingMetrics = {
        wpm: 110, totalWords: 100, durationSec: 55, fillerCount: 11, fillersFound: [],
        uniqueWordRatio: 0.6, uniqueWords: 60, avgWordLength: 5, longestWord: 'test',
      };
      expect(getSpeakingGrade(metrics2)).toBe('B');
    });

    it('C grade for average metrics', () => {
      // 89 wpm (<90 so -15), 9/80 = 0.1125 filler rate (>0.1 so -15), 0.5 unique ratio (no penalty)
      // score = 100 - 15 - 15 = 70 -> C
      const metrics: SpeakingMetrics = {
        wpm: 89, totalWords: 80, durationSec: 54, fillerCount: 9, fillersFound: [],
        uniqueWordRatio: 0.5, uniqueWords: 40, avgWordLength: 5, longestWord: 'test',
      };
      expect(getSpeakingGrade(metrics)).toBe('C');
    });

    it('D grade for poor metrics', () => {
      // Need score 60-69 for D
      // 70 wpm (-15), 6/50 = 0.12 filler rate (-15), 0.4 unique (-10) = 60 -> D
      const metrics: SpeakingMetrics = {
        wpm: 70, totalWords: 50, durationSec: 43, fillerCount: 6, fillersFound: [],
        uniqueWordRatio: 0.4, uniqueWords: 20, avgWordLength: 5, longestWord: 'test',
      };
      expect(getSpeakingGrade(metrics)).toBe('D');
    });

    it('F grade for very poor metrics', () => {
      const metrics: SpeakingMetrics = {
        wpm: 30, totalWords: 20, durationSec: 40, fillerCount: 10, fillersFound: [],
        uniqueWordRatio: 0.2, uniqueWords: 4, avgWordLength: 5, longestWord: 'test',
      };
      expect(getSpeakingGrade(metrics)).toBe('F');
    });

    it('penalizes too fast speech', () => {
      const metrics: SpeakingMetrics = {
        wpm: 220, totalWords: 100, durationSec: 27, fillerCount: 1, fillersFound: [],
        uniqueWordRatio: 0.8, uniqueWords: 80, avgWordLength: 5, longestWord: 'test',
      };
      // 220 wpm (-10), 1/100 = 0.01 filler rate (no penalty), 0.8 unique (no penalty) = 90 -> A
      // Need worse unique ratio to drop below A
      const metrics2: SpeakingMetrics = {
        wpm: 220, totalWords: 100, durationSec: 27, fillerCount: 1, fillersFound: [],
        uniqueWordRatio: 0.4, uniqueWords: 40, avgWordLength: 5, longestWord: 'test',
      };
      // 220 wpm (-10), 0.01 filler rate (no penalty), 0.4 unique (-10) = 80 -> B
      expect(getSpeakingGrade(metrics2)).not.toBe('A');
    });
  });

  describe('getFillerWords', () => {
    it('returns English fillers for en-US', () => {
      const fillers = getFillerWords('en-US');
      expect(fillers).toContain('um');
      expect(fillers).toContain('uh');
      expect(fillers).toContain('like');
      expect(fillers).toContain('you know');
    });

    it('returns Spanish fillers for es-ES', () => {
      const fillers = getFillerWords('es-ES');
      expect(fillers).toContain('este');
      expect(fillers).toContain('pues');
      expect(fillers).toContain('o sea');
    });

    it('falls back to English for unknown language', () => {
      const fillers = getFillerWords('xx-YY');
      expect(fillers).toContain('um');
      expect(fillers).toContain('uh');
    });

    it('falls back to base language', () => {
      const fillers = getFillerWords('en-GB');
      expect(fillers).toContain('um');
      expect(fillers).toContain('uh');
    });
  });
});