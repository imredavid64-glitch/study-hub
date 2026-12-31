/**
 * Pure grading logic for question-bank practice (no DOM, no storage).
 *
 * The old Study Hub graded everything with `userAns.trim().toLowerCase() === correct.trim().toLowerCase()`.
 * That rule is kept for fill-in-the-blank (as the first check); multiple choice uses an exact, case-sensitive match. Fill-in-the-blank reuses the app-wide typo-tolerant
 * `gradeTyped`, and written answers are self-graded by the learner.
 */

import { gradeTyped, normalizeAnswer } from '../../core/util.js';

export type QuestionType = 'choice' | 'fill' | 'written';

/** Result of grading one answer. 'close' = accepted, but the learner mistyped it. */
export type Verdict = 'correct' | 'close' | 'wrong' | 'ungraded';

export interface Gradable {
  type: QuestionType;
  /** Correct answer (same field name as `Question.a`). */
  a: string;
}

/** Old-app rule: trimmed, case-insensitive exact match. */
export function exactMatch(expected: string, given: string): boolean {
  return expected.trim().toLowerCase() === given.trim().toLowerCase();
}

/**
 * Multiple choice: the learner clicks one of the options, so the match is exact (trimmed, case-SENSITIVE).
 * The old app compared case-insensitively, which would mark "aa" correct when the answer is "Aa" - and
 * one curated bank (AP Biology genotypes) has options differing only by case.
 */
export function gradeChoice(expected: string, given: string): Verdict {
  if (!given.trim()) return 'wrong';
  return expected.trim() === given.trim() ? 'correct' : 'wrong';
}

export function gradeFill(expected: string, given: string): Verdict {
  if (!given.trim()) return 'wrong';
  if (exactMatch(expected, given)) return 'correct';
  return gradeTyped(expected, given);
}

/** Auto-grade a question. Written questions return 'ungraded' until the learner self-grades. */
export function gradeAnswer(q: Gradable, given: string): Verdict {
  switch (q.type) {
    case 'choice': return gradeChoice(q.a, given);
    case 'fill': return gradeFill(q.a, given);
    case 'written': return 'ungraded';
  }
}

export type SelfGrade = 'got-it' | 'partly' | 'missed';

/** Credit for a verdict: 1 / 0.5 / 0. 'ungraded' counts as 0 (not yet graded). */
export function verdictScore(v: Verdict): number {
  return v === 'correct' || v === 'close' ? 1 : 0;
}

export function selfGradeScore(g: SelfGrade): number {
  return g === 'got-it' ? 1 : g === 'partly' ? 0.5 : 0;
}

export function selfGradeVerdict(g: SelfGrade): Verdict {
  return g === 'got-it' ? 'correct' : 'wrong';
}

/** Decide a question type from its shape, unless an explicit valid type is supplied. */
export function inferType(opts: { o?: readonly string[] | null; q?: string; type?: unknown }): QuestionType {
  const t = typeof opts.type === 'string' ? opts.type.toLowerCase().replace(/[^a-z]/g, '') : '';
  if (t === 'choice' || t === 'multiple' || t === 'multiplechoice' || t === 'mcq' || t === 'truefalse') {
    if (opts.o && opts.o.length >= 2) return 'choice';
  }
  if (t === 'fill' || t === 'fillblank' || t === 'fillintheblank') return 'fill';
  if (t === 'written' || t === 'short' || t === 'shortanswer' || t === 'open') return 'written';
  if (opts.o && opts.o.length >= 2) return 'choice';
  if (opts.q && /_{3,}|\[\s*blank\s*\]/i.test(opts.q)) return 'fill';
  return 'written';
}

export interface AnswerRecord {
  /** Index of the question within the session. */
  index: number;
  verdict: Verdict;
  /** Credit 0..1 (self-grade 'partly' gives 0.5). */
  score: number;
  /** True if the learner skipped / never answered. */
  skipped?: boolean;
}

export interface SessionSummary {
  total: number;
  answered: number;
  correct: number;
  wrong: number;
  skipped: number;
  /** Rounded percentage over all questions (skipped count as wrong). */
  percent: number;
  /** Total partial-credit score. */
  score: number;
}

/** Summarise a finished session. `total` is the number of questions presented. */
export function summarize(total: number, records: readonly AnswerRecord[]): SessionSummary {
  // Last record for an index wins.
  const byIdx = new Map<number, AnswerRecord>();
  for (const r of records) byIdx.set(r.index, r);
  let correct = 0;
  let wrong = 0;
  let skipped = 0;
  let score = 0;
  for (const r of byIdx.values()) {
    if (r.skipped) { skipped++; continue; }
    score += r.score;
    if (r.score >= 1) correct++;
    else wrong++;
  }
  const answered = correct + wrong;
  skipped += Math.max(0, total - byIdx.size);
  const percent = total > 0 ? Math.round((score / total) * 100) : 0;
  return { total, answered, correct, wrong, skipped, percent, score };
}

/** Normalised key for comparing answers/options regardless of case, spacing, accents and punctuation. */
export function answerKey(s: string): string {
  return normalizeAnswer(s);
}
