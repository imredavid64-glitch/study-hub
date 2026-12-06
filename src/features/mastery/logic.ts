/**
 * Pure logic for Mastery feature — testable, no DOM dependencies.
 * Question-type selection by stage/content type, session queue/requeue,
 * leech detection, 7-day forecast bucketing, blank-the-word generation.
 */
import type { StudySet, StudyItem, ContentType } from '../../core/library.js';
import type { MasteryRecord } from '../../core/mastery.js';
import { gradeTyped, normalizeAnswer } from '../../core/util.js';

/** Question types the session can present. */
export type QuestionType =
  | 'intro'
  | 'multipleChoice'
  | 'reverse'
  | 'typedRecall'
  | 'fillBlank'
  | 'imageIdentify'
  | 'trueFalse'
  | 'codeOutput';

/** Result of grading a typed answer. */
export interface TypedGradeResult {
  grade: 'correct' | 'close' | 'wrong';
  expected: string;
  normalizedExpected: string;
  normalizedGiven: string;
}

/** A single question in a session. */
export interface SessionQuestion {
  itemId: string;
  type: QuestionType;
  /** The prompt shown to the learner. */
  prompt: string;
  /** The correct answer (or options for MC). */
  answer: string | string[] | boolean;
  /** Index of correct option for multiple choice. */
  correctIndex?: number;
  /** Optional image ID to show. */
  imageId?: string;
  /** Optional hint. */
  hint?: string;
  /** Optional explanation shown after answering. */
  explanation?: string;
  /** For fill-blank: the full sentence with blank marker. */
  blankSentence?: string;
  /** For codeOutput: expected output. */
  expectedOutput?: string;
  /** Set's prompt/answer language for TTS. */
  promptLang?: string;
  answerLang?: string;
  /** Content type of the set. */
  contentType: ContentType;
}

/** Answer submitted by learner. */
export interface SubmittedAnswer {
  itemId: string;
  type: QuestionType;
  /** Selected option index for MC, typed text for others, boolean for true/false. */
  response: number | string | boolean;
  /** Response time in ms. */
  ms: number;
  /** Optional confidence self-rating (1-5) if prompted. */
  confidence?: number;
}

/** Result of grading a submitted answer. */
export interface GradeResult {
  correct: boolean;
  easy: boolean;
  /** For typed/close: show the exact expected spelling. */
  showExact?: string;
  /** Explanation to display. */
  explanation?: string;
  /** The correct answer for display. */
  correctAnswer: string;
  /** Whether this was a "close" typed answer. */
  wasClose?: boolean;
  /** For multiple choice: the option index the learner picked. */
  selectedIndex?: number;
}

/** Leech (tricky item) info. */
export interface LeechItem {
  itemId: string;
  lapses: number;
  accuracy: number;
  stage: 'new' | 'learning' | 'reviewing' | 'mastered';
}

/** 7-day forecast bucket. */
export interface ForecastBucket {
  date: string; // YYYY-MM-DD
  count: number;
}

/** Session configuration. */
export interface SessionConfig {
  size: number;
  maxNew: number;
  reviewOnly: boolean;
  trickyOnly: boolean;
}

/** Requeue position offset when wrong. */
const REQUEUE_OFFSET = 3;

/**
 * Determine if an item supports multiple choice.
 * Needs at least 3 distinct answers in the set.
 */
export function canMultipleChoice(set: StudySet): boolean {
  const distinct = new Set(set.items.map(i => normalizeAnswer(i.answer)).filter(Boolean));
  return distinct.size >= 3;
}

/**
 * Select the question type for an item based on its mastery stage and content type.
 * Rotation logic: vary types so the learner doesn't get the same format every time.
 */
export function selectQuestionType(
  rec: MasteryRecord | undefined,
  set: StudySet,
  canMC: boolean,
  rng: () => number = Math.random,
): QuestionType {
  const stage = masteryStage(rec);

  // New items always get introduction first
  if (stage === 'new') return 'intro';

  const type = set.type;

  // Content-type specific question types
  if (type === 'images') {
    // Image sets: identify, true/false, typed recall
    const types: QuestionType[] = ['imageIdentify', 'trueFalse', 'typedRecall'];
    return types[Math.floor(rng() * types.length)];
  }

  if (type === 'code') {
    // Code sets: predict output, multiple choice, typed recall
    const types: QuestionType[] = canMC ? ['codeOutput', 'multipleChoice', 'typedRecall'] : ['codeOutput', 'typedRecall'];
    return types[Math.floor(rng() * types.length)];
  }

  if (type === 'math') {
    // Math: typed recall (formula), multiple choice, fill blank
    const types: QuestionType[] = canMC ? ['typedRecall', 'multipleChoice', 'fillBlank'] : ['typedRecall', 'fillBlank'];
    return types[Math.floor(rng() * types.length)];
  }

  // Language: reverse (translation back), typed recall, multiple choice, fill blank
  if (type === 'language') {
    const types: QuestionType[] = canMC ? ['reverse', 'typedRecall', 'multipleChoice', 'fillBlank'] : ['reverse', 'typedRecall', 'fillBlank'];
    return types[Math.floor(rng() * types.length)];
  }

  // Vocab, facts, science, history, custom: rotate through available types
  // Later stages get harder question types
  if (stage === 'learning') {
    const types: QuestionType[] = canMC ? ['multipleChoice', 'typedRecall', 'reverse'] : ['typedRecall', 'reverse'];
    return types[Math.floor(rng() * types.length)];
  }

  if (stage === 'reviewing') {
    const types: QuestionType[] = canMC ? ['typedRecall', 'multipleChoice', 'reverse', 'fillBlank'] : ['typedRecall', 'reverse', 'fillBlank'];
    return types[Math.floor(rng() * types.length)];
  }

  // Mastered: hardest types
  const masteredTypes: QuestionType[] = canMC ? ['typedRecall', 'reverse', 'fillBlank', 'multipleChoice'] : ['typedRecall', 'reverse', 'fillBlank'];
  return masteredTypes[Math.floor(rng() * masteredTypes.length)];
}

/**
 * Get mastery stage from record.
 */
export function masteryStage(rec: MasteryRecord | undefined): 'new' | 'learning' | 'reviewing' | 'mastered' {
  if (!rec || rec.seen === 0) return 'new';
  if (rec.box >= 5) return 'mastered';
  if (rec.box >= 2) return 'reviewing';
  return 'learning';
}

/**
 * Build a session question for an item.
 */
export function buildQuestion(
  item: StudyItem,
  type: QuestionType,
  set: StudySet,
  rec: MasteryRecord | undefined,
  canMC: boolean,
  rng: () => number = Math.random,
): SessionQuestion {
  const promptLang = set.promptLang;
  const answerLang = set.answerLang;

  switch (type) {
    case 'intro': {
      return {
        itemId: item.id,
        type: 'intro',
        prompt: item.prompt || '',
        answer: item.answer,
        imageId: item.imageId,
        hint: item.hint,
        explanation: item.explanation,
        promptLang,
        answerLang,
        contentType: set.type,
      };
    }

    case 'multipleChoice': {
      const choices = buildChoicesForItem(set, item, 4);
      return {
        itemId: item.id,
        type: 'multipleChoice',
        prompt: item.prompt || '',
        answer: choices.options,
        correctIndex: choices.correctIndex,
        imageId: item.imageId,
        hint: item.hint,
        explanation: item.explanation,
        promptLang,
        answerLang,
        contentType: set.type,
      };
    }

    case 'reverse': {
      return {
        itemId: item.id,
        type: 'reverse',
        prompt: item.answer,
        answer: item.prompt,
        imageId: item.imageId,
        hint: item.hint,
        explanation: item.explanation,
        promptLang: answerLang,
        answerLang: promptLang,
        contentType: set.type,
      };
    }

    case 'typedRecall': {
      return {
        itemId: item.id,
        type: 'typedRecall',
        prompt: item.prompt || '',
        answer: item.answer,
        imageId: item.imageId,
        hint: item.hint,
        explanation: item.explanation,
        promptLang,
        answerLang,
        contentType: set.type,
      };
    }

    case 'fillBlank': {
      const blanked = blankTheWord(item.example || '', item.answer);
      return {
        itemId: item.id,
        type: 'fillBlank',
        prompt: blanked.sentence,
        answer: blanked.answers,
        blankSentence: blanked.sentence,
        imageId: item.imageId,
        hint: item.hint,
        explanation: item.explanation,
        promptLang,
        answerLang,
        contentType: set.type,
      };
    }

    case 'imageIdentify': {
      // Show image, ask for label
      return {
        itemId: item.id,
        type: 'imageIdentify',
        prompt: 'What is this?',
        answer: item.answer,
        imageId: item.imageId,
        hint: item.hint,
        explanation: item.explanation,
        promptLang,
        answerLang,
        contentType: set.type,
      };
    }

    case 'trueFalse': {
      // 50/50 chance of showing correct or incorrect answer
      const showCorrect = rng() < 0.5;
      return {
        itemId: item.id,
        type: 'trueFalse',
        prompt: showCorrect ? item.answer : pickWrongAnswer(set, item),
        answer: showCorrect,
        imageId: item.imageId,
        hint: item.hint,
        explanation: item.explanation,
        promptLang,
        answerLang,
        contentType: set.type,
      };
    }

    case 'codeOutput': {
      return {
        itemId: item.id,
        type: 'codeOutput',
        prompt: item.prompt,
        answer: item.answer,
        expectedOutput: item.answer,
        imageId: item.imageId,
        hint: item.hint,
        explanation: item.explanation,
        promptLang,
        answerLang,
        contentType: set.type,
      };
    }

    default:
      return buildQuestion(item, 'typedRecall', set, rec, canMC, rng);
  }
}

/**
 * Build multiple choice options for an item.
 * Uses authored distractors first, then borrows from other items.
 */
export function buildChoicesForItem(
  set: StudySet,
  item: StudyItem,
  n = 4,
): { options: string[]; correctIndex: number } {
  const correct = item.answer.trim();
  const authoredDistractors: string[] = [];

  // Authored distractors (preserve order, dedupe)
  for (const d of item.distractors ?? []) {
    const t = d.trim();
    if (t && t !== correct && !authoredDistractors.includes(t)) {
      authoredDistractors.push(t);
    }
  }

  // Borrow from other items
  const borrowedDistractors: string[] = [];
  const otherItems = [...set.items].sort(() => Math.random() - 0.5);
  for (const other of otherItems) {
    if (borrowedDistractors.length >= n * 2) break;
    const a = other.answer.trim();
    if (other.id !== item.id && a && a !== correct && !authoredDistractors.includes(a) && !borrowedDistractors.includes(a)) {
      borrowedDistractors.push(a);
    }
  }

  // Use authored distractors first, then fill with borrowed
  const allWrong = [...authoredDistractors, ...borrowedDistractors];
  const wrong = allWrong.slice(0, n - 1);
  const options = [...wrong, correct].sort(() => Math.random() - 0.5);
  return { options, correctIndex: options.indexOf(correct) };
}

/**
 * Pick a wrong answer from another item for true/false questions.
 */
function pickWrongAnswer(set: StudySet, item: StudyItem): string {
  const others = set.items.filter(i => i.id !== item.id && i.answer.trim());
  if (!others.length) return item.answer;
  return others[Math.floor(Math.random() * others.length)].answer;
}

/**
 * Blank the target word/phrase in an example sentence.
 * Returns the sentence with blanks and the list of acceptable answers.
 */
export function blankTheWord(sentence: string, target: string): { sentence: string; answers: string[] } {
  if (!sentence.trim() || !target.trim()) {
    return { sentence: sentence || '_____', answers: [target] };
  }

  const normalizedTarget = normalizeAnswer(target);
  const words = sentence.split(/(\s+)/); // Keep whitespace

  // Try to find the target as a whole word (case-insensitive)
  let found = false;
  for (let i = 0; i < words.length; i++) {
    if (normalizeAnswer(words[i]) === normalizedTarget) {
      words[i] = '_____';
      found = true;
      break;
    }
  }

  // If not found as whole word, try substring match
  if (!found) {
    const lowerSentence = sentence.toLowerCase();
    const lowerTarget = target.toLowerCase();
    const idx = lowerSentence.indexOf(lowerTarget);
    if (idx >= 0) {
      const before = sentence.slice(0, idx);
      const after = sentence.slice(idx + target.length);
      return { sentence: before + '_____' + after, answers: [target] };
    }
  }

  // Fallback: just append blank
  if (!found) {
    return { sentence: sentence + ' _____', answers: [target] };
  }

  return { sentence: words.join(''), answers: [target] };
}

/**
 * Grade a submitted answer.
 */
export function gradeAnswer(
  question: SessionQuestion,
  response: SubmittedAnswer['response'],
): GradeResult {
  switch (question.type) {
    case 'intro':
      // Intro is self-rated, not graded here
      return { correct: true, easy: false, correctAnswer: question.answer as string };

    case 'multipleChoice': {
      const correctIdx = question.correctIndex ?? 0;
      const selected = typeof response === 'number' ? response : -1;
      const correct = selected === correctIdx;
      return {
        correct,
        easy: false,
        correctAnswer: (question.answer as string[])[correctIdx],
        explanation: question.explanation,
        selectedIndex: selected,
      };
    }

    case 'reverse':
    case 'typedRecall':
    case 'fillBlank':
    case 'codeOutput': {
      const answer = question.answer as string | string[];
      const expected = Array.isArray(answer) ? answer[0] : answer;
      const given = typeof response === 'string' ? response : '';
      const result = gradeTyped(expected, given);
      const correct = result === 'correct' || result === 'close';
      return {
        correct,
        easy: result === 'correct',
        showExact: result === 'close' ? expected : undefined,
        wasClose: result === 'close',
        correctAnswer: expected,
        explanation: question.explanation,
      };
    }

    case 'imageIdentify': {
      const expected = question.answer as string;
      const given = typeof response === 'string' ? response : '';
      const result = gradeTyped(expected, given);
      const correct = result === 'correct' || result === 'close';
      return {
        correct,
        easy: result === 'correct',
        showExact: result === 'close' ? expected : undefined,
        wasClose: result === 'close',
        correctAnswer: expected,
        explanation: question.explanation,
      };
    }

    case 'trueFalse': {
      const correct = typeof response === 'boolean' ? response : false;
      const expected = correct ? 'True' : 'False';
      return {
        correct: Boolean(question.answer) === correct,
        easy: false,
        correctAnswer: expected,
        explanation: question.explanation,
      };
    }

    default:
      return { correct: false, easy: false, correctAnswer: '' };
  }
}

/**
 * Determine if an answer was "easy" (fast + correct).
 * Threshold: ~3 seconds for correct answers.
 */
export function isEasyAnswer(correct: boolean, ms: number, confidence?: number): boolean {
  if (!correct) return false;
  if (confidence !== undefined && confidence >= 4) return true; // High confidence self-rating
  return ms < 3000; // Under 3 seconds
}

/**
 * Requeue an item a few positions later in the session queue.
 */
export function requeueItem(queue: string[], itemId: string, offset = REQUEUE_OFFSET): string[] {
  const idx = queue.indexOf(itemId);
  if (idx === -1) return queue;
  const newQueue = [...queue];
  const [removed] = newQueue.splice(idx, 1);
  const insertAt = Math.min(idx + offset, newQueue.length);
  newQueue.splice(insertAt, 0, removed);
  return newQueue;
}

/**
 * Detect leech items (tricky items with many lapses or low accuracy).
 */
export function detectLeeches(
  set: StudySet,
  records: Map<string, MasteryRecord>,
  minLapses = 2,
  minAccuracy = 0.6,
): LeechItem[] {
  const leeches: LeechItem[] = [];

  for (const item of set.items) {
    const rec = records.get(item.id);
    if (!rec || rec.seen < 3) continue; // Need some history

    const accuracy = rec.correct / Math.max(1, rec.seen);
    const stage = masteryStage(rec);

    if (rec.lapses >= minLapses || accuracy < minAccuracy) {
      leeches.push({
        itemId: item.id,
        lapses: rec.lapses,
        accuracy: Math.round(accuracy * 100) / 100,
        stage,
      });
    }
  }

  // Sort by lapses desc, then accuracy asc
  leeches.sort((a, b) => b.lapses - a.lapses || a.accuracy - b.accuracy);
  return leeches;
}

/**
 * Build 7-day review forecast from mastery records.
 */
export function buildForecast(
  set: StudySet,
  records: Map<string, MasteryRecord>,
): ForecastBucket[] {
  const now = Date.now();
  const buckets = new Map<string, number>();

  // Initialize next 7 days
  for (let i = 0; i < 7; i++) {
    const d = new Date(now + i * 86_400_000);
    const key = d.toISOString().slice(0, 10);
    buckets.set(key, 0);
  }

  for (const item of set.items) {
    const rec = records.get(item.id);
    if (!rec || rec.seen === 0) continue; // New items don't have due dates yet

    const dueDate = new Date(rec.due);
    const key = dueDate.toISOString().slice(0, 10);
    if (buckets.has(key)) {
      buckets.set(key, (buckets.get(key) ?? 0) + 1);
    }
  }

  return [...buckets.entries()]
    .map(([date, count]) => ({ date, count }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Get memory strength for an item (0-100).
 */
export function getMemoryStrength(rec: MasteryRecord | undefined): number {
  if (!rec || rec.seen === 0) return 0;
  const stage = masteryStage(rec);
  const base = stage === 'mastered' ? 90 : stage === 'reviewing' ? 60 : stage === 'learning' ? 30 : 10;
  // Adjust by streak and accuracy
  const accuracy = rec.correct / Math.max(1, rec.seen);
  const streakBonus = Math.min(rec.streak * 2, 15);
  return Math.min(100, Math.round(base + accuracy * 20 + streakBonus));
}

/**
 * Session queue state for the UI.
 */
export interface SessionQueueState {
  queue: string[];
  currentIndex: number;
  answered: Set<string>;
  correct: number;
  wrong: number;
  startTime: number;
  itemStartTime: number;
}

/**
 * Create initial session queue state.
 */
export function createSessionQueue(itemIds: string[]): SessionQueueState {
  return {
    queue: [...itemIds],
    currentIndex: 0,
    answered: new Set(),
    correct: 0,
    wrong: 0,
    startTime: Date.now(),
    itemStartTime: Date.now(),
  };
}

/**
 * Get the current question's item ID.
 */
export function getCurrentItemId(state: SessionQueueState): string | null {
  if (state.currentIndex >= state.queue.length) return null;
  return state.queue[state.currentIndex];
}

/**
 * Advance to next question, handling requeue.
 */
export function advanceSession(
  state: SessionQueueState,
  correct: boolean,
): { itemId: string | null; requeued: boolean } {
  const currentId = getCurrentItemId(state);
  state.answered.add(currentId!);
  state.currentIndex++;

  if (!correct && currentId) {
    state.queue = requeueItem(state.queue, currentId);
    state.currentIndex--; // Stay on the requeued item
    return { itemId: currentId, requeued: true };
  }

  return { itemId: getCurrentItemId(state), requeued: false };
}

/**
 * Session summary stats.
 */
export interface SessionSummary {
  accuracy: number;
  durationMs: number;
  itemsSeen: number;
  correct: number;
  wrong: number;
  newlyMastered: string[];
  weakestItems: LeechItem[];
  nextReviewTimes: Map<string, number>;
}
