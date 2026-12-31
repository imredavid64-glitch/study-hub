import { describe, it, expect } from 'vitest';
import {
  exactMatch, gradeAnswer, gradeChoice, gradeFill, inferType, selfGradeScore, selfGradeVerdict, summarize, verdictScore,
} from '../../src/features/qbank/grading.js';

describe('qbank grading', () => {
  it('exactMatch is trimmed and case-insensitive (old app rule)', () => {
    expect(exactMatch('Paris', '  paris ')).toBe(true);
    expect(exactMatch('Paris', 'Pariss')).toBe(false);
  });

  it('grades multiple choice by exact (case-sensitive, trimmed) match', () => {
    expect(gradeChoice('4', '4')).toBe('correct');
    expect(gradeChoice('Aa', 'aa')).toBe('wrong'); // options may differ only by case (AP Biology genotypes)
    expect(gradeChoice('Aa', ' Aa ')).toBe('correct');
    expect(gradeChoice('4', '5')).toBe('wrong');
    expect(gradeChoice('4', '')).toBe('wrong');
  });

  it('grades fill-blank with typo tolerance', () => {
    expect(gradeFill('mitochondria', 'Mitochondria')).toBe('correct');
    expect(gradeFill('mitochondria', 'mitochondira')).toBe('close');
    expect(gradeFill('mitochondria', 'ribosome')).toBe('wrong');
    expect(gradeFill('cat', 'car')).toBe('wrong'); // short words get no typo tolerance
    expect(gradeFill('colour / color', 'color')).toBe('correct');
    expect(gradeFill('x', '   ')).toBe('wrong');
  });

  it('dispatches by type; written is ungraded until self-graded', () => {
    expect(gradeAnswer({ type: 'choice', a: 'A' }, 'A')).toBe('correct');
    expect(gradeAnswer({ type: 'fill', a: 'photosynthesis' }, 'photosynthesys')).toBe('close');
    expect(gradeAnswer({ type: 'written', a: 'anything' }, 'whatever')).toBe('ungraded');
  });

  it('scores verdicts and self-grades', () => {
    expect(verdictScore('correct')).toBe(1);
    expect(verdictScore('close')).toBe(1);
    expect(verdictScore('wrong')).toBe(0);
    expect(verdictScore('ungraded')).toBe(0);
    expect(selfGradeScore('got-it')).toBe(1);
    expect(selfGradeScore('partly')).toBe(0.5);
    expect(selfGradeScore('missed')).toBe(0);
    expect(selfGradeVerdict('got-it')).toBe('correct');
    expect(selfGradeVerdict('partly')).toBe('wrong');
  });

  it('infers question type', () => {
    expect(inferType({ o: ['a', 'b'], q: 'x' })).toBe('choice');
    expect(inferType({ o: null, q: 'The capital of France is ____.' })).toBe('fill');
    expect(inferType({ o: null, q: 'Explain osmosis.' })).toBe('written');
    expect(inferType({ o: null, q: 'x', type: 'fill' })).toBe('fill');
    expect(inferType({ o: ['only one'], q: 'x', type: 'multiple' })).toBe('written');
    expect(inferType({ o: [], q: 'x', type: 'short' })).toBe('written');
  });

  it('summarises a session including skipped and partial credit', () => {
    const s = summarize(5, [
      { index: 0, verdict: 'correct', score: 1 },
      { index: 1, verdict: 'wrong', score: 0 },
      { index: 2, verdict: 'wrong', score: 0.5 },
      { index: 3, verdict: 'wrong', score: 0, skipped: true },
    ]);
    expect(s.correct).toBe(1);
    expect(s.wrong).toBe(2);
    expect(s.skipped).toBe(2); // one explicit + one never answered
    expect(s.score).toBe(1.5);
    expect(s.percent).toBe(30);
  });

  it('handles an empty session', () => {
    expect(summarize(0, []).percent).toBe(0);
  });
});
