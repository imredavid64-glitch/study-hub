import { describe, it, expect } from 'vitest';
import {
  newHabit,
  isScheduled,
  currentStreak,
  bestStreak,
  heatmapData,
  checkIn,
  undoCheckIn,
  checkedThisWeek,
  weeklyTarget,
  moveItemToQuadrant,
  importTasksAsMatrixItems,
  prefillReviewFromStats,
  blocksOverlap,
  overlappingBlocks,
  sortBlocks,
  snapTo30,
  formatTime,
  parseTime,
  weekStart,
  type Habit,
  type MatrixItem,
  type TimeBlock,
} from '../../src/features/workspace/habits-model.js';

const DAY_MS = 86_400_000;

describe('habits-model', () => {
  const baseHabit: Habit = {
    id: 'h1',
    title: 'Read',
    frequency: 'daily',
    schedule: [1, 2, 3, 4, 5],
    archived: false,
    history: [],
    color: '#10b981',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  describe('Habit scheduling', () => {
    it('isScheduled: daily returns true for all days', () => {
      const habit = { ...baseHabit, frequency: 'daily' as const };
      expect(isScheduled(habit, new Date('2026-01-01'))).toBe(true); // Thursday
      expect(isScheduled(habit, new Date('2026-01-03'))).toBe(true); // Saturday
    });

    it('isScheduled: weekdays uses schedule array', () => {
      const habit = { ...baseHabit, frequency: 'weekdays' as const, schedule: [1, 2, 3, 4, 5] };
      expect(isScheduled(habit, new Date('2026-01-05'))).toBe(true); // Monday
      expect(isScheduled(habit, new Date('2026-01-06'))).toBe(true); // Tuesday
      expect(isScheduled(habit, new Date('2026-01-03'))).toBe(false); // Saturday
      expect(isScheduled(habit, new Date('2026-01-04'))).toBe(false); // Sunday
    });

    it('isScheduled: n_per_week returns true for any day if schedule not empty', () => {
      const habit = { ...baseHabit, frequency: 'n_per_week' as const, schedule: [3] };
      expect(isScheduled(habit, new Date('2026-01-03'))).toBe(true);
    });
  });

  describe('Streak calculation', () => {
    it('currentStreak: daily habit checked today and yesterday', () => {
      const today = new Date('2026-01-10');
      const habit: Habit = {
        ...baseHabit,
        history: ['2026-01-10', '2026-01-09', '2026-01-08'],
      };
      expect(currentStreak(habit, today)).toBe(3);
    });

    it('currentStreak: daily habit NOT checked today starts from yesterday', () => {
      const today = new Date('2026-01-10');
      const habit: Habit = {
        ...baseHabit,
        history: ['2026-01-09', '2026-01-08'],
      };
      expect(currentStreak(habit, today)).toBe(2);
    });

    it('currentStreak: weekday habit only counts scheduled days', () => {
      const habit: Habit = {
        ...baseHabit,
        frequency: 'weekdays',
        schedule: [1, 2, 3, 4, 5], // Mon-Fri
        history: ['2026-01-12', '2026-01-13', '2026-01-14', '2026-01-15', '2026-01-16'], // Mon-Fri
      };
      // Saturday 2026-01-17
      expect(currentStreak(habit, new Date('2026-01-17'))).toBe(5);
    });

    it('bestStreak finds longest consecutive run', () => {
      const habit: Habit = {
        ...baseHabit,
        history: ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08', '2026-01-09'],
      };
      expect(bestStreak(habit)).toBe(5); // Jan 5-9
    });

    it('bestStreak returns 0 for empty history', () => {
      expect(bestStreak({ ...baseHabit, history: [] })).toBe(0);
    });
  });

  describe('Heatmap data', () => {
    it('heatmapData returns 12 weeks by default', () => {
      const habit: Habit = { ...baseHabit, history: ['2026-01-05'] };
      const data = heatmapData(habit, 12, new Date('2026-01-10'));
      expect(data.length).toBe(12);
      expect(data[0]).toHaveProperty('week');
      expect(data[0]).toHaveProperty('days');
      expect(data[0].days.length).toBe(7);
    });

    it('heatmapData marks checked and scheduled correctly', () => {
      // Jan 5, 2026 is a Monday
      const habit: Habit = { ...baseHabit, frequency: 'weekdays' as const, schedule: [1, 2, 3, 4, 5], history: ['2026-01-05'] };
      const data = heatmapData(habit, 1, new Date('2026-01-10'));
      const mon = data[0].days.find(d => new Date(d.date).getDay() === 1);
      expect(mon?.scheduled).toBe(true);
      expect(mon?.checked).toBe(true);
    });
  });

  describe('Check-in operations', () => {
    it('checkIn adds date to history', () => {
      const habit = { ...baseHabit, history: [] };
      const updated = checkIn(habit, '2026-01-10');
      expect(updated.history).toEqual(['2026-01-10']);
    });

    it('checkIn is idempotent', () => {
      const habit = { ...baseHabit, history: ['2026-01-10'] };
      const updated = checkIn(habit, '2026-01-10');
      expect(updated.history).toEqual(['2026-01-10']);
    });

    it('undoCheckIn removes date from history', () => {
      const habit = { ...baseHabit, history: ['2026-01-10', '2026-01-11'] };
      const updated = undoCheckIn(habit, '2026-01-10');
      expect(updated.history).toEqual(['2026-01-11']);
    });
  });

  describe('Weekly targets', () => {
    it('checkedThisWeek counts check-ins in week', () => {
      // Week starting Monday Jan 5 includes Jan 5, 6, 10 (3 days)
      const ws = weekStart('2026-01-05'); // Monday Jan 5
      const habit: Habit = { ...baseHabit, history: ['2026-01-05', '2026-01-06', '2026-01-10'] };
      expect(checkedThisWeek(habit, ws)).toBe(3);
    });

    it('weeklyTarget: daily = 7', () => {
      expect(weeklyTarget({ ...baseHabit, frequency: 'daily' })).toBe(7);
    });

    it('weeklyTarget: weekdays = schedule length', () => {
      expect(weeklyTarget({ ...baseHabit, frequency: 'weekdays', schedule: [1, 2, 3, 4, 5] })).toBe(5);
      expect(weeklyTarget({ ...baseHabit, frequency: 'weekdays', schedule: [1, 3, 5] })).toBe(3);
    });

    it('weeklyTarget: n_per_week = schedule[0]', () => {
      expect(weeklyTarget({ ...baseHabit, frequency: 'n_per_week', schedule: [3] })).toBe(3);
      expect(weeklyTarget({ ...baseHabit, frequency: 'n_per_week', schedule: [1] })).toBe(1);
    });
  });

  describe('Eisenhower Matrix', () => {
    it('moveItemToQuadrant moves item', () => {
      const items: MatrixItem[] = [{ id: '1', title: 'Task', quadrant: 1, done: false, createdAt: 0, updatedAt: 0 }];
      const updated = moveItemToQuadrant(items, '1', 0);
      expect(updated[0].quadrant).toBe(0);
    });

    it('importTasksAsMatrixItems assigns quadrants by urgency/importance', () => {
      const now = Date.now();
      const tasks = [
        { id: 't1', title: 'Urgent Important', dueDate: now + DAY_MS, priority: 'high' },
        { id: 't2', title: 'Not Urgent Important', dueDate: now + 10 * DAY_MS, priority: 'high' },
        { id: 't3', title: 'Urgent Not Important', dueDate: now + DAY_MS, priority: 'low' },
        { id: 't4', title: 'Not Urgent Not Important', dueDate: now + 10 * DAY_MS, priority: 'low' },
      ];
      const items = importTasksAsMatrixItems(tasks);
      expect(items.find(i => i.title === 'Urgent Important')?.quadrant).toBe(0);
      expect(items.find(i => i.title === 'Not Urgent Important')?.quadrant).toBe(1);
      expect(items.find(i => i.title === 'Urgent Not Important')?.quadrant).toBe(2);
      expect(items.find(i => i.title === 'Not Urgent Not Important')?.quadrant).toBe(3);
    });
  });

  describe('Weekly Review', () => {
    it('prefillReviewFromStats calculates from history', () => {
      const history = [
        { date: '2026-01-05', xp: 100, minutes: 60, answers: 10, correct: 8 },
        { date: '2026-01-06', xp: 50, minutes: 30, answers: 5, correct: 4 },
        { date: '2026-01-07', xp: 0, minutes: 0, answers: 0, correct: 0 },
      ];
      // Week starting Monday 2026-01-05
      const res = prefillReviewFromStats('2026-01-05', history, 5);
      expect(res.actualHours).toBe(2); // 90 min = 1.5h rounded to 2 by Math.round
      expect(res.xpEarned).toBe(150);
      expect(res.streakAtWeekEnd).toBe(5);
    });
  });

  describe('Time-block planner', () => {
    it('blocksOverlap detects overlapping blocks', () => {
      const a: TimeBlock = { id: '1', date: '2026-01-10', startMin: 540, duration: 60, title: '', createdAt: 0, updatedAt: 0 };
      const b: TimeBlock = { id: '2', date: '2026-01-10', startMin: 570, duration: 60, title: '', createdAt: 0, updatedAt: 0 };
      const c: TimeBlock = { id: '3', date: '2026-01-10', startMin: 660, duration: 60, title: '', createdAt: 0, updatedAt: 0 };
      expect(blocksOverlap(a, b)).toBe(true);
      expect(blocksOverlap(a, c)).toBe(false);
    });

    it('blocksOverlap: different dates do not overlap', () => {
      const a: TimeBlock = { id: '1', date: '2026-01-10', startMin: 540, duration: 60, title: '', createdAt: 0, updatedAt: 0 };
      const b: TimeBlock = { id: '2', date: '2026-01-11', startMin: 540, duration: 60, title: '', createdAt: 0, updatedAt: 0 };
      expect(blocksOverlap(a, b)).toBe(false);
    });

    it('overlappingBlocks finds all conflicts', () => {
      const blocks: TimeBlock[] = [
        { id: '1', date: '2026-01-10', startMin: 540, duration: 60, title: '', createdAt: 0, updatedAt: 0 },
        { id: '2', date: '2026-01-10', startMin: 570, duration: 60, title: '', createdAt: 0, updatedAt: 0 },
        { id: '3', date: '2026-01-10', startMin: 660, duration: 60, title: '', createdAt: 0, updatedAt: 0 },
      ];
      expect(overlappingBlocks(blocks, blocks[0]).map(b => b.id)).toEqual(['2']);
    });

    it('sortBlocks orders by start time', () => {
      const blocks: TimeBlock[] = [
        { id: '1', date: '2026-01-10', startMin: 660, duration: 60, title: '', createdAt: 0, updatedAt: 0 },
        { id: '2', date: '2026-01-10', startMin: 540, duration: 60, title: '', createdAt: 0, updatedAt: 0 },
        { id: '3', date: '2026-01-10', startMin: 600, duration: 60, title: '', createdAt: 0, updatedAt: 0 },
      ];
      expect(sortBlocks(blocks).map(b => b.id)).toEqual(['2', '3', '1']);
    });

    it('snapTo30 snaps to 30-min boundary', () => {
      expect(snapTo30(545)).toBe(540);
      expect(snapTo30(555)).toBe(570);
      expect(snapTo30(540)).toBe(540);
    });

    it('formatTime and parseTime are inverses', () => {
      expect(formatTime(540)).toBe('09:00');
      expect(formatTime(615)).toBe('10:15');
      expect(parseTime('09:00')).toBe(540);
      expect(parseTime('10:15')).toBe(615);
    });
  });
});
