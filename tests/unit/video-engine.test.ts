import { describe, it, expect } from 'vitest';
import {
  sortedQuestions,
  nextQuestion,
  skippedQuestions,
  gradeResponse,
  clampCrop,
  maxScore,
  computeScore,
  enforceNoSkip,
  cropTime,
  unCropTime,
} from '../../src/features/video/engine.js';
import type { Lesson, VideoQuestion, AnswerRecord, Crop } from '../../src/features/video/types.js';

function makeLesson(overrides: Partial<Lesson> = {}): Lesson {
  return {
    id: 'test-lesson',
    title: 'Test',
    source: { kind: 'youtube', videoId: 'abc123' },
    duration: 300,
    noSkipping: false,
    questions: [],
    transcript: [],
    notes: [],
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

function makeMCQ(at: number, points = 5, correct = [0]): VideoQuestion {
  return { id: `q-${at}`, kind: 'mcq', at, prompt: 'MCQ?', options: ['A', 'B', 'C'], correct, points, explanation: '' };
}
function makeShort(at: number, points = 5, answers = ['answer']): VideoQuestion {
  return { id: `q-${at}`, kind: 'short', at, prompt: 'Short?', answers, points, explanation: '' };
}
function makeTF(at: number, points = 3, truth = true): VideoQuestion {
  return { id: `q-${at}`, kind: 'tf', at, prompt: 'TF?', truth, points, explanation: '' };
}
function makeNote(at: number, points = 0): VideoQuestion {
  return { id: `q-${at}`, kind: 'note', at, prompt: 'Note', points, explanation: '' };
}

describe('engine.ts', () => {
  describe('sortedQuestions', () => {
    it('sorts by timestamp', () => {
      const lesson = makeLesson({ questions: [makeMCQ(100), makeMCQ(50), makeMCQ(150)] });
      const qs = sortedQuestions(lesson);
      expect(qs.map(q => q.at)).toEqual([50, 100, 150]);
    });
    it('excludes questions outside crop range', () => {
      const lesson = makeLesson({
        crop: { start: 20, end: 80 },
        questions: [makeMCQ(10), makeMCQ(50), makeMCQ(90)],
      });
      const qs = sortedQuestions(lesson);
      expect(qs.map(q => q.at)).toEqual([50]);
    });
    it('excludes questions beyond duration when no crop', () => {
      const lesson = makeLesson({ duration: 100, questions: [makeMCQ(50), makeMCQ(120)] });
      const qs = sortedQuestions(lesson);
      expect(qs.map(q => q.at)).toEqual([50]);
    });
  });

  describe('nextQuestion', () => {
    it('returns first unanswered at or after current time', () => {
      const lesson = makeLesson({ questions: [makeMCQ(10), makeMCQ(20), makeMCQ(30)] });
      expect(nextQuestion(lesson, 15, new Set())).toEqual(lesson.questions[1]);
      expect(nextQuestion(lesson, 15, new Set(['q-20']))).toEqual(lesson.questions[2]);
      expect(nextQuestion(lesson, 35, new Set())).toBeNull();
    });
    it('respects crop clamping', () => {
      const lesson = makeLesson({ crop: { start: 10, end: 25 }, questions: [makeMCQ(5), makeMCQ(15), makeMCQ(30)] });
      expect(nextQuestion(lesson, 5, new Set())?.at).toBe(15); // first clamped question
    });
  });

  describe('skippedQuestions', () => {
    it('returns unanswered questions before current time', () => {
      const lesson = makeLesson({ questions: [makeMCQ(10), makeMCQ(20), makeMCQ(30)] });
      const skipped = skippedQuestions(lesson, 25, new Set());
      expect(skipped.map(q => q.at)).toEqual([10, 20]);
    });
    it('excludes answered questions', () => {
      const lesson = makeLesson({ questions: [makeMCQ(10), makeMCQ(20), makeMCQ(30)] });
      const skipped = skippedQuestions(lesson, 25, new Set(['q-10']));
      expect(skipped.map(q => q.at)).toEqual([20]);
    });
    it('returns skipped questions regardless of noSkipping setting', () => {
      const lesson = makeLesson({ questions: [makeMCQ(10), makeMCQ(20)] });
      expect(skippedQuestions(lesson, 15, new Set()).map(q => q.at)).toEqual([10]);
    });
  });

  describe('gradeResponse', () => {
    it('mcq: exact match required', () => {
      const q = makeMCQ(10, 5, [0, 2]);
      expect(gradeResponse(q, { choice: [0, 2] })).toEqual({ correct: true, close: false, earned: 5 });
      expect(gradeResponse(q, { choice: [0] })).toEqual({ correct: false, close: false, earned: 0 });
      expect(gradeResponse(q, { choice: [1] })).toEqual({ correct: false, close: false, earned: 0 });
    });
    it('tf: boolean match', () => {
      const q = makeTF(10, 3, true);
      expect(gradeResponse(q, { truth: true })).toEqual({ correct: true, close: false, earned: 3 });
      expect(gradeResponse(q, { truth: false })).toEqual({ correct: false, close: false, earned: 0 });
    });
    it('short: uses gradeTyped tolerance', () => {
      const q = makeShort(10, 4, ['Canberra', 'Canberry']);
      expect(gradeResponse(q, { text: 'Canberra' })).toEqual({ correct: true, close: false, earned: 4 });
      expect(gradeResponse(q, { text: 'canbera' })).toEqual({ correct: false, close: true, earned: 0 });
      expect(gradeResponse(q, { text: 'Sydney' })).toEqual({ correct: false, close: false, earned: 0 });
    });
    it('note: always correct, earns points', () => {
      const q = makeNote(10, 2);
      expect(gradeResponse(q, { ack: true })).toEqual({ correct: true, close: false, earned: 2 });
    });
    it('note: points default to 0', () => {
      const q = makeNote(10, 0);
      expect(gradeResponse(q, { ack: true })).toEqual({ correct: true, close: false, earned: 0 });
    });
  });

  describe('clampCrop', () => {
    it('clamps within duration', () => {
      expect(clampCrop({ start: -5, end: 310 }, 300)).toEqual({ start: 0, end: 300 });
    });
    it('requires minimum 0.5s span', () => {
      expect(clampCrop({ start: 100, end: 100.2 }, 300)).toEqual({ start: 100, end: 100.5 });
    });
    it('returns undefined for empty crop', () => {
      // start >= duration - 0.5
      expect(clampCrop({ start: 300, end: 300 }, 300)).toBeUndefined();
    });
  });

  describe('maxScore', () => {
    it('sums points excluding notes', () => {
      const lesson = makeLesson({ questions: [makeMCQ(10, 5), makeShort(20, 3), makeNote(30, 0)] });
      expect(maxScore(lesson)).toBe(8);
    });
  });

  describe('computeScore', () => {
    it('excludes notes from percentage', () => {
      const lesson = makeLesson({ questions: [makeMCQ(10, 5), makeNote(20, 2)] });
      const answers: AnswerRecord[] = [
        { qid: 'q-10', response: { choice: [0] }, correct: true, close: false, earned: 5, at: 10 },
        { qid: 'q-20', response: { ack: true }, correct: true, close: false, earned: 2, at: 20 },
      ];
      const result = computeScore(answers, lesson.questions);
      expect(result.score).toBe(5);
      expect(result.maxScore).toBe(5);
      expect(result.percent).toBe(100);
    });
    it('handles partial credit', () => {
      const lesson = makeLesson({ questions: [makeMCQ(10, 5), makeMCQ(20, 5)] });
      const answers: AnswerRecord[] = [
        { qid: 'q-10', response: { choice: [0] }, correct: true, close: false, earned: 5, at: 10 },
        { qid: 'q-20', response: { choice: [1] }, correct: false, close: false, earned: 0, at: 20 },
      ];
      const result = computeScore(answers, lesson.questions);
      expect(result.score).toBe(5);
      expect(result.maxScore).toBe(10);
      expect(result.percent).toBe(50);
    });
    it('handles all notes', () => {
      const lesson = makeLesson({ questions: [makeNote(10, 0), makeNote(20, 0)] });
      const answers: AnswerRecord[] = [
        { qid: 'q-10', response: { ack: true }, correct: true, close: false, earned: 0, at: 10 },
        { qid: 'q-20', response: { ack: true }, correct: true, close: false, earned: 0, at: 20 },
      ];
      const result = computeScore(answers, lesson.questions);
      expect(result.percent).toBe(100);
    });
  });

  describe('enforceNoSkip', () => {
    it('returns null when skipping allowed', () => {
      const lesson = makeLesson({ noSkipping: false, questions: [makeMCQ(10)] });
      expect(enforceNoSkip(lesson, 20, new Set())).toBeNull();
    });
    it('returns earliest skipped question time', () => {
      const lesson = makeLesson({ noSkipping: true, questions: [makeMCQ(10), makeMCQ(20)] });
      expect(enforceNoSkip(lesson, 25, new Set())).toBe(10);
    });
    it('returns null when all caught up', () => {
      const lesson = makeLesson({ noSkipping: true, questions: [makeMCQ(10), makeMCQ(20)] });
      expect(enforceNoSkip(lesson, 25, new Set(['q-10', 'q-20']))).toBeNull();
    });
  });

  describe('cropTime / unCropTime', () => {
    it('converts to/from crop-relative', () => {
      const crop: Crop = { start: 10, end: 100 };
      expect(cropTime(15, crop)).toBe(5);
      expect(unCropTime(5, crop)).toBe(15);
      expect(cropTime(5, crop)).toBe(0); // clamped
    });
    it('identity when no crop', () => {
      expect(cropTime(50, undefined)).toBe(50);
      expect(unCropTime(50, undefined)).toBe(50);
    });
  });
});