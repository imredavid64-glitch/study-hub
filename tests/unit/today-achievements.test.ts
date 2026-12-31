import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  evaluateAchievements,
  applyUnlocks,
  syncAchievements,
  type AchievementSnapshot,
  type AchievementResult,
} from '../../src/features/today/achievements.js';

// Tests use the in-memory db fallback, so no IndexedDB is required.

function base(): AchievementSnapshot {
  return {
    tasksDone: 0,
    tasksDoneEarly: 0,
    goalsCompleted: 0,
    perfectQuiz: false,
    streak: 0,
    flashcards: 0,
    flashcardsGraduated: 0,
    notes: 0,
    quizAttempts: 0,
    sessions: 0,
    totalMinutes: 0,
    aiChats: 0,
    mockTests: 0,
    plannedGoals: 0,
    masteredItems: 0,
  };
}

describe('evaluateAchievements', () => {
  it('no earned badges on empty snapshot', () => {
    const res = evaluateAchievements(base());
    expect(res.filter(r => r.earned)).toEqual([]);
  });
  it('firstTask when >= 1 done', () => {
    const s = base(); s.tasksDone = 1;
    expect(evaluateAchievements(s).find(r => r.id === 'firstTask')?.earned).toBe(true);
  });
  it('taskTen at 10', () => {
    const s = base(); s.tasksDone = 10;
    expect(evaluateAchievements(s).find(r => r.id === 'taskTen')?.earned).toBe(true);
  });
  it('streakThree at 3', () => {
    const s = base(); s.streak = 3;
    expect(evaluateAchievements(s).find(r => r.id === 'streakThree')?.earned).toBe(true);
  });
  it('streakSeven at 7', () => {
    const s = base(); s.streak = 7;
    expect(evaluateAchievements(s).find(r => r.id === 'streakSeven')?.earned).toBe(true);
  });
  it('wellRounded needs all four', () => {
    const s = base();
    s.flashcards = 5; s.quizAttempts = 5; s.notes = 5; s.sessions = 10;
    expect(evaluateAchievements(s).find(r => r.id === 'wellRounded')?.earned).toBe(true);
  });
  it('missing one disqualifies wellRounded', () => {
    const s = base();
    s.flashcards = 2; s.quizAttempts = 5; s.notes = 5; s.sessions = 10;
    expect(evaluateAchievements(s).find(r => r.id === 'wellRounded')?.earned).toBe(false);
  });
  it('unlocked set keeps badges earned even if snapshot now fails', () => {
    const s = base(); s.streak = 2; // not enough for streakThree
    const res = evaluateAchievements(s, new Set(['streakThree']));
    expect(res.find(r => r.id === 'streakThree')?.earned).toBe(true);
  });
  it('invented cardMastery is flagged', () => {
    const res = evaluateAchievements(base());
    expect(res.find(r => r.id === 'cardMastery')?.isNew).toBe(true);
  });
});

describe('applyUnlocks (pure)', () => {
  it('first run seeds silently, no toasts', () => {
    const doc = { unlocked: [], seeded: false };
    const { newlyUnlocked, doc: next } = applyUnlocks(doc, ['firstTask', 'taskTen']);
    expect(newlyUnlocked).toEqual([]);
    expect(next.unlocked).toEqual(['firstTask', 'taskTen']);
    expect(next.seeded).toBe(true);
  });
  it('subsequent run returns fresh ids', () => {
    const doc = { unlocked: ['firstTask'], seeded: true };
    const { newlyUnlocked, doc: next } = applyUnlocks(doc, ['firstTask', 'taskTen']);
    expect(newlyUnlocked).toEqual(['taskTen']);
    expect(next.unlocked).toEqual(['firstTask', 'taskTen']);
  });
  it('no duplicates', () => {
    const doc = { unlocked: ['firstTask'], seeded: true };
    const { doc: next } = applyUnlocks(doc, ['firstTask', 'firstTask']);
    expect(next.unlocked).toEqual(['firstTask']);
  });
});