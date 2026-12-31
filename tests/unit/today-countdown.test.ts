import { describe, it, expect } from 'vitest';
import {
  examPhase,
  buildCountdown,
  countdownTasks,
  type CountdownGoal,
  type CountdownSession,
} from '../../src/features/today/countdown.js';

const NOW = new Date('2026-06-15T10:00:00').getTime();

describe('examPhase', () => {
  it('<=3 is retrieval only', () => expect(examPhase(0).tone).toBe('retrieval'));
  it('<=7 is retrieval phase', () => expect(examPhase(5).tone).toBe('review'));
  it('>7 is learning phase', () => expect(examPhase(10).tone).toBe('learning'));
});

describe('buildCountdown', () => {
  it('filters inactive and past goals, sorts by deadline', () => {
    const goals: CountdownGoal[] = [
      { id: 'g1', title: 'A', subject: 'Bio', deadline: NOW + 10 * 86_400_000, targetHours: 5, status: 'active' },
      { id: 'g2', title: 'B', subject: 'Chem', deadline: NOW + 5 * 86_400_000, targetHours: 3, status: 'completed' },
      { id: 'g3', title: 'C', subject: 'Phys', deadline: NOW + 2 * 86_400_000, targetHours: 2, status: 'active' },
    ];
    const sessions: CountdownSession[] = [];
    const plan = buildCountdown(goals, sessions, NOW);
    expect(plan.rows.length).toBe(2);
    expect(plan.rows[0].goalId).toBe('g3');
    expect(plan.rows[1].goalId).toBe('g1');
  });

  it('computes perDay and onTrack', () => {
    const goals: CountdownGoal[] = [{ id: 'g1', title: 'Exam', subject: 'Math', deadline: NOW + 5 * 86_400_000, targetHours: 5, status: 'active' }];
    const sessions: CountdownSession[] = [
      { subject: 'Math', startedAt: NOW - 2 * 86_400_000, actualMinutes: 300 },
    ];
    const plan = buildCountdown(goals, sessions, NOW);
    expect(plan.rows[0].minutes7d).toBe(300);
    expect(plan.rows[0].perDay).toBeGreaterThan(0);
    expect(plan.rows[0].onTrack).toBe(false);
  });

  it('focusOrder dedupes subjects by nearest deadline', () => {
    const goals: CountdownGoal[] = [
      { id: 'g1', title: 'A', subject: 'Bio', deadline: NOW + 10 * 86_400_000, targetHours: 5, status: 'active' },
      { id: 'g2', title: 'B', subject: 'Bio', deadline: NOW + 2 * 86_400_000, targetHours: 3, status: 'active' },
      { id: 'g3', title: 'C', subject: 'Chem', deadline: NOW + 5 * 86_400_000, targetHours: 2, status: 'active' },
    ];
    const plan = buildCountdown(goals, [], NOW);
    expect(plan.focusOrder).toEqual(['Bio', 'Chem']);
  });
});

describe('countdownTasks', () => {
  it('creates 3 tasks per imminent goal', () => {
    const imminent = [{ goalId: 'g1', title: 'Final', subject: 'Bio', deadline: NOW + 5 * 86_400_000, days: 5, phase: { label: '', tone: 'review' }, minutes7d: 0, perDay: 0, onTrack: false }];
    const out = countdownTasks(imminent, [], NOW);
    expect(out.length).toBe(3);
    expect(out.map(t => t.title)).toEqual([
      'Retrieval practice: Bio (exam prep)',
      'Flashcard sprint: Bio',
      'Timed practice test: Bio',
    ]);
  });

  it('skips titles that already exist on the board', () => {
    const imminent = [{ goalId: 'g1', title: 'Final', subject: 'Bio', deadline: NOW + 5 * 86_400_000, days: 5, phase: { label: '', tone: 'review' }, minutes7d: 0, perDay: 0, onTrack: false }];
    const out = countdownTasks(imminent, ['retrieval practice: bio (exam prep)'], NOW);
    expect(out.length).toBe(2);
  });
});