/** Core lesson engine: scheduling questions, skip guard, scoring, crop clamping. Pure and testable. */
import type { Lesson, VideoQuestion, AnswerRecord, Response, Crop } from './types.js';
import { clamp, gradeTyped } from '../../core/util.js';

/** Sorted questions by timestamp. Questions outside the crop range are excluded (not clamped). */
export function sortedQuestions(lesson: Lesson): VideoQuestion[] {
  const crop = lesson.crop;
  const lo = crop?.start ?? 0;
  const hi = crop?.end ?? (lesson.duration ?? Infinity);
  return lesson.questions
    .filter(q => q.at >= lo && q.at <= hi)
    .sort((a, b) => a.at - b.at);
}

/** Next unanswered question at or after time t, else null. */
export function nextQuestion(lesson: Lesson, t: number, answered: Set<string>): VideoQuestion | null {
  const qs = sortedQuestions(lesson);
  for (const q of qs) {
    if (q.at >= t && !answered.has(q.id)) return q;
  }
  return null;
}

/** Questions the learner has passed but not answered (for skip-guard). */
export function skippedQuestions(lesson: Lesson, t: number, answered: Set<string>): VideoQuestion[] {
  const qs = sortedQuestions(lesson);
  return qs.filter(q => q.at < t && !answered.has(q.id));
}

/** Grade a response against a question. Returns { correct, close, earned }. */
export function gradeResponse(q: VideoQuestion, r: Response): { correct: boolean; close: boolean; earned: number } {
  if (q.kind === 'note') return { correct: true, close: false, earned: q.points };
  if (q.kind === 'mcq') {
    const choice = (r as { choice: number[] }).choice ?? [];
    const correct = (q.correct ?? []).sort();
    const ok = choice.length === correct.length && choice.every((c, i) => c === correct[i]);
    return { correct: ok, close: false, earned: ok ? q.points : 0 };
  }
  if (q.kind === 'tf') {
    const truth = (r as { truth: boolean }).truth;
    const ok = truth === q.truth;
    return { correct: ok, close: false, earned: ok ? q.points : 0 };
  }
  if (q.kind === 'short') {
    const text = (r as { text: string }).text ?? '';
    const ans = q.answers ?? [];
    // Check all answers; any 'correct' wins. If no 'correct', any 'close' is close.
    let hasClose = false;
    for (const a of ans) {
      const g = gradeTyped(a, text);
      if (g === 'correct') return { correct: true, close: false, earned: q.points };
      if (g === 'close') hasClose = true;
    }
    return { correct: false, close: hasClose, earned: 0 };
  }
  return { correct: false, close: false, earned: 0 };
}

/** Clamp crop to [0, duration]. Returns undefined if clamp makes it empty (start >= duration - 0.5). */
export function clampCrop(crop: Crop | undefined, duration: number): Crop | undefined {
  if (!crop) return undefined;
  if (crop.start >= Math.max(0, duration - 0.5)) return undefined;
  const start = clamp(crop.start, 0, Math.max(0, duration - 0.5));
  const end = clamp(crop.end, start + 0.5, duration);
  return { start, end };
}

/** Total available points in a lesson (excluding notes). */
export function maxScore(lesson: Lesson): number {
  return lesson.questions.reduce((s, q) => s + (q.kind === 'note' ? 0 : q.points), 0);
}

/** Compute lesson score from answer records + question snapshot. Notes don't count toward the percentage. */
export function computeScore(answers: AnswerRecord[], questions: VideoQuestion[]): { score: number; maxScore: number; percent: number } {
  const nonNotes = answers.filter(a => {
    const q = questions.find(qq => qq.id === a.qid);
    return q && q.kind !== 'note';
  });
  const score = nonNotes.reduce((s, a) => s + a.earned, 0);
  const maxS = questions.filter(q => q.kind !== 'note').reduce((s, q) => s + q.points, 0);
  return { score, maxScore: maxS, percent: maxS ? Math.round((score / maxS) * 100) : 100 };
}

/** Make a fresh attempt record skeleton. */
export function newAttempt(): { answers: AnswerRecord[]; startedAt: number } {
  return { answers: [], startedAt: Date.now() };
}

/** Seek to the earliest skipped question if no-skipping is enabled. */
export function enforceNoSkip(lesson: Lesson, currentTime: number, answered: Set<string>): number | null {
  if (!lesson.noSkipping) return null;
  const skipped = skippedQuestions(lesson, currentTime, answered);
  if (skipped.length) return skipped[0].at;
  return null;
}

/** Convert transcript cue time relative to crop. */
export function cropTime(t: number, crop: Crop | undefined): number {
  if (!crop) return t;
  return Math.max(0, t - crop.start);
}

/** Convert crop-relative time to absolute video time. */
export function unCropTime(t: number, crop: Crop | undefined): number {
  if (!crop) return t;
  return t + crop.start;
}
