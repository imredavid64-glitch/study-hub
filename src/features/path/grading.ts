/**
 * Pure grading logic for every exercise kind. Zero DOM, fully testable.
 */
import { gradeTyped } from '../../core/util.js';
import type { Exercise, Response, Verdict, WorkedStep } from './types.js';

/** Common helpers */
const trim = (s: string) => s.trim();
const eq = (a: string, b: string) => trim(a).toLowerCase() === trim(b).toLowerCase();

function simplifyFraction(n: number, d: number): [number, number] {
  const g = gcd(Math.abs(n), Math.abs(d));
  return [n / g, d / g];
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

function parseFraction(s: string): { num: number; den: number } | null {
  const m = s.trim().match(/^(-?\d+)\s*\/\s*(-?\d+)$/);
  if (!m) return null;
  const num = Number(m[1]);
  const den = Number(m[2]);
  if (den === 0) return null;
  return { num, den };
}

function parseRatio(s: string): { a: number; b: number } | null {
  const m = s.trim().match(/^(-?\d+(?:\.\d+)?)\s*[:/]\s*(-?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  return { a: Number(m[1]), b: Number(m[2]) };
}

/** Multiple choice */
export function gradeMcq(ex: Exercise, res: Response): Verdict {
  if (res.kind !== 'mcq') return { ok: false };
  const e = ex as Exercise & { kind: 'mcq' };
  const ok = res.index === e.answer;
  return ok
    ? { ok: true }
    : { ok: false, correctText: e.choices[e.answer], message: `The correct answer is: ${e.choices[e.answer]}` };
}

/** Numeric with optional tolerance and unit handling */
export function gradeNumeric(ex: Exercise, res: Response): Verdict {
  if (res.kind !== 'numeric') return { ok: false };
  const e = ex as Exercise & { kind: 'numeric' };
  const tol = e.tolerance ?? 0;

  // First check if it's a fraction (for requireSimplest)
  const frac = parseFraction(res.text);
  if (frac) {
    const val = frac.num / frac.den;
    const ok = Math.abs(val - e.answer) <= tol + 1e-9;
    if (ok && e.requireSimplest) {
      const [sn, sd] = simplifyFraction(frac.num, frac.den);
      if (sn !== frac.num || sd !== frac.den) {
        return { ok: false, close: true, correctText: e.answerText ?? `${sn}/${sd}`, message: 'Right value — simplify the fraction.' };
      }
    }
    if (ok) return { ok: true };
    return { ok: false, correctText: e.answerText ?? String(e.answer), message: `The answer is ${e.answerText ?? e.answer}${e.unit ? ' ' + e.unit : ''}.` };
  }

  // Regular number parsing
  const val = Number(res.text.replace(/,/g, ''));
  if (Number.isNaN(val)) {
    return { ok: false, correctText: e.answerText ?? String(e.answer), message: 'Please enter a number.' };
  }
  const ok = Math.abs(val - e.answer) <= tol + 1e-9;
  if (ok) return { ok: true };
  return { ok: false, correctText: e.answerText ?? String(e.answer), message: `The answer is ${e.answerText ?? e.answer}${e.unit ? ' ' + e.unit : ''}.` };
}

/** Typed text with typo tolerance and alternatives */
export function gradeTypedAns(ex: Exercise, res: Response): Verdict {
  if (res.kind !== 'typed') return { ok: false };
  const e = ex as Exercise & { kind: 'typed' };
  const grade = e.mode === 'ratio'
    ? gradeRatio(e.answer, res.text)
    : gradeTyped(e.answer, res.text);
  if (grade === 'correct') return { ok: true };
  if (grade === 'close') return { ok: false, close: true, correctText: e.answer, message: `Almost — the exact answer is: ${e.answer}` };
  return { ok: false, correctText: e.answer, message: `The answer is: ${e.answer}` };
}

/** Ratio answers: 3:2 ~ 6:4 ~ 1.5 ~ "3 to 2" */
function gradeRatio(expected: string, given: string): 'correct' | 'close' | 'wrong' {
  const exp = parseRatio(expected);
  const got = parseRatio(given);
  if (exp && got) {
    // Compare cross-products to avoid floating point
    return exp.a * got.b === exp.b * got.a ? 'correct' : 'wrong';
  }
  // Fall back to text grading
  return gradeTyped(expected, given);
}

/** Tap-to-arrange */
export function gradeArrange(ex: Exercise, res: Response): Verdict {
  if (res.kind !== 'arrange') return { ok: false };
  const e = ex as Exercise & { kind: 'arrange' };
  const tokens = res.tokens.map(trim);
  // Check exact answer
  if (tokens.length === e.answer.length && tokens.every((t, i) => eq(t, e.answer[i]))) return { ok: true };
  // Check alternatives
  if (e.alternatives) {
    for (const alt of e.alternatives) {
      if (tokens.length === alt.length && tokens.every((t, i) => eq(t, alt[i]))) return { ok: true };
    }
  }
  return { ok: false, correctText: e.answer.join(e.joiner ?? ' '), message: `The correct order is: ${e.answer.join(e.joiner ?? ' ')}` };
}

/** Match pairs */
export function gradeMatch(ex: Exercise, res: Response): Verdict {
  if (res.kind !== 'match') return { ok: false };
  const e = ex as Exercise & { kind: 'match' };
  const ok = res.mistakes === 0 && res.matched === e.pairs.length;
  if (ok) return { ok: true };
  return { ok: false, correctText: e.pairs.map(p => `${p.left} → ${p.right}`).join('; '), message: `Pairs: ${e.pairs.map(p => `${p.left} → ${p.right}`).join(', ')}` };
}

/** Fill the blank */
export function gradeBlank(ex: Exercise, res: Response): Verdict {
  if (res.kind !== 'blank') return { ok: false };
  const e = ex as Exercise & { kind: 'blank' };
  const grade = gradeTyped(e.answer, res.text);
  if (grade === 'correct') return { ok: true };
  if (grade === 'close') return { ok: false, close: true, correctText: e.answer, message: `Almost — the exact word is: ${e.answer}` };
  return { ok: false, correctText: e.answer, message: `The blank is: ${e.answer}` };
}

/** Predict then reveal */
export function gradePredict(ex: Exercise, res: Response): Verdict {
  if (res.kind !== 'predict') return { ok: false };
  const e = ex as Exercise & { kind: 'predict' };
  const ok = Math.abs(res.value - e.answer) <= e.tolerance + 1e-9;
  return ok
    ? { ok: true }
    : { ok: false, correctText: String(e.answer), message: `The value is ${e.answer}${e.slider.unit ? ' ' + e.slider.unit : ''}.` };
}

/** Worked steps — partial credit per step */
export function gradeSteps(ex: Exercise, res: Response): Verdict {
  if (res.kind !== 'steps') return { ok: false };
  const e = ex as Exercise & { kind: 'steps' };
  const r = res as Response & { kind: 'steps' };
  if (!r.done) return { ok: false, message: 'Keep working — submit when finished.' };
  if (r.wrongLines > 0) {
    return { ok: false, correctText: e.steps.map(s => s.line).join('\n'), message: `${r.wrongLines} step${r.wrongLines === 1 ? '' : 's'} need fixing. Full solution shown.` };
  }
  return { ok: true };
}

/** Main dispatcher */
export function gradeExercise(ex: Exercise, res: Response): Verdict {
  switch (ex.kind) {
    case 'mcq': return gradeMcq(ex, res);
    case 'numeric': return gradeNumeric(ex, res);
    case 'typed': return gradeTypedAns(ex, res);
    case 'arrange': return gradeArrange(ex, res);
    case 'match': return gradeMatch(ex, res);
    case 'blank': return gradeBlank(ex, res);
    case 'predict': return gradePredict(ex, res);
    case 'steps': return gradeSteps(ex, res);
    default: return { ok: false };
  }
}

/** Build a "mistakes replay" lesson from wrong exercises, mixing in new ones of same skills */
export interface MistakeReplay {
  exercises: Exercise[];
  /** Skills that appeared in the mistakes. */
  skills: string[];
}

export function buildMistakeReplay(wrongExercises: Exercise[], pool: Exercise[], perSkill = 2): MistakeReplay {
  const skills = [...new Set(wrongExercises.map(e => e.skill).filter(Boolean))] as string[];
  // Start with the wrong ones
  const replay: Exercise[] = [...wrongExercises];
  // Add fresh practice of the same skills
  for (const skill of skills) {
    const candidates = pool.filter(e => e.skill === skill && !replay.includes(e));
    const added = candidates.slice(0, perSkill);
    replay.push(...added);
  }
  return { exercises: replay, skills };
}

/** Worked solution renderer data */
export function getWorkedSolution(ex: Exercise): WorkedStep[] {
  if (ex.kind !== 'steps') return [];
  return ex.steps;
}
