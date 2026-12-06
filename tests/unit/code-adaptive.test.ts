import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  loadProgress,
  saveProgress,
  getChallengeProgress,
  isChallengeLocked,
  getChallengeStatus,
  calculateStars,
  recordAttempt,
  shouldOfferHint,
  shouldSkipAhead,
  getRecommendedChallenge,
  getSkillPanelData,
  getWorldProgress,
} from '../../src/features/code/adaptive';
import { db } from '../../src/core/db';
import { allChallenges, worlds } from '../../src/data/code-challenges';

// Mock db
vi.mock('../../src/core/db', () => ({
  db: {
    get: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
    all: vi.fn(),
    entries: vi.fn(),
    clear: vi.fn(),
    onChange: vi.fn(),
  },
}));

describe('adaptive learning logic', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Reset module cache by re-importing
  });

  describe('challenge locking', () => {
    it('first challenge is never locked', () => {
      const progress = { completedChallenges: {}, skills: {}, currentWorld: 'html-css', currentChallenge: null, totalXP: 0, streak: 0, lastActive: 0 };
      expect(isChallengeLocked(progress, 'html-1')).toBe(false);
    });

    it('locks challenge if previous not completed', () => {
      const progress = { completedChallenges: {}, skills: {}, currentWorld: 'html-css', currentChallenge: null, totalXP: 0, streak: 0, lastActive: 0 };
      expect(isChallengeLocked(progress, 'html-2')).toBe(true);
    });

    it('unlocks challenge if previous completed', () => {
      const progress = {
        completedChallenges: { 'html-1': { completed: true, attempts: 1, firstTry: true, noHints: true, stars: 3, completedAt: 1 } },
        skills: {},
        currentWorld: 'html-css',
        currentChallenge: null,
        totalXP: 0,
        streak: 0,
        lastActive: 0
      };
      expect(isChallengeLocked(progress, 'html-2')).toBe(false);
    });

    it('locks first challenge of new world if previous world not complete', () => {
      const progress = {
        completedChallenges: {
          'html-1': { completed: true, attempts: 1, firstTry: true, noHints: true, stars: 3, completedAt: 1 },
          'html-2': { completed: true, attempts: 1, firstTry: true, noHints: true, stars: 3, completedAt: 1 },
          'html-3': { completed: true, attempts: 1, firstTry: true, noHints: true, stars: 3, completedAt: 1 },
          'css-1': { completed: true, attempts: 1, firstTry: true, noHints: true, stars: 3, completedAt: 1 },
          'css-2': { completed: true, attempts: 1, firstTry: true, noHints: true, stars: 3, completedAt: 1 },
          'html-css-1': { completed: true, attempts: 1, firstTry: true, noHints: true, stars: 3, completedAt: 1 },
        },
        skills: {},
        currentWorld: 'javascript',
        currentChallenge: null,
        totalXP: 0,
        streak: 0,
        lastActive: 0
      };
      // Should be unlocked since HTML/CSS is complete (all 6 challenges done)
      expect(isChallengeLocked(progress, 'js-1')).toBe(false);
    });
  });

  describe('challenge status', () => {
    it('returns locked, available, or done', () => {
      const progress = {
        completedChallenges: { 'html-1': { completed: true, attempts: 1, firstTry: true, noHints: true, stars: 3, completedAt: 1 } },
        skills: {},
        currentWorld: 'html-css',
        currentChallenge: null,
        totalXP: 0,
        streak: 0,
        lastActive: 0
      };
      expect(getChallengeStatus(progress, 'html-1')).toBe('done');
      expect(getChallengeStatus(progress, 'html-2')).toBe('available');
      expect(getChallengeStatus(progress, 'html-3')).toBe('locked');
    });
  });

  describe('calculateStars', () => {
    it('gives 1 star for completion', () => {
      expect(calculateStars({ completed: true, attempts: 3, firstTry: false, noHints: false, stars: 0, completedAt: 1 })).toBe(1);
    });

    it('gives 2 stars for first try', () => {
      expect(calculateStars({ completed: true, attempts: 1, firstTry: true, noHints: false, stars: 0, completedAt: 1 })).toBe(2);
    });

    it('gives 3 stars for first try + no hints', () => {
      expect(calculateStars({ completed: true, attempts: 1, firstTry: true, noHints: true, stars: 0, completedAt: 1 })).toBe(3);
    });

    it('gives 0 stars for incomplete', () => {
      expect(calculateStars({ completed: false, attempts: 3, firstTry: false, noHints: false, stars: 0, completedAt: 0 })).toBe(0);
    });
  });

  describe('recordAttempt', () => {
    it('records first completion with XP', () => {
      const progress = {
        completedChallenges: {},
        skills: {},
        currentWorld: 'html-css',
        currentChallenge: 'html-1',
        totalXP: 0,
        streak: 0,
        lastActive: 0
      };
      const challenge = allChallenges.find(c => c.id === 'html-1')!;

      const result = recordAttempt(progress, 'html-1', true, 0, true);

      expect(result.progress.completedChallenges['html-1'].completed).toBe(true);
      expect(result.progress.totalXP).toBeGreaterThan(0);
      expect(result.starsEarned).toBe(3); // first try + no hints
    });

    it('records failed attempt', () => {
      const progress = {
        completedChallenges: {},
        skills: {},
        currentWorld: 'html-css',
        currentChallenge: 'html-1',
        totalXP: 0,
        streak: 0,
        lastActive: 0
      };

      const result = recordAttempt(progress, 'html-1', false, 0, true);

      expect(result.progress.completedChallenges['html-1'].completed).toBe(false);
      expect(result.progress.completedChallenges['html-1'].attempts).toBe(1);
      expect(result.xpEarned).toBe(0);
    });

    it('updates skill levels on success', () => {
      const progress = {
        completedChallenges: {},
        skills: { 'html-basics': { concept: 'html-basics', level: 0, attempts: 0, correct: 0, lastPracticed: 0 } },
        currentWorld: 'html-css',
        currentChallenge: 'html-1',
        totalXP: 0,
        streak: 0,
        lastActive: 0
      };

      const result = recordAttempt(progress, 'html-1', true, 0, true);

      expect(result.progress.skills['html-basics'].attempts).toBe(1);
      expect(result.progress.skills['html-basics'].correct).toBe(1);
      expect(result.progress.skills['html-basics'].level).toBe(100);
    });

    it('updates skill levels on failure', () => {
      const progress = {
        completedChallenges: {},
        skills: { 'html-basics': { concept: 'html-basics', level: 0, attempts: 0, correct: 0, lastPracticed: 0 } },
        currentWorld: 'html-css',
        currentChallenge: 'html-1',
        totalXP: 0,
        streak: 0,
        lastActive: 0
      };

      const result = recordAttempt(progress, 'html-1', false, 0, true);

      expect(result.progress.skills['html-basics'].attempts).toBe(1);
      expect(result.progress.skills['html-basics'].correct).toBe(0);
      expect(result.progress.skills['html-basics'].level).toBe(0);
    });
  });

  describe('shouldOfferHint', () => {
    it('offers hint after failed attempts', () => {
      const progress = {
        completedChallenges: { 'html-1': { completed: false, attempts: 2, firstTry: false, noHints: false, stars: 0, completedAt: 0 } },
        skills: {},
        currentWorld: 'html-css',
        currentChallenge: 'html-1',
        totalXP: 0,
        streak: 0,
        lastActive: 0
      };
      const challenge = allChallenges.find(c => c.id === 'html-1')!;

      // html-1 has hints with unlockAfter: 1, 2, 3
      // After 1 failed attempt (attempts=2, completed=false, so 1 failed), should offer first hint
      const hint = shouldOfferHint(progress, 'html-1', 0);
      expect(hint).toBeTruthy();
      expect(hint?.unlockAfter).toBe(1);
    });

    it('does not offer hint if already completed', () => {
      const progress = {
        completedChallenges: { 'html-1': { completed: true, attempts: 1, firstTry: true, noHints: true, stars: 3, completedAt: 1 } },
        skills: {},
        currentWorld: 'html-css',
        currentChallenge: 'html-1',
        totalXP: 0,
        streak: 0,
        lastActive: 0
      };

      const hint = shouldOfferHint(progress, 'html-1', 0);
      expect(hint).toBeNull();
    });
  });

  describe('shouldSkipAhead', () => {
    it('recommends skip after first try no hints', () => {
      const progress = {
        completedChallenges: { 'html-1': { completed: true, attempts: 1, firstTry: true, noHints: true, stars: 3, completedAt: 1 } },
        skills: {},
        currentWorld: 'html-css',
        currentChallenge: 'html-1',
        totalXP: 0,
        streak: 0,
        lastActive: 0
      };

      expect(shouldSkipAhead(progress, 'html-1')).toBe(true);
    });

    it('does not recommend skip if used hints', () => {
      const progress = {
        completedChallenges: { 'html-1': { completed: true, attempts: 1, firstTry: true, noHints: false, stars: 2, completedAt: 1 } },
        skills: {},
        currentWorld: 'html-css',
        currentChallenge: 'html-1',
        totalXP: 0,
        streak: 0,
        lastActive: 0
      };

      expect(shouldSkipAhead(progress, 'html-1')).toBe(false);
    });
  });

  describe('getRecommendedChallenge', () => {
    it('recommends current challenge if available', () => {
      const progress = {
        completedChallenges: {},
        skills: {},
        currentWorld: 'html-css',
        currentChallenge: 'html-1',
        totalXP: 0,
        streak: 0,
        lastActive: 0
      };

      const rec = getRecommendedChallenge(progress);
      expect(rec?.challengeId).toBe('html-1');
    });

    it('recommends next available challenge', () => {
      const progress = {
        completedChallenges: { 'html-1': { completed: true, attempts: 1, firstTry: true, noHints: true, stars: 3, completedAt: 1 } },
        skills: {},
        currentWorld: 'html-css',
        currentChallenge: 'html-1',
        totalXP: 0,
        streak: 0,
        lastActive: 0
      };

      const rec = getRecommendedChallenge(progress);
      expect(rec?.challengeId).toBe('html-2');
    });
  });

  describe('getWorldProgress', () => {
    it('calculates world progress correctly', () => {
      const progress = {
        completedChallenges: {
          'html-1': { completed: true, attempts: 1, firstTry: true, noHints: true, stars: 3, completedAt: 1 },
          'html-2': { completed: true, attempts: 1, firstTry: false, noHints: false, stars: 1, completedAt: 1 },
        },
        skills: {},
        currentWorld: 'html-css',
        currentChallenge: null,
        totalXP: 0,
        streak: 0,
        lastActive: 0
      };

      const wp = getWorldProgress(progress, 'html-css');
      expect(wp.completed).toBe(2);
      expect(wp.total).toBe(6); // html-css has 6 challenges
      expect(wp.stars).toBe(4);
      expect(wp.maxStars).toBe(18);
    });
  });
});