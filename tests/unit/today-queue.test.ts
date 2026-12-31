import { describe, it, expect } from 'vitest';
import {
  dayIndex,
  daysUntil,
  streakInfo,
  rankQueue,
  nextFifteen,
  type QueueSnapshot,
} from '../../src/features/today/queue.js';

const NOW = new Date('2026-06-15T10:00:00').getTime(); // a Monday

function base(): QueueSnapshot {
  return {
    now: NOW,
    tasks: [],
    goals: [],
    flashcardsDue: 0,
    masteryDue: [],
    streak: { current: 0, hadSessionToday: false, atRiskDays: 0 },
  };
}

describe('dayIndex / daysUntil', () => {
  it('dayIndex is midnight-local', () => {
    expect(dayIndex(NOW)).toBe(dayIndex(NOW + 1000));
  });
  it('daysUntil counts whole calendar days', () => {
    expect(daysUntil(NOW + 86_400_000, NOW)).toBe(1); // tomorrow
    expect(daysUntil(NOW - 86_400_000, NOW)).toBe(-1); // yesterday
    expect(daysUntil(NOW, NOW)).toBe(0);
  });
});

describe('streakInfo', () => {
  it('no sessions', () => {
    expect(streakInfo([], NOW)).toEqual({ current: 0, hadSessionToday: false, atRiskDays: 0 });
  });
  it('today only', () => {
    expect(streakInfo([NOW], NOW)).toEqual({ current: 1, hadSessionToday: true, atRiskDays: 0 });
  });
  it('today + yesterday = 2', () => {
    expect(streakInfo([NOW, NOW - 86_400_000], NOW)).toEqual({ current: 2, hadSessionToday: true, atRiskDays: 0 });
  });
  it('yesterday only -> at risk 1', () => {
    expect(streakInfo([NOW - 86_400_000], NOW)).toEqual({ current: 0, hadSessionToday: false, atRiskDays: 1 });
  });
  it('run ending day-before-yesterday -> at risk 2', () => {
    expect(streakInfo([NOW - 2 * 86_400_000, NOW - 3 * 86_400_000], NOW)).toEqual({
      current: 0,
      hadSessionToday: false,
      atRiskDays: 2,
    });
  });
});

describe('rankQueue', () => {
  it('overdue task outranks everything', () => {
    const s = base();
    s.tasks = [{ id: 't1', title: 'Essay', subject: 'English', dueDate: NOW - 2 * 86_400_000, estimatedMinutes: 30, status: 'todo', priority: 'low' }];
    s.goals = [{ id: 'g1', title: 'Exam', subject: 'Biology', deadline: NOW + 5 * 86_400_000, status: 'active' }];
    const q = rankQueue(s);
    expect(q[0].kind).toBe('task');
    expect(q[0].title).toBe('Essay');
    expect(q[0].reason).toContain('overdue');
  });

  it('goal due tomorrow outranks mastery', () => {
    const s = base();
    s.goals = [{ id: 'g1', title: 'Final', subject: 'Chem', deadline: NOW + 86_400_000, status: 'active' }];
    s.masteryDue = [{ setId: 's1', title: 'Vocab', due: 20 }];
    const q = rankQueue(s);
    expect(q[0].kind).toBe('goal');
    expect(q[0].reason).toContain('tomorrow');
  });

  it('streak at risk appears when no session today but run yesterday', () => {
    const s = base();
    s.streak = { current: 5, hadSessionToday: false, atRiskDays: 1 };
    const q = rankQueue(s);
    expect(q.some(x => x.kind === 'streak')).toBe(true);
  });

  it('fallback appears when nothing else pending', () => {
    const s = base();
    s.goals = [{ id: 'g1', title: 'Learn Spanish', subject: 'Spanish', deadline: NOW + 14 * 86_400_000, status: 'active' }];
    const q = rankQueue(s);
    expect(q[0].kind).toBe('focus');
    expect(q[0].title).toContain('Spanish');
  });

  it('always returns at least one item', () => {
    const s = base();
    const q = rankQueue(s);
    expect(q.length).toBeGreaterThan(0);
  });

  it('nextFifteen wraps and caps minutes', () => {
    const s = base();
    s.tasks = [
      { id: 't1', title: 'A', subject: '', dueDate: NOW, estimatedMinutes: 60, status: 'todo', priority: 'high' },
      { id: 't2', title: 'B', subject: '', dueDate: NOW, estimatedMinutes: 60, status: 'todo', priority: 'high' },
    ];
    const q = rankQueue(s);
    const first = nextFifteen(q, 0);
    expect(first?.minutes).toBe(15);
    const second = nextFifteen(q, 1);
    expect(second?.title).toBe('B');
    const wrap = nextFifteen(q, 2);
    expect(wrap?.title).toBe('A');
  });
});