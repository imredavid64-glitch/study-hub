/**
 * Dictation grading — character-level diff with accent-insensitive option.
 * Pure logic, no DOM dependencies.
 */
import { normalizeAnswer } from '../../core/util.js';

export type CharStatus = 'correct' | 'close' | 'wrong' | 'missing' | 'extra';

export interface CharDiff {
  char: string;
  status: CharStatus;
  /** Index in expected string */
  expectedIndex: number;
  /** Index in given string */
  givenIndex: number;
}

export interface DictationResult {
  diffs: CharDiff[];
  /** 0-100 score */
  score: number;
  /** Number of correct characters */
  correct: number;
  /** Number of close (typo) characters */
  close: number;
  /** Number of wrong characters */
  wrong: number;
  /** Number of missing characters */
  missing: number;
  /** Number of extra characters */
  extra: number;
}

/**
 * Character-level diff between expected and given strings.
 * Uses Levenshtein alignment with backtrace for per-character status.
 */
export function diffChars(
  expected: string,
  given: string,
  accentInsensitive: boolean = true,
): DictationResult {
  const exp = accentInsensitive ? normalizeAnswer(expected) : expected.toLowerCase();
  const giv = accentInsensitive ? normalizeAnswer(given) : given.toLowerCase();

  const m = exp.length;
  const n = giv.length;

  // DP table
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  const dir: ('match' | 'sub' | 'ins' | 'del')[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill('match'));

  for (let i = 0; i <= m; i++) {
    dp[i][0] = i;
    dir[i][0] = 'del';
  }
  for (let j = 0; j <= n; j++) {
    dp[0][j] = j;
    dir[0][j] = 'ins';
  }

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = exp[i - 1] === giv[j - 1] ? 0 : 1;

      const del = dp[i - 1][j] + 1;
      const ins = dp[i][j - 1] + 1;
      const sub = dp[i - 1][j - 1] + cost;

      if (sub <= del && sub <= ins) {
        dp[i][j] = sub;
        dir[i][j] = cost === 0 ? 'match' : 'sub';
      } else if (del <= ins) {
        dp[i][j] = del;
        dir[i][j] = 'del';
      } else {
        dp[i][j] = ins;
        dir[i][j] = 'ins';
      }
    }
  }

  // Backtrace
  const diffs: CharDiff[] = [];
  let i = m, j = n;
  while (i > 0 || j > 0) {
    const d = dir[i][j];
    if (d === 'match') {
      diffs.push({ char: exp[i - 1], status: 'correct', expectedIndex: i - 1, givenIndex: j - 1 });
      i--; j--;
    } else if (d === 'sub') {
      diffs.push({ char: exp[i - 1], status: 'close', expectedIndex: i - 1, givenIndex: j - 1 });
      i--; j--;
    } else if (d === 'del') {
      diffs.push({ char: exp[i - 1], status: 'missing', expectedIndex: i - 1, givenIndex: -1 });
      i--;
    } else if (d === 'ins') {
      diffs.push({ char: giv[j - 1], status: 'extra', expectedIndex: -1, givenIndex: j - 1 });
      j--;
    }
  }
  diffs.reverse();

  // Count
  const correct = diffs.filter(d => d.status === 'correct').length;
  const close = diffs.filter(d => d.status === 'close').length;
  const wrong = diffs.filter(d => d.status === 'wrong').length;
  const missing = diffs.filter(d => d.status === 'missing').length;
  const extra = diffs.filter(d => d.status === 'extra').length;

  // Score: correct=1.0, close=0.5, missing=0, extra=-0.1 penalty
  const totalExp = Math.max(1, m);
  const weighted = correct + close * 0.5 - extra * 0.1;
  const score = Math.round(Math.max(0, Math.min(100, (weighted / totalExp) * 100)));

  return { diffs, score, correct, close, wrong, missing, extra };
}

/** Grade a single dictation attempt */
export function gradeDictation(expected: string, given: string, accentInsensitive = true): DictationResult {
  return diffChars(expected, given, accentInsensitive);
}

/** Format diff for display (HTML-safe, with spans) */
export function formatDiffHtml(result: DictationResult): string {
  return result.diffs.map(d => {
    const cls = d.status === 'correct' ? 'text-emerald-600 dark:text-emerald-400'
      : d.status === 'close' ? 'text-amber-600 dark:text-amber-400 underline'
      : d.status === 'missing' ? 'text-rose-600 dark:text-rose-400 line-through'
      : d.status === 'extra' ? 'text-rose-600 dark:text-rose-400 bg-rose-100 dark:bg-rose-900/30'
      : 'text-rose-600 dark:text-rose-400';
    const ch = d.char === ' ' ? '␣' : d.char;
    return `<span class="${cls}">${ch}</span>`;
  }).join('');
}

/** Get feedback text for dictation score */
export function getDictationFeedback(score: number): string {
  if (score >= 95) return 'Perfect!';
  if (score >= 85) return 'Excellent — just a tiny slip.';
  if (score >= 70) return 'Good work, a few errors to review.';
  if (score >= 50) return 'Okay, but several mistakes. Try again.';
  if (score >= 30) return 'Needs practice. Listen carefully and type what you hear.';
  return 'Keep trying! Replay the audio and focus on each word.';
}