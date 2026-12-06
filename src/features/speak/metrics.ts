/**
 * Free-speaking metrics: WPM, filler words, unique word ratio, etc.
 * Pure logic, no DOM dependencies.
 */
import { normalizeAnswer } from '../../core/util.js';

/** Common filler words by language (lowercase, normalized) */
export const FILLER_WORDS: Record<string, string[]> = {
  'en-US': ['um', 'uh', 'er', 'ah', 'like', 'you know', 'i mean', 'so', 'actually', 'basically', 'literally', 'right', 'okay', 'well', 'hmm'],
  'en-GB': ['um', 'uh', 'er', 'ah', 'like', 'you know', 'i mean', 'so', 'actually', 'basically', 'literally', 'right', 'okay', 'well', 'hmm'],
  'es-ES': ['eh', 'este', 'pues', 'bueno', 'o sea', 'es que', 'digamos', 'tipo', 'vale', 'ehhh'],
  'es-MX': ['eh', 'este', 'pues', 'bueno', 'o sea', 'es que', 'digamos', 'tipo', 'vale', 'ehhh'],
  'fr-FR': ['euh', 'ben', 'bah', 'quoi', 'tu vois', 'en fait', 'du coup', 'genre', 'voilà', 'hein'],
  'de-DE': ['äh', 'ähm', 'also', 'halt', 'quasi', 'sozusagen', 'eigentlich', 'ja', 'ne', 'genau'],
  'it-IT': ['ehm', 'allora', 'cioè', 'tipo', 'insomma', 'beh', 'vabbè', 'eh', 'guarda'],
  'pt-BR': ['é', 'éé', 'hum', 'então', 'tipo', 'né', 'sabe', 'basicamente', 'na verdade', 'aí'],
  'ja-JP': ['あの', 'ええと', 'まぁ', 'その', 'なんか', 'てゆうか', 'わけ', 'なるほど'],
  'ko-KR': ['음', '어', '그', '저기', '뭐랄까', '그러니까', '아', '맞다'],
  'zh-CN': ['那个', '这个', '呃', '啊', '嗯', '就是', '然后', '所以'],
};

/** Get filler words for a language (falls back to English) */
export function getFillerWords(lang: string): string[] {
  const baseLang = lang.split('-')[0];
  return FILLER_WORDS[lang] ?? FILLER_WORDS[baseLang as keyof typeof FILLER_WORDS] ?? FILLER_WORDS['en-US'];
}

export interface SpeakingMetrics {
  /** Words per minute */
  wpm: number;
  /** Total words spoken */
  totalWords: number;
  /** Duration in seconds */
  durationSec: number;
  /** Filler word count */
  fillerCount: number;
  /** Filler words found */
  fillersFound: string[];
  /** Unique word ratio (0-1) */
  uniqueWordRatio: number;
  /** Total unique words */
  uniqueWords: number;
  /** Average word length */
  avgWordLength: number;
  /** Longest word */
  longestWord: string;
}

/**
 * Compute speaking metrics from a transcript and duration.
 */
export function computeMetrics(
  transcript: string,
  durationMs: number,
  lang: string = 'en-US',
): SpeakingMetrics {
  const durationSec = Math.max(1, durationMs / 1000);
  const words = normalizeAnswer(transcript).split(/\s+/).filter(w => w.length > 0);
  const totalWords = words.length;
  const wpm = Math.round((totalWords / durationSec) * 60);

  // Filler detection
  const fillerSet = new Set(getFillerWords(lang));
  const fillersFound: string[] = [];
  let fillerCount = 0;

  // Check for multi-word fillers first (like "you know", "i mean")
  const multiWordFillers = Array.from(fillerSet).filter(f => f.includes(' ')).sort((a, b) => b.length - a.length);
  const singleWordFillers = Array.from(fillerSet).filter(f => !f.includes(' '));

  let remainingText = ' ' + transcript.toLowerCase() + ' ';
  for (const fw of multiWordFillers) {
    const regex = new RegExp(`\\b${fw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
    const matches = remainingText.match(regex);
    if (matches) {
      fillerCount += matches.length;
      fillersFound.push(...matches.map(m => m.trim()));
      remainingText = remainingText.replace(regex, ' ');
    }
  }

  // Then single-word fillers
  const singleWords = normalizeAnswer(transcript).split(/\s+/).filter(w => w.length > 0);
  for (const w of singleWords) {
    if (singleWordFillers.includes(w)) {
      fillerCount++;
      fillersFound.push(w);
    }
  }

  // Unique word ratio
  const uniqueSet = new Set(words.map(w => normalizeAnswer(w)));
  const uniqueWords = uniqueSet.size;
  const uniqueWordRatio = totalWords > 0 ? uniqueWords / totalWords : 0;

  // Average word length
  const avgWordLength = totalWords > 0
    ? words.reduce((sum, w) => sum + w.length, 0) / totalWords
    : 0;

  // Longest word
  const longestWord = words.reduce((a, b) => a.length >= b.length ? a : b, '');

  return {
    wpm,
    totalWords,
    durationSec: Math.round(durationSec),
    fillerCount,
    fillersFound: [...new Set(fillersFound)], // deduplicate for display
    uniqueWordRatio: Math.round(uniqueWordRatio * 100) / 100,
    uniqueWords,
    avgWordLength: Math.round(avgWordLength * 10) / 10,
    longestWord,
  };
}

/** Generate a short text summary of the speaking session */
export function generateSummary(metrics: SpeakingMetrics): string {
  const parts: string[] = [];

  // WPM assessment
  if (metrics.wpm >= 150) parts.push('Fast pace');
  else if (metrics.wpm >= 120) parts.push('Natural conversational pace');
  else if (metrics.wpm >= 90) parts.push('Moderate pace');
  else parts.push('Slow pace');

  // Filler assessment
  const fillerRate = metrics.totalWords > 0 ? metrics.fillerCount / metrics.totalWords : 0;
  if (fillerRate <= 0.02) parts.push('very few fillers');
  else if (fillerRate <= 0.05) parts.push('occasional fillers');
  else if (fillerRate <= 0.1) parts.push('noticeable fillers');
  else parts.push('frequent fillers');

  // Vocabulary diversity
  if (metrics.uniqueWordRatio >= 0.7) parts.push('rich vocabulary');
  else if (metrics.uniqueWordRatio >= 0.5) parts.push('good vocabulary variety');
  else if (metrics.uniqueWordRatio >= 0.3) parts.push('limited vocabulary');
  else parts.push('repetitive vocabulary');

  return `${parts.join(', ')}. ${metrics.totalWords} words in ${metrics.durationSec}s (${metrics.wpm} WPM).`;
}

/** Get a simple "grade" for the speaking session */
export function getSpeakingGrade(metrics: SpeakingMetrics): 'A' | 'B' | 'C' | 'D' | 'F' {
  let score = 100;

  // WPM: ideal range 110-160
  if (metrics.wpm < 60) score -= 30;
  else if (metrics.wpm < 90) score -= 15;
  else if (metrics.wpm > 200) score -= 10;

  // Filler rate
  const fillerRate = metrics.totalWords > 0 ? metrics.fillerCount / metrics.totalWords : 0;
  if (fillerRate > 0.15) score -= 25;
  else if (fillerRate > 0.1) score -= 15;
  else if (fillerRate > 0.05) score -= 5;

  // Vocabulary diversity
  if (metrics.uniqueWordRatio < 0.3) score -= 20;
  else if (metrics.uniqueWordRatio < 0.5) score -= 10;

  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 60) return 'D';
  return 'F';
}