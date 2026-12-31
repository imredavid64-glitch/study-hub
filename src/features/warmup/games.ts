/**
 * Pure game logic for the Warm-up module: problem generation (with an
 * injectable RNG so tests are deterministic), scoring, word jumble, focus
 * check scoring and the persisted-data model. No DOM dependencies.
 */
import { clamp, normalizeAnswer } from '../../core/util.js';

/** Returns a float in [0, 1) — Math.random in the app, a seeded generator in tests. */
export type Rng = () => number;

/** Small seeded PRNG (mulberry32) for reproducible problem sets. */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Inclusive integer in [min, max]. */
export function randInt(rng: Rng, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

/** Fisher-Yates using the injected RNG (core/util shuffle is hard-wired to Math.random). */
export function shuffleWith<T>(arr: readonly T[], rng: Rng): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ------------------------------------------------------------------- summaries

/** Common end-of-game result used for best-score tracking. */
export interface GameSummary {
  score: number;
  /** 0-100 */
  accuracy: number;
  /** Mean answer time in ms (0 when nothing was answered correctly) */
  avgMs: number;
  correct: number;
  total: number;
}

export interface RoundResult {
  correct: boolean;
  ms: number;
}

/** 0 at 6s or slower, up to 10 for an instant answer. */
export function speedBonus(ms: number): number {
  return clamp(Math.round((6000 - ms) / 600), 0, 10);
}

export function gradeLabel(accuracy: number): string {
  if (accuracy >= 80) return 'Outstanding!';
  if (accuracy >= 60) return 'Good effort!';
  if (accuracy >= 40) return 'Keep practicing!';
  return 'Try again!';
}

/** Generic scoring for round-based games: base points + speed bonus per correct round. */
export function scoreRounds(results: readonly RoundResult[], total = results.length, base = 20): GameSummary {
  const right = results.filter(r => r.correct);
  const score = right.reduce((s, r) => s + base + speedBonus(r.ms), 0);
  const avgMs = right.length ? right.reduce((s, r) => s + r.ms, 0) / right.length : 0;
  return {
    score,
    accuracy: total > 0 ? Math.round((right.length / total) * 100) : 0,
    avgMs: Math.round(avgMs),
    correct: right.length,
    total,
  };
}

// ------------------------------------------------------------------ arithmetic

export const ARITH_TOTAL = 20;
/** The old README quoted 30s, which is not realistic for 20 problems on a phone keypad. */
export const ARITH_TIME_MS = 60_000;

export type ArithOp = '+' | '-' | '×';

export interface ArithProblem {
  a: number;
  b: number;
  op: ArithOp;
  answer: number;
  /** 0 = single digits, 1 = 10-100, 2 = 50-100 */
  tier: 0 | 1 | 2;
}

/** Operand ranges per tier: 1-10 -> 10-100 -> 50-100. */
export const ARITH_RANGES: ReadonlyArray<readonly [number, number]> = [
  [1, 10],
  [10, 100],
  [50, 100],
];

export function arithmeticTier(index: number, total = ARITH_TOTAL): 0 | 1 | 2 {
  return clamp(Math.floor((index * 3) / Math.max(1, total)), 0, 2) as 0 | 1 | 2;
}

export function makeArithmeticProblem(index: number, rng: Rng, total = ARITH_TOTAL): ArithProblem {
  const tier = arithmeticTier(index, total);
  const [lo, hi] = ARITH_RANGES[tier];
  // Times tables only on the warm-up tier; bigger multiplication is not "mental maths" any more.
  const ops: ArithOp[] = tier === 0 ? ['+', '-', '×'] : ['+', '-'];
  const op = ops[Math.floor(rng() * ops.length)];
  let a = randInt(rng, lo, hi);
  let b = randInt(rng, lo, hi);
  if (op === '-' && a < b) [a, b] = [b, a];
  const answer = op === '+' ? a + b : op === '-' ? a - b : a * b;
  return { a, b, op, answer, tier };
}

export function generateArithmeticSet(rng: Rng, total = ARITH_TOTAL): ArithProblem[] {
  return Array.from({ length: total }, (_, i) => makeArithmeticProblem(i, rng, total));
}

export interface ArithResult extends RoundResult {
  tier: 0 | 1 | 2;
}

/** Harder tiers are worth more; faster answers earn up to +10. Unanswered problems count as wrong. */
export function scoreArithmetic(results: readonly ArithResult[], total = ARITH_TOTAL): GameSummary {
  const right = results.filter(r => r.correct);
  const score = right.reduce((s, r) => s + 10 + r.tier * 5 + speedBonus(r.ms), 0);
  const avgMs = right.length ? right.reduce((s, r) => s + r.ms, 0) / right.length : 0;
  return {
    score,
    accuracy: total > 0 ? Math.round((right.length / total) * 100) : 0,
    avgMs: Math.round(avgMs),
    correct: right.length,
    total,
  };
}

/** Lenient numeric parse for the answer box; returns null for empty / junk. */
export function parseNumberAnswer(raw: string): number | null {
  const s = raw.trim().replace(/\s+/g, '');
  if (!/^-?\d+$/.test(s)) return null;
  return Number(s);
}

// ------------------------------------------------------------- memory addition

export const MEMORY_ROUNDS = 5;

export interface MemoryProblem {
  numbers: number[];
  answer: number;
  /** How long each number is shown. Shrinks as rounds progress. */
  showMs: number;
}

/** Round 0 shows three small numbers; later rounds show more, larger, faster ones. */
export function makeMemoryAddition(round: number, rng: Rng): MemoryProblem {
  const count = Math.min(3 + Math.floor(round / 2), 6);
  const max = round < 2 ? 9 : round < 4 ? 15 : 20;
  const numbers = Array.from({ length: count }, () => randInt(rng, 1, max));
  return { numbers, answer: numbers.reduce((s, n) => s + n, 0), showMs: Math.max(600, 1000 - round * 80) };
}

export function generateMemorySet(rng: Rng, rounds = MEMORY_ROUNDS): MemoryProblem[] {
  return Array.from({ length: rounds }, (_, i) => makeMemoryAddition(i, rng));
}

// ---------------------------------------------------------------- word jumble

export interface JumbleEntry {
  word: string;
  hint: string;
}

export const JUMBLE_WORDS: readonly JumbleEntry[] = [
  { word: 'FOCUS', hint: 'What this warm-up is training' },
  { word: 'MEMORY', hint: 'Spaced repetition strengthens it' },
  { word: 'SCHEDULE', hint: 'A plan of when to study' },
  { word: 'REVISION', hint: 'Going over material again' },
  { word: 'FLASHCARD', hint: 'Front: question. Back: answer' },
  { word: 'ESSAY', hint: 'Structured piece of writing' },
  { word: 'GRAMMAR', hint: 'Rules of a language' },
  { word: 'VOCABULARY', hint: 'Words you know' },
  { word: 'BIOLOGY', hint: 'Science of living things' },
  { word: 'ALGEBRA', hint: 'Maths with letters for numbers' },
  { word: 'HISTORY', hint: 'Study of the past' },
  { word: 'GEOMETRY', hint: 'Shapes, angles and proofs' },
  { word: 'CHEMISTRY', hint: 'Atoms, bonds and reactions' },
  { word: 'LIBRARY', hint: 'Quiet place full of books' },
  { word: 'EXAMPLE', hint: 'Worked solution you learn from' },
  { word: 'SUMMARY', hint: 'A short version of the long one' },
  { word: 'CONCEPT', hint: 'An idea to understand, not memorise' },
  { word: 'PRACTICE', hint: 'Repeat it to get better' },
  { word: 'NOTEBOOK', hint: 'Where your notes live' },
  { word: 'QUESTION', hint: 'Ask it before the test does' },
  { word: 'PHYSICS', hint: 'Forces, energy and motion' },
  { word: 'LITERATURE', hint: 'Novels, poems and plays' },
  { word: 'DEADLINE', hint: 'The date it is due' },
  { word: 'SCIENCE', hint: 'Test ideas with experiments' },
];

/**
 * Shuffle the letters of a word. Never returns the original when that is
 * avoidable (i.e. the word has at least two different letters).
 */
export function jumbleWord(word: string, rng: Rng): string {
  const letters = [...word];
  if (new Set(letters).size < 2) return word;
  for (let i = 0; i < 12; i++) {
    const out = shuffleWith(letters, rng).join('');
    if (out !== word) return out;
  }
  // Astronomically unlikely with a sane RNG, but a stuck RNG must not hand back the answer.
  for (let shift = 1; shift < letters.length; shift++) {
    const out = letters.slice(shift).concat(letters.slice(0, shift)).join('');
    if (out !== word) return out;
  }
  return [...letters].reverse().join('');
}

export interface JumbleRound extends JumbleEntry {
  scrambled: string;
}

/** Distinct words for one session, each with its scrambled form. */
export function generateJumbleSet(rng: Rng, count = 8, bank: readonly JumbleEntry[] = JUMBLE_WORDS): JumbleRound[] {
  return shuffleWith(bank, rng)
    .slice(0, count)
    .map(e => ({ ...e, scrambled: jumbleWord(e.word, rng) }));
}

export function checkJumble(word: string, guess: string): boolean {
  const g = normalizeAnswer(guess);
  return g !== '' && g === normalizeAnswer(word);
}

// -------------------------------------------------------------- voice reading

export interface ReadingPassage {
  title: string;
  text: string;
}

/** Short public-domain openings: one recognition result must be able to cover the whole passage. */
export const READING_PASSAGES: readonly ReadingPassage[] = [
  { title: 'Moby-Dick', text: 'Call me Ishmael. Some years ago, never mind how long precisely, I thought I would sail about a little and see the watery part of the world.' },
  { title: 'Pride and Prejudice', text: 'It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.' },
  { title: 'A Tale of Two Cities', text: 'It was the best of times, it was the worst of times, it was the age of wisdom, it was the age of foolishness.' },
  { title: 'The Gettysburg Address', text: 'Four score and seven years ago our fathers brought forth on this continent, a new nation, conceived in liberty.' },
  { title: 'Alice in Wonderland', text: 'Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do.' },
  { title: 'The Raven', text: 'Once upon a midnight dreary, while I pondered, weak and weary, over many a quaint and curious volume of forgotten lore.' },
];

export function pickPassage(rng: Rng, exclude?: string): ReadingPassage {
  const pool = READING_PASSAGES.filter(p => p.title !== exclude);
  return pool[Math.floor(rng() * pool.length)];
}

export function countWords(text: string): number {
  return normalizeAnswer(text).split(/\s+/).filter(Boolean).length;
}

/** Words per minute for a timed read; 0 when the duration is unusable. */
export function wordsPerMinute(text: string, durationMs: number): number {
  if (durationMs < 500) return 0;
  return Math.round(countWords(text) / (durationMs / 60_000));
}

export function paceLabel(wpm: number): string {
  if (wpm <= 0) return 'n/a';
  if (wpm < 100) return 'Slow and careful';
  if (wpm <= 180) return 'Natural pace';
  return 'Very fast';
}

// ----------------------------------------------------------------- focus check

export interface FocusTrial {
  isTarget: boolean;
  symbol: string;
  /** Blank pause before the symbol appears */
  gapMs: number;
}

export interface FocusTrialResult {
  isTarget: boolean;
  responded: boolean;
  /** Reaction time for hits, otherwise null */
  rtMs: number | null;
}

export const FOCUS_TARGET = '★';
export const FOCUS_DISTRACTORS = ['●', '▲', '■', '◆'];
export const FOCUS_TRIALS = 16;
/** How long each symbol stays on screen (and can be tapped). */
export const FOCUS_SHOW_MS = 900;

/** About 38% of trials are targets, in random order, with jittered gaps so the rhythm cannot be guessed. */
export function generateFocusTrials(rng: Rng, n = FOCUS_TRIALS): FocusTrial[] {
  const targets = Math.max(1, Math.round(n * 0.38));
  const flags = shuffleWith(Array.from({ length: n }, (_, i) => i < targets), rng);
  return flags.map(isTarget => ({
    isTarget,
    symbol: isTarget ? FOCUS_TARGET : FOCUS_DISTRACTORS[Math.floor(rng() * FOCUS_DISTRACTORS.length)],
    gapMs: randInt(rng, 500, 1400),
  }));
}

export interface FocusScore {
  score: number;
  hits: number;
  targets: number;
  falseAlarms: number;
  avgMs: number;
}

/** Hit rate, minus 10 points per false alarm (taps on distractors or in the blank gaps). */
export function scoreFocus(trials: readonly FocusTrialResult[], earlyTaps = 0): FocusScore {
  const targets = trials.filter(t => t.isTarget).length;
  const hitList = trials.filter(t => t.isTarget && t.responded);
  const falseAlarms = trials.filter(t => !t.isTarget && t.responded).length + Math.max(0, earlyTaps);
  const rts = hitList.map(t => t.rtMs ?? 0);
  const avgMs = rts.length ? Math.round(rts.reduce((s, n) => s + n, 0) / rts.length) : 0;
  const hitRate = targets > 0 ? hitList.length / targets : 0;
  return {
    score: clamp(Math.round(hitRate * 100 - falseAlarms * 10), 0, 100),
    hits: hitList.length,
    targets,
    falseAlarms,
    avgMs,
  };
}

export function focusVerdict(score: number): string {
  if (score >= 85) return 'Sharp — you are ready to study.';
  if (score >= 60) return 'Decent focus. A short break or some water would not hurt.';
  return 'Scattered right now. Try a breather, then check again.';
}

// ------------------------------------------------------------- persisted model

export type GameId = 'arithmetic' | 'memory' | 'jumble' | 'reading';

export interface BestScore extends GameSummary {
  at: number;
}

export interface FocusResult extends FocusScore {
  at: number;
  /** 1-5 self rating, null when skipped */
  selfRating: number | null;
}

export interface WarmupData {
  best: Partial<Record<GameId, BestScore>>;
  focus: FocusResult[];
  plays: number;
}

export const WARMUP_DOC_ID = 'warmup-v1';
const GAME_IDS: GameId[] = ['arithmetic', 'memory', 'jumble', 'reading'];
const MAX_FOCUS_HISTORY = 30;

function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

export function emptyWarmupData(): WarmupData {
  return { best: {}, focus: [], plays: 0 };
}

/** Coerce whatever was stored (missing, old, hand-edited, corrupt) into a valid WarmupData. */
export function normalizeWarmupData(raw: unknown): WarmupData {
  const out = emptyWarmupData();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>;
  out.plays = Math.max(0, Math.floor(num(r.plays)));
  if (r.best && typeof r.best === 'object') {
    for (const id of GAME_IDS) {
      const b = (r.best as Record<string, unknown>)[id];
      if (!b || typeof b !== 'object') continue;
      const o = b as Record<string, unknown>;
      out.best[id] = {
        score: num(o.score),
        accuracy: clamp(num(o.accuracy), 0, 100),
        avgMs: Math.max(0, num(o.avgMs)),
        correct: Math.max(0, num(o.correct)),
        total: Math.max(0, num(o.total)),
        at: num(o.at),
      };
    }
  }
  if (Array.isArray(r.focus)) {
    out.focus = r.focus
      .filter((f): f is Record<string, unknown> => !!f && typeof f === 'object')
      .map(f => ({
        at: num(f.at),
        score: clamp(num(f.score), 0, 100),
        hits: Math.max(0, num(f.hits)),
        targets: Math.max(0, num(f.targets)),
        falseAlarms: Math.max(0, num(f.falseAlarms)),
        avgMs: Math.max(0, num(f.avgMs)),
        selfRating: typeof f.selfRating === 'number' && f.selfRating >= 1 && f.selfRating <= 5 ? Math.round(f.selfRating) : null,
      }))
      .slice(-MAX_FOCUS_HISTORY);
  }
  return out;
}

/** Counts a play and keeps the best score. `isBest` is true for a first play or a strictly higher score. */
export function recordGame(data: WarmupData, id: GameId, summary: GameSummary, at = Date.now()): { data: WarmupData; isBest: boolean } {
  const prev = data.best[id];
  const isBest = !prev || summary.score > prev.score;
  return {
    isBest,
    data: {
      ...data,
      plays: data.plays + 1,
      best: isBest ? { ...data.best, [id]: { ...summary, at } } : data.best,
    },
  };
}

export function recordFocus(data: WarmupData, result: FocusResult): WarmupData {
  return { ...data, plays: data.plays + 1, focus: [...data.focus, result].slice(-MAX_FOCUS_HISTORY) };
}
