/**
 * Habits & Focus — pure model.
 * No DOM, no storage: streak calculation, heatmap bucketing, week boundaries,
 * block overlap detection, matrix operations, review logic.
 */
import { uid } from '../../core/util.js';
import { todayKey, DAY_MS } from '../../core/util.js';


export type Frequency = 'daily' | 'weekdays' | 'n_per_week';

export interface Habit {
  id: string;
  title: string;
  frequency: Frequency;
  /** For n_per_week: target count. For weekdays: days indices 0=Sun..6=Sat. */
  schedule: number[];
  archived: boolean;
  /** ISO date string (YYYY-MM-DD) of the last check-in. */
  lastCheckIn?: string;
  /** Array of check-in date strings. */
  history: string[];
  color: string;
  createdAt: number;
  updatedAt: number;
}

export const HABIT_COLORS = [
  '#10b981', // emerald
  '#3b82f6', // blue
  '#f59e0b', // amber
  '#ef4444', // red
  '#8b5cf6', // violet
  '#ec4899', // pink
  '#06b6d4', // cyan
  '#84cc16', // lime
];

export function newHabit(partial: Partial<Habit> = {}, now = Date.now()): Habit {
  const id = uid('habit');
  return {
    id,
    title: '',
    frequency: 'daily',
    schedule: [1, 2, 3, 4, 5], // Mon-Fri default
    archived: false,
    history: [],
    color: HABIT_COLORS[Math.floor(Math.random() * HABIT_COLORS.length)],
    createdAt: now,
    updatedAt: now,
    ...partial,
  };
}

export function normalizeHabit(raw: Partial<Habit> & { id: string }): Habit {
  return { ...newHabit({}, raw.createdAt ?? Date.now()), ...raw, history: raw.history ?? [], schedule: raw.schedule ?? [] };
}

/** Check if a habit is scheduled for a given date. */
export function isScheduled(habit: Habit, date: Date): boolean {
  const day = date.getDay(); // 0 = Sunday
  switch (habit.frequency) {
    case 'daily':
      return true;
    case 'weekdays':
      return habit.schedule.includes(day);
    case 'n_per_week':
      return habit.schedule.length > 0; // any day counts; we track count per week
    default:
      return false;
  }
}

/** Get the week number (ISO week) for a date string YYYY-MM-DD. */
export function weekOf(dateStr: string): number {
  const d = new Date(dateStr + 'T12:00');
  const yearStart = new Date(d.getFullYear(), 0, 1);
  const diff = (d.getTime() - yearStart.getTime()) / DAY_MS;
  return Math.ceil((diff + yearStart.getDay()) / 7);
}

/** Get start of week (Monday) for a date string. Returns YYYY-MM-DD. */
export function weekStart(dateStr: string): string {
  const d = new Date(dateStr + 'T12:00');
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day; // Monday = 1
  d.setDate(d.getDate() + diff);
  return todayKey(d);
}

/** Check if a habit was completed on a specific date. */
export function isCheckedIn(habit: Habit, dateStr: string): boolean {
  return habit.history.includes(dateStr);
}

/**
 * Current streak: consecutive scheduled days ending today (or yesterday if today not done)
 * where the habit was checked in.
 */
export function currentStreak(habit: Habit, today = new Date()): number {
  const todayStr = todayKey(today);
  let streak = 0;
  const d = new Date(today);

  // If today is scheduled but not checked in, start from yesterday
  if (isScheduled(habit, d) && !isCheckedIn(habit, todayStr)) {
    d.setDate(d.getDate() - 1);
  }

  while (true) {
    const ds = todayKey(d);
    if (isScheduled(habit, d)) {
      if (!isCheckedIn(habit, ds)) break;
      streak++;
    }
    d.setDate(d.getDate() - 1);
    // Safety cap
    if (streak > 500) break;
  }
  return streak;
}

/** Best streak ever (max consecutive scheduled days checked in). */
export function bestStreak(habit: Habit): number {
  if (!habit.history.length) return 0;
  const sorted = habit.history.slice().sort();
  let best = 1;
  let current = 1;
  for (let i = 1; i < sorted.length; i++) {
    const prev = new Date(sorted[i - 1] + 'T12:00');
    const curr = new Date(sorted[i] + 'T12:00');
    const diff = Math.round((curr.getTime() - prev.getTime()) / DAY_MS);
    if (diff === 1) {
      current++;
      best = Math.max(best, current);
    } else {
      current = 1;
    }
  }
  return best;
}

/**
 * 12-week contribution heatmap data.
 * Returns array of { week: 'YYYY-MM-DD', count: number, days: { date: 'YYYY-MM-DD', checked: boolean, scheduled: boolean }[] }
 */
export function heatmapData(habit: Habit, weeks = 12, today = new Date()): Array<{
  week: string;
  count: number;
  days: Array<{ date: string; checked: boolean; scheduled: boolean }>;
}> {
  const start = new Date(today);
  start.setDate(start.getDate() - (weeks - 1) * 7);
  // Normalize to Monday
  const day = start.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  start.setDate(start.getDate() + diff);

  const out: Array<{ week: string; count: number; days: Array<{ date: string; checked: boolean; scheduled: boolean }> }> = [];

  for (let w = 0; w < weeks; w++) {
    const monday = new Date(start);
    monday.setDate(monday.getDate() + w * 7);
    const weekStr = todayKey(monday);
    const days: Array<{ date: string; checked: boolean; scheduled: boolean }> = [];
    let count = 0;

    for (let d = 0; d < 7; d++) {
      const date = new Date(monday);
      date.setDate(date.getDate() + d);
      const ds = todayKey(date);
      const scheduled = isScheduled(habit, date);
      const checked = isCheckedIn(habit, ds);
      if (scheduled && checked) count++;
      days.push({ date: ds, checked, scheduled });
    }
    out.push({ week: weekStr, count, days });
  }
  return out;
}

/** Check in a habit for today (or a specific date). Returns updated habit. */
export function checkIn(habit: Habit, dateStr = todayKey()): Habit {
  if (habit.history.includes(dateStr)) return habit;
  return {
    ...habit,
    history: [...habit.history, dateStr].sort(),
    lastCheckIn: dateStr,
    updatedAt: Date.now(),
  };
}

/** Undo check-in for a date. Returns updated habit. */
export function undoCheckIn(habit: Habit, dateStr: string): Habit {
  if (!habit.history.includes(dateStr)) return habit;
  return {
    ...habit,
    history: habit.history.filter(d => d !== dateStr),
    updatedAt: Date.now(),
  };
}

/** Days checked in this week (Mon-Sun). */
export function checkedThisWeek(habit: Habit, weekStartStr?: string): number {
  const ws = weekStartStr ?? weekStart(todayKey());
  const we = new Date(ws + 'T12:00');
  we.setDate(we.getDate() + 6);
  const weekEndStr = todayKey(we);
  return habit.history.filter(d => d >= ws && d <= weekEndStr).length;
}

/** Target for this week. */
export function weeklyTarget(habit: Habit): number {
  if (habit.frequency === 'daily') return 7;
  if (habit.frequency === 'weekdays') return habit.schedule.length;
  return habit.schedule[0] || 1; // n_per_week: first element is target count
}

// ---------------------------------------------------------------------------
// Eisenhower Matrix (quadrants: 0=Urgent+Important, 1=Not Urgent+Important, 2=Urgent+Not Important, 3=Not Urgent+Not Important)

export type Quadrant = 0 | 1 | 2 | 3;

export interface MatrixItem {
  id: string;
  title: string;
  quadrant: Quadrant;
  /** Optional link to a Task id from state. */
  taskId?: string;
  /** Optional due date (timestamp). */
  dueDate?: number;
  done: boolean;
  createdAt: number;
  updatedAt: number;
}

export const QUADRANT_LABELS: Record<Quadrant, { title: string; color: string; icon: string }> = {
  0: { title: 'Do First', color: '#ef4444', icon: 'zap' },
  1: { title: 'Schedule', color: '#3b82f6', icon: 'calendar' },
  2: { title: 'Delegate', color: '#f59e0b', icon: 'users' },
  3: { title: 'Delete', color: '#6b7280', icon: 'trash-2' },
};

export function newMatrixItem(partial: Partial<MatrixItem> = {}, now = Date.now()): MatrixItem {
  return {
    id: uid('matrix'),
    title: '',
    quadrant: 1,
    done: false,
    createdAt: now,
    updatedAt: now,
    ...partial,
  };
}

export function moveItemToQuadrant(items: readonly MatrixItem[], id: string, quadrant: Quadrant): MatrixItem[] {
  return items.map(i => (i.id === id ? { ...i, quadrant, updatedAt: Date.now() } : i));
}

export function toggleMatrixItem(items: readonly MatrixItem[], id: string): MatrixItem[] {
  return items.map(i => (i.id === id ? { ...i, done: !i.done, updatedAt: Date.now() } : i));
}

export function deleteMatrixItem(items: readonly MatrixItem[], id: string): MatrixItem[] {
  return items.filter(i => i.id !== id);
}

export function importTasksAsMatrixItems(tasks: Array<{ id: string; title: string; dueDate?: number; priority?: string }>): MatrixItem[] {
  const now = Date.now();
  return tasks.map(t => {
    let quadrant: Quadrant = 1;
    const urgent = t.dueDate && t.dueDate < now + 3 * DAY_MS;
    const important = t.priority === 'high';
    if (urgent && important) quadrant = 0;
    else if (!urgent && important) quadrant = 1;
    else if (urgent && !important) quadrant = 2;
    else quadrant = 3;
    return {
      id: uid('matrix'),
      title: t.title,
      quadrant,
      taskId: t.id,
      dueDate: t.dueDate,
      done: false,
      createdAt: now,
      updatedAt: now,
    };
  });
}

// ---------------------------------------------------------------------------
// Weekly Review

export interface WeeklyReview {
  week: string; // YYYY-MM-DD (Monday of that week)
  wins: string;
  struggles: string;
  nextWeekTop3: string;
  hoursTarget: number;
  actualHours?: number;
  xpEarned?: number;
  streakAtWeekEnd?: number;
  createdAt: number;
  updatedAt: number;
}

export function newWeeklyReview(week: string, partial: Partial<WeeklyReview> = {}, now = Date.now()): WeeklyReview {
  return {
    week,
    wins: '',
    struggles: '',
    nextWeekTop3: '',
    hoursTarget: 10,
    createdAt: now,
    updatedAt: now,
    ...partial,
  };
}

export function prefillReviewFromStats(
  week: string,
  history: Array<{ date: string; xp: number; minutes: number; answers: number; correct: number }>,
  streak: number
): Partial<WeeklyReview> {
  const weekStart = new Date(week + 'T12:00');
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekEnd.getDate() + 6);
  const weekDays = history.filter(h => h.date >= week && h.date <= todayKey(weekEnd));
  const totalMinutes = weekDays.reduce((s, d) => s + d.minutes, 0);
  const totalXp = weekDays.reduce((s, d) => s + d.xp, 0);
  return {
    hoursTarget: Math.round(totalMinutes / 60) || 10,
    actualHours: Math.round(totalMinutes / 60),
    xpEarned: totalXp,
    streakAtWeekEnd: streak,
  };
}

// ---------------------------------------------------------------------------
// Time-block planner

export interface TimeBlock {
  id: string;
  date: string; // YYYY-MM-DD
  startMin: number; // Minutes from midnight
  duration: number; // Minutes
  title: string;
  color?: string;
  /** Optional link to Task/Goal/Matrix item. */
  refId?: string;
  refType?: 'task' | 'matrix' | 'habit' | 'custom';
  createdAt: number;
  updatedAt: number;
}

export function newTimeBlock(partial: Partial<TimeBlock> = {}, now = Date.now()): TimeBlock {
  return {
    id: uid('block'),
    date: todayKey(),
    startMin: 9 * 60, // 09:00
    duration: 60,
    title: '',
    color: '#3b82f6',
    createdAt: now,
    updatedAt: now,
    ...partial,
  };
}

/** Check if two blocks overlap on the same date. */
export function blocksOverlap(a: TimeBlock, b: TimeBlock): boolean {
  if (a.date !== b.date) return false;
  const aEnd = a.startMin + a.duration;
  const bEnd = b.startMin + b.duration;
  return a.startMin < bEnd && b.startMin < aEnd;
}

/** Find all blocks overlapping with the given block. */
export function overlappingBlocks(blocks: readonly TimeBlock[], block: TimeBlock): TimeBlock[] {
  return blocks.filter(b => b.id !== block.id && blocksOverlap(b, block));
}

/** Validate that a block doesn't overlap others (except itself). */
export function validateBlock(blocks: readonly TimeBlock[], block: TimeBlock): { valid: boolean; conflicts: TimeBlock[] } {
  const conflicts = overlappingBlocks(blocks, block);
  return { valid: conflicts.length === 0, conflicts };
}

/** Sort blocks by start time for a given date. */
export function sortBlocks(blocks: readonly TimeBlock[]): TimeBlock[] {
  return blocks.slice().sort((a, b) => a.startMin - b.startMin);
}

/** Snap minutes to nearest 30-minute boundary. */
export function snapTo30(min: number): number {
  return Math.round(min / 30) * 30;
}

/** Format minutes as HH:MM. */
export function formatTime(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Parse HH:MM to minutes. */
export function parseTime(str: string): number {
  const [h, m] = str.split(':').map(Number);
  return h * 60 + (m || 0);
}
