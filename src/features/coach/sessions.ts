/**
 * Study-session logging helpers. Sessions live in the shared `state.sessions`
 * (written only through `state.addStudySession`); this module validates form
 * input and builds the payload, and filters/totals the history. Pure.
 */
import type { StudySession } from '../../core/types.js';

export type SessionPayload = Omit<StudySession, 'id' | 'createdAt' | 'userId'>;

export interface SessionForm {
  subject: string;
  topic?: string;
  method: string;
  minutes: number;
  /** 1-10 */
  quality: number;
  notes?: string;
  /** When the session ended; defaults to now. */
  endedAt?: number;
}

/** Study methods offered in the log form, mapped onto StudySession.mode. */
export const SESSION_METHODS: { id: string; label: string; mode: StudySession['mode'] }[] = [
  { id: 'reading', label: 'Reading / notes', mode: 'notes' },
  { id: 'flashcards', label: 'Flashcards', mode: 'cards' },
  { id: 'practice', label: 'Practice questions', mode: 'quiz' },
  { id: 'recall', label: 'Active recall', mode: 'recall' },
  { id: 'mock', label: 'Mock test / past paper', mode: 'mock' },
  { id: 'tutor', label: 'AI tutor', mode: 'tutor' },
  { id: 'other', label: 'Other', mode: 'custom' },
];

export const MAX_SESSION_MINUTES = 12 * 60;

export interface ValidationResult {
  ok: boolean;
  errors: Partial<Record<'subject' | 'minutes' | 'quality', string>>;
  payload?: SessionPayload;
}

const clampQuality = (n: number): StudySession['quality'] => Math.min(10, Math.max(1, Math.round(n))) as StudySession['quality'];

export function buildSessionPayload(form: SessionForm, now = Date.now()): ValidationResult {
  const errors: ValidationResult['errors'] = {};
  const subject = form.subject.trim();
  const minutes = Math.round(Number(form.minutes));
  const quality = Number(form.quality);
  if (!subject) errors.subject = 'Enter a subject.';
  if (!Number.isFinite(minutes) || minutes < 1) errors.minutes = 'Enter at least 1 minute.';
  else if (minutes > MAX_SESSION_MINUTES) errors.minutes = 'That is over 12 hours; check the number.';
  if (!Number.isFinite(quality) || quality < 1 || quality > 10) errors.quality = 'Rate focus from 1 to 10.';
  if (Object.keys(errors).length) return { ok: false, errors };

  const endedAt = form.endedAt && Number.isFinite(form.endedAt) && form.endedAt <= now + 60_000 ? form.endedAt : now;
  const mode = SESSION_METHODS.find(m => m.id === form.method)?.mode ?? 'custom';
  const payload: SessionPayload = {
    subject,
    topic: form.topic?.trim() || undefined,
    mode,
    plannedMinutes: minutes,
    actualMinutes: minutes,
    quality: clampQuality(quality),
    notes: form.notes?.trim() || undefined,
    startedAt: endedAt - minutes * 60_000,
    endedAt,
  };
  return { ok: true, errors, payload };
}

export function methodLabel(mode: StudySession['mode']): string {
  return SESSION_METHODS.find(m => m.mode === mode)?.label ?? 'Study';
}

/** Distinct subjects, most recent first (used for the form's suggestions). */
export function subjectsOf(sessions: readonly StudySession[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of [...sessions].sort((a, b) => b.startedAt - a.startedAt)) {
    const k = (s.subject || '').trim();
    if (k && !seen.has(k.toLowerCase())) {
      seen.add(k.toLowerCase());
      out.push(k);
    }
  }
  return out;
}

export function filterSessions(sessions: readonly StudySession[], subject: string): StudySession[] {
  const list = subject && subject !== 'all' ? sessions.filter(s => (s.subject || '').toLowerCase() === subject.toLowerCase()) : [...sessions];
  return list.sort((a, b) => b.startedAt - a.startedAt);
}

export function totalsOf(sessions: readonly StudySession[]): { count: number; minutes: number; avgQuality: number } {
  const minutes = sessions.reduce((s, x) => s + (x.actualMinutes || 0), 0);
  const avg = sessions.length ? Math.round((sessions.reduce((s, x) => s + (x.quality || 0), 0) / sessions.length) * 10) / 10 : 0;
  return { count: sessions.length, minutes, avgQuality: avg };
}
