/**
 * Pure ranking logic for the Today "What to do now" queue and the old
 * "Next 15 Minutes" card — testable, no DOM / state / db dependencies.
 *
 * The caller builds a QueueSnapshot from real app data (state, mastery, library)
 * and gets back a ranked list of actions, each routed to a tab.
 */
import type { TabId } from '../../core/config.js';

const DAY_MS = 86_400_000;

export type QueueKind = 'task' | 'goal' | 'mastery' | 'cards' | 'streak' | 'focus' | 'setup';

export interface QueueAction {
  tab: TabId;
  params?: Record<string, string>;
  label: string;
}

export interface QueueItem {
  id: string;
  kind: QueueKind;
  title: string;
  reason: string;
  /** Rough time cost; Next 15 caps this at 15. */
  minutes: number;
  /** Higher = do sooner. */
  score: number;
  action: QueueAction;
}

export interface QueueTask {
  id: string;
  title: string;
  subject: string;
  dueDate?: number;
  estimatedMinutes: number;
  status: 'todo' | 'in_progress' | 'done' | 'archived';
  priority: 'high' | 'medium' | 'low';
}

export interface QueueGoal {
  id: string;
  title: string;
  subject: string;
  deadline: number;
  status: 'active' | 'completed' | 'archived';
}

export interface DueSet {
  setId: string;
  title: string;
  due: number;
}

export interface QueueSnapshot {
  now: number;
  tasks: QueueTask[];
  goals: QueueGoal[];
  /** Quick-review flashcards in app state whose dueDate has passed. */
  flashcardsDue: number;
  /** Library sets (incl. notebook flashcard sets) with mastery items due. */
  masteryDue: DueSet[];
  /** Streak info from streakInfo(). */
  streak: StreakInfo;
}

export interface StreakInfo {
  /** Consecutive days with a session, ending today. */
  current: number;
  hadSessionToday: boolean;
  /** Run of days ending yesterday when today has no session yet. */
  atRiskDays: number;
}

/** Local-midnight day index so day differences ignore the time of day. */
export function dayIndex(ts: number): number {
  const d = new Date(ts);
  return Math.round(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / DAY_MS);
}

/** Whole calendar days from `now` until `ts` (negative = past). */
export function daysUntil(ts: number, now: number): number {
  return dayIndex(ts) - dayIndex(now);
}

/** Streak facts derived from session start times. A streak is "at risk" when yesterday had a session but today has none. */
export function streakInfo(sessionStarts: number[], now: number): StreakInfo {
  const days = new Set(sessionStarts.map(dayIndex));
  const today = dayIndex(now);
  const hadSessionToday = days.has(today);
  let current = 0;
  if (hadSessionToday) {
    while (days.has(today - current)) current++;
    return { current, hadSessionToday, atRiskDays: 0 };
  }
  let latest = today - 1;
  while (latest >= 0 && !days.has(latest)) latest--;
  let run = 0;
  while (latest - run >= 0 && days.has(latest - run)) run++;
  return { current: 0, hadSessionToday, atRiskDays: run };
}

function dueLabel(days: number): string {
  if (days < 0) return `${-days} day${days === -1 ? '' : 's'} overdue`;
  if (days === 0) return 'due today';
  if (days === 1) return 'due tomorrow';
  return `due in ${days} days`;
}

const PRIORITY_BONUS = { high: 6, medium: 3, low: 0 } as const;

function taskItems(s: QueueSnapshot): QueueItem[] {
  const out: QueueItem[] = [];
  for (const t of s.tasks) {
    if (t.status === 'done' || t.status === 'archived' || t.dueDate === undefined) continue;
    const days = daysUntil(t.dueDate, s.now);
    if (days > 3) continue;
    const base = days < 0 ? 100 + Math.min(-days, 10) : days === 0 ? 90 : days === 1 ? 78 : days === 2 ? 66 : 55;
    out.push({
      id: `task:${t.id}`,
      kind: 'task',
      title: t.title,
      reason: `${t.subject ? t.subject + ' - ' : ''}${dueLabel(days)}`,
      minutes: Math.max(5, t.estimatedMinutes || 25),
      score: base + PRIORITY_BONUS[t.priority],
      action: { tab: 'plan', label: 'Open task' },
    });
  }
  return out;
}

function goalItems(s: QueueSnapshot): QueueItem[] {
  const out: QueueItem[] = [];
  for (const g of s.goals) {
    if (g.status !== 'active') continue;
    const days = daysUntil(g.deadline, s.now);
    if (days < 0 || days > 7) continue;
    const base = days <= 1 ? 95 : days <= 3 ? 80 : days <= 7 ? 60 : 35;
    const exam = days <= 3;
    out.push({
      id: `goal:${g.id}`,
      kind: 'goal',
      title: exam ? `Retrieval practice: ${g.subject || g.title}` : `Study ${g.subject || g.title}`,
      reason: `"${g.title}" ${dueLabel(days)}`,
      minutes: 25,
      score: base,
      action: { tab: 'learn', label: exam ? 'Practise now' : 'Start studying' },
    });
  }
  return out;
}

function masteryItems(s: QueueSnapshot): QueueItem[] {
  return [...s.masteryDue]
    .filter(d => d.due > 0)
    .sort((a, b) => b.due - a.due)
    .slice(0, 2)
    .map(d => ({
      id: `mastery:${d.setId}`,
      kind: 'mastery' as const,
      title: `Review ${d.due} due card${d.due === 1 ? '' : 's'}: ${d.title}`,
      reason: 'Spaced repetition - reviewing on time keeps them from slipping',
      minutes: Math.max(5, Math.min(15, Math.ceil(d.due / 2))),
      score: 55 + Math.min(d.due, 30) / 2,
      action: { tab: 'mastery' as TabId, params: { set: d.setId }, label: 'Review' },
    }));
}

function cardItems(s: QueueSnapshot): QueueItem[] {
  if (s.flashcardsDue <= 0) return [];
  return [
    {
      id: 'cards:flashcards',
      kind: 'cards',
      title: `Flashcard session (${s.flashcardsDue} due)`,
      reason: 'Quick-review cards are ready for another look',
      minutes: Math.max(5, Math.min(15, Math.ceil(s.flashcardsDue / 2))),
      score: 50 + Math.min(s.flashcardsDue, 20) / 2,
      action: { tab: 'learn', label: 'Review cards' },
    },
  ];
}

function streakItems(s: QueueSnapshot): QueueItem[] {
  if (s.streak.hadSessionToday || s.streak.atRiskDays < 1) return [];
  const hour = new Date(s.now).getHours();
  // Gets more urgent as the day runs out.
  const evening = hour >= 18 ? 10 : 0;
  return [
    {
      id: 'streak:risk',
      kind: 'streak',
      title: `Keep your ${s.streak.atRiskDays}-day streak alive`,
      reason: 'No study session logged yet today',
      minutes: 15,
      score: 75 + evening,
      action: { tab: 'today', label: 'Start a focus session' },
    },
  ];
}

function fallbackItems(s: QueueSnapshot): QueueItem[] {
  const active = s.goals.filter(g => g.status === 'active').sort((a, b) => a.deadline - b.deadline);
  if (!active.length) {
    return [
      {
        id: 'setup:goal',
        kind: 'setup',
        title: 'Set your first goal',
        reason: 'A goal with a deadline lets Study Hub plan your next steps',
        minutes: 5,
        score: 8,
        action: { tab: 'plan', label: 'Add a goal' },
      },
    ];
  }
  const g = active[0];
  return [
    {
      id: 'focus:nearest',
      kind: 'focus',
      title: `15-minute focus on ${g.subject || g.title}`,
      reason: `Nearest goal: "${g.title}"`,
      minutes: 15,
      score: 10,
      action: { tab: 'today', label: 'Start a focus session' },
    },
  ];
}

/** Ranked next-best actions, best first. Always returns at least one item. */
export function rankQueue(s: QueueSnapshot, limit = 5): QueueItem[] {
  const all = [...taskItems(s), ...goalItems(s), ...masteryItems(s), ...cardItems(s), ...streakItems(s)];
  // Only add the low-priority fallback when nothing real is pending.
  if (!all.length) all.push(...fallbackItems(s));
  const seen = new Set<string>();
  return all
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .filter(i => (seen.has(i.id) ? false : (seen.add(i.id), true)))
    .slice(0, limit);
}

/** Next 15 Minutes: the queue item at `idx` (wraps around, so "Pick again" cycles) with its time capped at 15. */
export function nextFifteen(queue: QueueItem[], idx: number): QueueItem | null {
  if (!queue.length) return null;
  const item = queue[((idx % queue.length) + queue.length) % queue.length];
  return { ...item, minutes: Math.min(15, item.minutes) };
}
