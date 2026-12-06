/**
 * Pure pronunciation scoring logic for the Speak module.
 * No DOM dependencies — fully testable.
 */
import { normalizeAnswer, levenshtein } from '../../core/util.js';

export interface WordAlignment {
  /** Index in expected words */
  expectedIndex: number;
  /** Index in transcript words */
  transcriptIndex: number;
  /** 'ok' | 'near' | 'missed' | 'extra' */
  status: 'ok' | 'near' | 'missed' | 'extra';
  /** The expected word */
  expected: string;
  /** The recognized word (empty for missed) */
  transcript: string;
  /** 0-1 confidence from recognizer for this word (approximated) */
  confidence: number;
}

/** Result of aligning transcript to expected text */
export interface AlignmentResult {
  alignments: WordAlignment[];
  /** Overall score 0-100 */
  score: number;
  /** Number of correctly recognized words */
  correct: number;
  /** Number of near-miss words (small edit distance) */
  near: number;
  /** Number of missed expected words */
  missed: number;
  /** Number of extra words in transcript not in expected */
  extra: number;
}

/**
 * Align recognized transcript words to expected words using a simple
 * dynamic programming approach (Levenshtein on word level with backtrace).
 * This gives per-word ok/near/missed/extra classification.
 */
export function alignWords(
  expectedWords: string[],
  transcriptWords: string[],
  confidence: number = 0.8,
): AlignmentResult {
  const m = expectedWords.length;
  const n = transcriptWords.length;

  // DP table for edit distance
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
      const expectedNorm = normalizeAnswer(expectedWords[i - 1]);
      const transcriptNorm = normalizeAnswer(transcriptWords[j - 1]);
      const cost = expectedNorm === transcriptNorm ? 0 : 1;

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

  // Backtrace to build alignments
  const alignments: WordAlignment[] = [];
  let i = m, j = n;
  while (i > 0 || j > 0) {
    const d = dir[i][j];
    if (d === 'match') {
      alignments.push({
        expectedIndex: i - 1,
        transcriptIndex: j - 1,
        status: 'ok',
        expected: expectedWords[i - 1],
        transcript: transcriptWords[j - 1],
        confidence,
      });
      i--; j--;
    } else if (d === 'sub') {
      // Check if it's a near miss (small edit distance)
      const expectedNorm = normalizeAnswer(expectedWords[i - 1]);
      const transcriptNorm = normalizeAnswer(transcriptWords[j - 1]);
      const dist = levenshtein(expectedNorm, transcriptNorm);
      // dist <= 2: near miss, dist > 2: wrong substitution (count as near for scoring but marked differently)
      const status = dist <= 2 ? 'near' : 'near'; // treat all substitutions as near for alignment purposes
      alignments.push({
        expectedIndex: i - 1,
        transcriptIndex: j - 1,
        status,
        expected: expectedWords[i - 1],
        transcript: transcriptWords[j - 1],
        confidence: confidence * (dist <= 2 ? 0.7 : 0.3),
      });
      i--; j--;
    } else if (d === 'del') {
      alignments.push({
        expectedIndex: i - 1,
        transcriptIndex: -1,
        status: 'missed',
        expected: expectedWords[i - 1],
        transcript: '',
        confidence: 0,
      });
      i--;
    } else if (d === 'ins') {
      alignments.push({
        expectedIndex: -1,
        transcriptIndex: j - 1,
        status: 'extra',
        expected: '',
        transcript: transcriptWords[j - 1],
        confidence: confidence * 0.5,
      });
      j--;
    }
  }
  alignments.reverse();

  // Calculate score
  const correct = alignments.filter(a => a.status === 'ok').length;
  const near = alignments.filter(a => a.status === 'near').length;
  const missed = alignments.filter(a => a.status === 'missed').length;
  const extra = alignments.filter(a => a.status === 'extra').length;
  const totalExpected = expectedWords.length;

  // Weight: ok=1.0, near=0.6, missed=0, extra=-0.2 (penalty)
  const weighted = correct + near * 0.6 - extra * 0.2;
  const score = totalExpected > 0 ? Math.round(Math.max(0, Math.min(100, (weighted / totalExpected) * 100))) : 0;

  return { alignments, score, correct, near, missed, extra };
}

/**
 * High-level pronunciation scoring entry point.
 * Takes expected text and recognized transcript (with alternatives),
 * returns alignment and score.
 */
export interface PronunciationScoreOptions {
  /** Expected phrase (the target) */
  expected: string;
  /** Primary recognized transcript */
  transcript: string;
  /** Alternative transcripts from recognizer */
  alternatives?: string[];
  /** Overall recognizer confidence 0-1 */
  confidence?: number;
  /** Language for normalization (affects accent handling) */
  lang?: string;
}

/** Score pronunciation with alternatives support */
export function scorePronunciation(opts: PronunciationScoreOptions): AlignmentResult {
  const { expected, transcript, alternatives = [], confidence = 0.8 } = opts;

  // Normalize both sides (accent-insensitive)
  const expectedWords = normalizeAnswer(expected).split(/\s+/).filter(Boolean);
  let bestResult: AlignmentResult | null = null;
  let bestScore = -1;

  // Try primary transcript
  const transcriptWords = normalizeAnswer(transcript).split(/\s+/).filter(Boolean);
  const primaryResult = alignWords(expectedWords, transcriptWords, confidence);
  bestResult = primaryResult;
  bestScore = primaryResult.score;

  // Try alternatives — pick the best alignment
  for (const alt of alternatives) {
    const altWords = normalizeAnswer(alt).split(/\s+/).filter(Boolean);
    const altResult = alignWords(expectedWords, altWords, confidence * 0.9);
    if (altResult.score > bestScore) {
      bestScore = altResult.score;
      bestResult = altResult;
    }
  }

  return bestResult!;
}

/** Get a human-readable feedback message for a score */
export function getScoreFeedback(score: number): string {
  if (score >= 95) return 'Excellent! Native-like pronunciation.';
  if (score >= 85) return 'Great job! Very clear pronunciation.';
  if (score >= 70) return 'Good! A few words could be clearer.';
  if (score >= 50) return 'Okay, but several words need practice.';
  if (score >= 30) return 'Needs work. Focus on the highlighted words.';
  return 'Keep practicing! Try speaking more slowly and clearly.';
}

/** Generate a simple diff display string for debugging */
export function formatAlignment(result: AlignmentResult): string {
  return result.alignments.map(a => {
    const mark = a.status === 'ok' ? '✓' : a.status === 'near' ? '~' : a.status === 'missed' ? '✗' : '+';
    return `${mark} "${a.expected || a.transcript}"`;
  }).join(' | ');
}