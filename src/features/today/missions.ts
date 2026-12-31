/**
 * Daily Mission — pure logic.
 *
 * The headline is the old app's one-line mission (tasks due today, else the
 * nearest goal, else "add a goal"). The three small objectives with progress
 * bars are NEW (the old app had no multi-objective mission), derived from
 * today's sessions, answered cards and completed tasks.
 */
import { daysUntil } from './queue.js';

export interface MissionTask {
  title: string;
  dueDate?: number;
  status: 'todo' | 'in_progress' | 'done' | 'archived';
  completedAt?: number;
}

export interface MissionGoal {
  title: string;
  deadline: number;
  status: 'active' | 'completed' | 'archived';
}

export interface MissionSnapshot {
  now: number;
  tasks: MissionTask[];
  goals: MissionGoal[];
  /** Focus minutes logged today. */
  minutesToday: number;
  /** Cards / questions answered today (progress.today().answers). */
  answersToday: number;
}

export interface Objective {
  id: 'minutes' | 'cards' | 'task';
  label: string;
  value: number;
  target: number;
  percent: number;
  done: boolean;
}

export interface DailyMission {
  headline: string;
  objectives: Objective[];
  doneCount: number;
  complete: boolean;
}

export const MISSION_MINUTES = 15;
export const MISSION_CARDS = 10;
export const MISSION_TASKS = 1;

function sameDay(a: number, b: number): boolean {
  return daysUntil(a, b) === 0;
}

function objective(id: Objective['id'], label: string, value: number, target: number): Objective {
  const v = Math.max(0, value);
  return { id, label, value: Math.min(v, target), target, percent: Math.min(100, Math.round((v / target) * 100)), done: v >= target };
}

/** Old one-line mission: due-today tasks, else nearest goal, else prompt to add a goal. */
export function missionHeadline(s: MissionSnapshot): string {
  const dueToday = s.tasks.filter(t => t.status !== 'done' && t.status !== 'archived' && t.dueDate !== undefined && daysUntil(t.dueDate, s.now) <= 0).length;
  if (dueToday > 0) return `Complete ${dueToday} task${dueToday === 1 ? '' : 's'} due today`;
  const goal = s.goals.filter(g => g.status === 'active' && daysUntil(g.deadline, s.now) >= 0).sort((a, b) => a.deadline - b.deadline)[0];
  if (goal) return `Work toward "${goal.title}" (due ${new Date(goal.deadline).toLocaleDateString()})`;
  return 'Add your first study goal';
}

export function buildMission(s: MissionSnapshot): DailyMission {
  const doneToday = s.tasks.filter(t => t.status === 'done' && t.completedAt !== undefined && sameDay(t.completedAt, s.now)).length;
  const objectives = [
    objective('minutes', `Focus for ${MISSION_MINUTES} minutes`, s.minutesToday, MISSION_MINUTES),
    objective('cards', `Answer ${MISSION_CARDS} cards`, s.answersToday, MISSION_CARDS),
    objective('task', 'Finish a task', doneToday, MISSION_TASKS),
  ];
  const doneCount = objectives.filter(o => o.done).length;
  return { headline: missionHeadline(s), objectives, doneCount, complete: doneCount === objectives.length };
}
