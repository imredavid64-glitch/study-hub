/**
 * Listening quiz logic (LanguageNUT-style).
 * Builds multiple-choice questions from a study set: hear phrase -> pick meaning,
 * hear meaning -> pick phrase, and spelling bee mode.
 * Pure logic, no DOM dependencies.
 */
import { buildChoices, type StudySet, type StudyItem } from '../../core/library.js';

export type ListeningMode = 'phrase-to-meaning' | 'meaning-to-phrase' | 'spelling-bee';

export interface ListeningQuestion {
  id: string;
  mode: ListeningMode;
  /** The audio prompt (phrase to play via TTS) */
  audioText: string;
  /** Language for TTS */
  audioLang: string;
  /** The correct answer */
  correctAnswer: string;
  /** For multiple choice modes: the options */
  options?: string[];
  /** For multiple choice: index of correct option */
  correctIndex?: number;
  /** The item this question is based on */
  item: StudyItem;
}

/**
 * Build a listening quiz from a study set.
 * Returns an array of questions in random order.
 */
export function buildListeningQuiz(
  set: StudySet,
  mode: ListeningMode,
  count: number = 10,
): ListeningQuestion[] {
  const items = [...set.items].sort(() => Math.random() - 0.5).slice(0, count);
  const questions: ListeningQuestion[] = [];

  // Determine TTS language: prefer answerLang for phrase-to-meaning (hear target language),
  // promptLang for meaning-to-phrase (hear native language)
  const phraseLang = set.answerLang || 'en-US';
  const meaningLang = set.promptLang || 'en-US';

  for (const item of items) {
    if (mode === 'phrase-to-meaning') {
      // Hear the phrase in target language, pick the meaning
      const choices = buildChoices(set, item, 4);
      questions.push({
        id: `lq_${item.id}_ptm`,
        mode: 'phrase-to-meaning',
        audioText: item.prompt,
        audioLang: phraseLang,
        correctAnswer: item.answer,
        options: choices.options,
        correctIndex: choices.correctIndex,
        item,
      });
    } else if (mode === 'meaning-to-phrase') {
      // Hear the meaning in native language, pick the phrase
      const choices = buildChoices(
        { ...set, items: set.items.map(i => ({ ...i, prompt: i.answer, answer: i.prompt })) },
        { ...item, prompt: item.answer, answer: item.prompt },
        4
      );
      questions.push({
        id: `lq_${item.id}_mtp`,
        mode: 'meaning-to-phrase',
        audioText: item.answer,
        audioLang: meaningLang,
        correctAnswer: item.prompt,
        options: choices.options,
        correctIndex: choices.correctIndex,
        item,
      });
    } else if (mode === 'spelling-bee') {
      // Hear the phrase, type it (no multiple choice)
      // For spelling bee, we use the prompt side (target language phrase)
      questions.push({
        id: `lq_${item.id}_sb`,
        mode: 'spelling-bee',
        audioText: item.prompt,
        audioLang: phraseLang,
        correctAnswer: item.prompt,
        item,
      });
    }
  }

  return questions;
}

/** Grade a listening quiz answer */
export interface ListeningGradeResult {
  correct: boolean;
  score: number; // 0-100
  feedback: string;
}

export function gradeListeningAnswer(
  question: ListeningQuestion,
  userAnswer: string | number, // string for spelling bee, number (index) for MC
): ListeningGradeResult {
  if (question.mode === 'spelling-bee') {
    const given = String(userAnswer).trim();
    const expected = question.correctAnswer.trim();
    // Use exact match for spelling bee (could be made fuzzy)
    const correct = normalizeForComparison(given) === normalizeForComparison(expected);
    return {
      correct,
      score: correct ? 100 : 0,
      feedback: correct ? 'Correct spelling!' : `Expected: "${expected}"`,
    };
  } else {
    // Multiple choice
    const selectedIndex = typeof userAnswer === 'number' ? userAnswer : -1;
    const correct = selectedIndex === question.correctIndex;
    return {
      correct,
      score: correct ? 100 : 0,
      feedback: correct ? 'Correct!' : `The answer was: "${question.correctAnswer}"`,
    };
  }
}

/** Normalize for comparison (case/accent insensitive) */
function normalizeForComparison(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Get available modes for a set (some may not work well with certain content types) */
export function getAvailableListeningModes(set: StudySet): ListeningMode[] {
  const modes: ListeningMode[] = ['phrase-to-meaning', 'meaning-to-phrase'];
  // Spelling bee works best for language/vocab sets
  if (set.type === 'language' || set.type === 'vocab') {
    modes.push('spelling-bee');
  }
  return modes;
}

/** Mode label for UI */
export function getModeLabel(mode: ListeningMode): string {
  switch (mode) {
    case 'phrase-to-meaning': return 'Hear phrase → Pick meaning';
    case 'meaning-to-phrase': return 'Hear meaning → Pick phrase';
    case 'spelling-bee': return 'Hear word → Spell it';
  }
}

/** Mode description for UI */
export function getModeDescription(mode: ListeningMode): string {
  switch (mode) {
    case 'phrase-to-meaning': return 'Listen to a phrase in the target language and choose the correct translation.';
    case 'meaning-to-phrase': return 'Listen to the meaning in your language and choose the correct phrase.';
    case 'spelling-bee': return 'Listen to a word or phrase and type it out correctly.';
  }
}