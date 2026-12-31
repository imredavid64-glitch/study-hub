/**
 * Smart Countdown Planner — pure logic ported from the old app: days to each
 * goal deadline, exam phase, per-day target, on-track flag, subject focus order
 * and the retrieval tasks offered for exams within 7 days.
 */
import { daysUntil } from './queue.js';

export interface CountdownGoal {
  id: string;
  title: string;
  subject: string;
  deadline: number;
  targetHours: number;
  status: 'active' | 'completed' | 'archived';
}

export interface CountdownSession {
  subject: string;
  startedAt: number;
  actualMinutes: number;
}

export interface ExamPhase {
  label: string;
  tone: 'retrieval' | 'review' | 'learning';
}

export interface CountdownRow {
  goalId: string;
  title: string;
  subject: string;
  deadline: number;
  days: number;
  phase: ExamPhase;
  minutes7d: number;
  /** Minutes per day still needed (0 = target met). */
  perDay: number;
  onTrack: boolean;
}

export interface CountdownPlan {
  rows: CountdownRow[];
  /** Subjects, nearest deadline first. */
  focusOrder: string[];
  /** Goals within 7 days that can get retrieval tasks. */
  imminent: CountdownRow[];
}

/** Old rule: <=3d retrieval only, <=7d retrieval phase, else learning phase. */
export function examPhase(days: number): ExamPhase {
  if (days <= 3) return { label: 'RETRIEVAL ONLY', tone: 'retrieval' };
  if (days <= 7) return { label: 'RETRIEVAL PHASE', tone: 'review' };
  return { label: 'LEARNING PHASE', tone: 'learning' };
}

export function buildCountdown(goals: CountdownGoal[], sessions: CountdownSession[], now: number): CountdownPlan {
  const weekAgo = now - 7 * 86_400_000;
  const rows: CountdownRow[] = goals
    .filter(g => g.status === 'active' && daysUntil(g.deadline, now) >= 0)
    .map(g => {
      const days = daysUntil(g.deadline, now);
      const minutes7d = Math.round(
        sessions.filter(s => s.subject === g.subject && s.startedAt >= weekAgo).reduce((sum, s) => sum + (s.actualMinutes || 0), 0),
      );
      const daysLeft = Math.max(1, days);
      const dailyMin = g.targetHours > 0 ? g.targetHours * 60 : 0;
      const totalTarget = dailyMin * daysLeft;
      const remaining = Math.max(0, totalTarget - minutes7d);
      const perDay = dailyMin > 0 ? Math.round(remaining / daysLeft) : Math.max(0, Math.round(30 - minutes7d / Math.max(days, 1)));
      const onTrack = perDay <= 0 || minutes7d >= totalTarget;
      return { goalId: g.id, title: g.title, subject: g.subject, deadline: g.deadline, days, phase: examPhase(days), minutes7d, perDay, onTrack };
    })
    .sort((a, b) => a.deadline - b.deadline);

  const focusOrder: string[] = [];
  for (const r of rows) if (r.subject && !focusOrder.includes(r.subject)) focusOrder.push(r.subject);
  return { rows, focusOrder, imminent: rows.filter(r => r.days <= 7) };
}

export interface CountdownTaskDraft {
  title: string;
  subject: string;
  dueDate: number;
}

/** The three retrieval tasks per imminent exam, skipping titles already on the board (case-insensitive). */
export function countdownTasks(imminent: CountdownRow[], existingTitles: string[], now: number): CountdownTaskDraft[] {
  const seen = new Set(existingTitles.map(t => t.toLowerCase()));
  const out: CountdownTaskDraft[] = [];
  for (const x of imminent) {
    const subject = x.subject || x.title;
    [
      `Retrieval practice: ${subject} (exam prep)`,
      `Flashcard sprint: ${subject}`,
      `Timed practice test: ${subject}`,
    ].forEach((title, i) => {
      if (seen.has(title.toLowerCase())) return;
      seen.add(title.toLowerCase());
      out.push({ title, subject: x.subject || subject, dueDate: now + i * 86_400_000 });
    });
  }
  return out;
}
