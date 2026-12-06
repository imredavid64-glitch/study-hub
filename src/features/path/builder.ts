/**
 * Path-from-Set builder: turns any StudySet into a guided Path course.
 * Pure functions, fully testable. Uses the shared library to fetch sets.
 */
import { library, buildChoices, canMultipleChoice } from '../../core/library.js';
import { uid } from '../../core/util.js';
import type { Course, Lesson, Exercise, VisualSpec } from './types.js';
import type { StudySet, StudyItem } from '../../core/library.js';

// ---------- Configuration ----------
const ITEMS_PER_LESSON = 5;
const EXERCISE_TYPES_PER_LESSON = ['mcq', 'typed', 'arrange', 'blank', 'mcq'] as const;
const REVIEW_LESSON_EVERY = 3; // after every N lessons, insert a review lesson

interface BuildOptions {
  /** Title for the generated course. */
  title?: string;
  /** Subject tag. */
  subject?: string;
  /** Lucide icon name. */
  icon?: string;
  /** Random seed for reproducibility (default: set ID). */
  seed?: number;
}

// ---------- Seeded RNG ----------
function createRng(seed: number) {
  let t = seed >>> 0;
  const next = () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 0x100000000;
  };
  return {
    next,
    int(max: number) { return Math.floor(next() * max); },
    pick<T>(arr: readonly T[]) { return arr[this.int(arr.length)]; },
    shuffle<T>(arr: T[]) {
      const a = arr.slice();
      for (let i = a.length - 1; i > 0; i--) {
        const j = this.int(i + 1);
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    },
  };
}

// ---------- Exercise builders for each type ----------
function buildMcq(item: StudyItem, set: StudySet, rng: ReturnType<typeof createRng>): Exercise {
  // Prefer authored distractors, else borrow from set
  let choices: string[];
  let answer: number;
  if (item.distractors && item.distractors.length >= 3) {
    const pool = rng.shuffle(item.distractors.slice());
    choices = [item.answer, ...pool.slice(0, 3)];
    answer = 0;
  } else if (canMultipleChoice(set, 3)) {
    const { options, correctIndex } = buildChoices(set, item, 4);
    choices = options;
    answer = correctIndex;
  } else {
    // Fallback: make a true/false style
    const tf = rng.pick(['True', 'False']);
    choices = tf === 'True' ? [item.answer, 'Not ' + item.answer] : ['Not ' + item.answer, item.answer];
    answer = tf === 'True' ? 0 : 1;
  }
  return {
    kind: 'mcq',
    id: uid('ex'),
    skill: 'path-from-set',
    prompt: item.prompt,
    choices,
    answer,
    explanation: item.explanation,
    hint: item.hint,
    speak: set.promptLang ? { text: item.prompt, lang: set.promptLang } : undefined,
  };
}

function buildTyped(item: StudyItem, set: StudySet): Exercise {
  return {
    kind: 'typed',
    id: uid('ex'),
    skill: 'path-from-set',
    prompt: item.prompt,
    answer: item.answer,
    mode: item.answer.includes('/') || item.answer.includes(':') ? 'ratio' : 'text',
    explanation: item.explanation,
    hint: item.hint,
    speak: set.promptLang ? { text: item.prompt, lang: set.promptLang } : undefined,
  };
}

function buildArrange(item: StudyItem, set: StudySet, rng: ReturnType<typeof createRng>): Exercise {
  // For arrange, we need the answer to be splittable into tokens
  const tokens = item.answer.split(/\s+/).filter(Boolean);
  if (tokens.length < 2) {
    // Fall back to typed if not splittable
    return buildTyped(item, set);
  }
  const distractors = item.distractors ? rng.shuffle(item.distractors.slice()).slice(0, 2) : [];
  return {
    kind: 'arrange',
    id: uid('ex'),
    skill: 'path-from-set',
    prompt: item.prompt,
    answer: tokens,
    alternatives: tokens.length > 2 ? [tokens.slice().reverse()] : undefined,
    distractors: distractors.length ? distractors : undefined,
    joiner: ' ',
    explanation: item.explanation,
    hint: item.hint,
    speak: set.promptLang ? { text: item.prompt, lang: set.promptLang } : undefined,
  };
}

function buildBlank(item: StudyItem, set: StudySet, rng: ReturnType<typeof createRng>): Exercise {
  // Create a sentence with a blank from the prompt/answer
  // Strategy: if prompt is a question, use answer as blank in a statement
  const text = item.example || `${item.prompt} — ${item.answer}`;
  // Simple blanking: replace the answer (or a key word) with ___
  let blanked = text;
  const answerWords = item.answer.split(/\s+/);
  const blankWord = answerWords[Math.floor(answerWords.length / 2)] || item.answer;
  blanked = text.replace(new RegExp(blankWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), '___');
  if (blanked === text) {
    // Fallback: append blank
    blanked = `${item.prompt} ___`;
  }
  const options = canMultipleChoice(set, 3)
    ? buildChoices(set, item, 4).options
    : [item.answer, ...rng.shuffle(item.distractors || ['option1', 'option2', 'option3']).slice(0, 3)];
  return {
    kind: 'blank',
    id: uid('ex'),
    skill: 'path-from-set',
    prompt: item.prompt,
    text: blanked,
    answer: blankWord,
    options: rng.shuffle(options),
    explanation: item.explanation,
    hint: item.hint,
    speak: set.promptLang ? { text: item.prompt, lang: set.promptLang } : undefined,
  };
}

const EXERCISE_BUILDERS: Record<string, (item: StudyItem, set: StudySet, rng: ReturnType<typeof createRng>) => Exercise> = {
  mcq: buildMcq,
  typed: buildTyped,
  arrange: buildArrange,
  blank: buildBlank,
} as const;

// ---------- Main builder ----------
export async function buildPathFromSet(setId: string, opts: BuildOptions = {}): Promise<Course> {
  const set = await library.get(setId);
  if (!set) throw new Error('StudySet not found');
  if (set.items.length < ITEMS_PER_LESSON) throw new Error(`Need at least ${ITEMS_PER_LESSON} items`);

  const seed = opts.seed ?? hashString(setId);
  const rng = createRng(seed);

  // Shuffle items for lesson distribution
  const items = rng.shuffle(set.items.slice());

  // Partition into lessons
  const lessons: Lesson[] = [];
  let lessonIdx = 0;
  for (let i = 0; i < items.length; i += ITEMS_PER_LESSON) {
    const lessonItems = items.slice(i, i + ITEMS_PER_LESSON);
    if (lessonItems.length < 2) break; // skip tiny remainder

    const exercises: Exercise[] = [];
    lessonItems.forEach((item, localIdx) => {
      const exType = EXERCISE_TYPES_PER_LESSON[localIdx % EXERCISE_TYPES_PER_LESSON.length];
      const builder = EXERCISE_BUILDERS[exType];
      if (builder) {
        exercises.push(builder(item, set, rng));
      }
    });

    // Add a "predict" visual exercise every other lesson for variety
    if (lessonIdx % 2 === 0 && lessonItems.length > 0) {
      exercises.push(buildPredictVisual(lessonItems[0], rng));
    }

    lessons.push({
      id: uid('ls'),
      title: `Lesson ${lessonIdx + 1}: ${lessonItems[0]?.prompt.slice(0, 30)}…`,
      blurb: `Practice ${lessonItems.length} new items with varied exercise types.`,
      icon: 'book-open',
      exercises,
    });
    lessonIdx++;

    // Insert review lesson periodically
    if (lessonIdx % REVIEW_LESSON_EVERY === 0 && lessons.length > 1) {
      lessons.push(buildReviewLesson(lessons.slice(-REVIEW_LESSON_EVERY), rng));
    }
  }

  // Final cumulative review
  if (lessons.length > 2) {
    lessons.push(buildReviewLesson(lessons, rng));
  }

  return {
    id: uid('course'),
    title: opts.title ?? `Path: ${set.title}`,
    subtitle: `Auto-generated from "${set.title}" (${set.items.length} items)`,
    icon: opts.icon ?? 'route',
    subject: opts.subject ?? set.subject ?? 'Custom',
    units: [{
      id: 'main',
      title: set.title,
      blurb: `Learn all ${set.items.length} items in bite-size lessons.`,
      lessons,
    }],
    sourceSetId: setId,
    custom: true,
  };
}

// ---------- Review lesson builder ----------
function buildReviewLesson(previousLessons: Lesson[], rng: ReturnType<typeof createRng>): Lesson {
  // Collect exercises from previous lessons
  const allExercises = previousLessons.flatMap(l => l.exercises);
  if (allExercises.length === 0) {
    return { id: uid('ls'), title: 'Review', blurb: 'No content to review.', icon: 'refresh-cw', exercises: [] };
  }

  // Pick a sample and convert to "review" variants (simpler, mixed types)
  const sample = rng.shuffle(allExercises).slice(0, 6);
  const reviewExercises = sample.map((ex, i) => convertToReview(ex, i, rng));

  return {
    id: uid('ls'),
    title: `Review: Lessons ${previousLessons[0]?.title.match(/\d+/)?.[0] ?? 1}–${previousLessons[previousLessons.length - 1]?.title.match(/\d+/)?.[0] ?? previousLessons.length}`,
    blurb: `Mixed review of ${reviewExercises.length} exercises from recent lessons.`,
    icon: 'rotate-ccw',
    exercises: reviewExercises,
  };
}

function convertToReview(ex: Exercise, _idx: number, _rng: ReturnType<typeof createRng>): Exercise {
  // Simplify: convert to MCQ or typed for quick review
  const basePrompt = `Review: ${ex.prompt}`;
  switch (ex.kind) {
    case 'mcq':
      return { ...ex, id: uid('ex'), prompt: basePrompt };
    case 'typed':
      return { ...ex, kind: 'typed' as const, id: uid('ex'), prompt: basePrompt };
    case 'arrange':
      return { ...ex, kind: 'typed' as const, id: uid('ex'), prompt: basePrompt, answer: ex.answer.join(ex.joiner ?? ' ') };
    case 'blank':
      return { ...ex, kind: 'typed' as const, id: uid('ex'), prompt: basePrompt };
    case 'predict':
      return { ...ex, id: uid('ex'), prompt: basePrompt };
    case 'steps':
      return { ...ex, id: uid('ex'), prompt: basePrompt };
    case 'match':
      return { ...ex, kind: 'mcq' as const, id: uid('ex'), prompt: basePrompt, choices: ex.pairs.map(p => `${p.left} → ${p.right}`), answer: 0 };
    case 'numeric':
      return { ...ex, id: uid('ex'), prompt: basePrompt };
    // All Exercise kinds handled above; this satisfies exhaustiveness
  }
  // Fallback (should not be reached due to discriminated union)
  return { kind: 'typed', id: uid('ex'), prompt: basePrompt, answer: '' };
}

// ---------- Predict visual for variety -->
function buildPredictVisual(item: StudyItem, rng: ReturnType<typeof createRng>): Exercise {
  const visuals: VisualSpec[] = [
    { kind: 'dots', total: 10, cols: 5 },
    { kind: 'bar', max: 100, unit: '%' },
    { kind: 'pie', total: 8 },
  ];
  return {
    kind: 'predict',
    id: uid('ex'),
    skill: 'path-from-set',
    prompt: `Quick check: ${item.prompt}`,
    slider: { min: 0, max: 10, step: 1, start: rng.int(10) },
    answer: rng.int(10),
    tolerance: 0,
    visual: rng.pick(visuals),
    explanation: item.explanation ?? 'Visual memory aid.',
    hint: item.hint,
  };
}

// ---------- Placement quick-check ----------
export interface PlacementResult {
  recommendedStartLesson: number; // 0-based index
  score: number; // 0-100
  details: Array<{ lesson: number; correct: number; total: number }>;
}

export async function runPlacementCheck(course: Course, rng: ReturnType<typeof createRng>): Promise<PlacementResult> {
  // Select 1-2 exercises per lesson, up to 10 total
  const testExercises: Array<{ lessonIdx: number; ex: Exercise }> = [];
  for (const [_, unit] of course.units.entries()) {
    for (const [lessonIdx, lesson] of unit.lessons.entries()) {
      if (lesson.exercises.length > 0) {
        const pick = rng.pick(lesson.exercises);
        testExercises.push({ lessonIdx, ex: pick });
        if (testExercises.length >= 10) break;
      }
    }
    if (testExercises.length >= 10) break;
  }

  // In real usage, the UI would present these and get answers.
  // Here we return the structure; the caller grades them.
  const details = testExercises.map(t => ({ lesson: t.lessonIdx, correct: 0, total: 1 }));
  return { recommendedStartLesson: 0, score: 0, details };
}

// ---------- Helpers ----------
function hashString(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(31, h) + s.charCodeAt(i) | 0;
  }
  return h >>> 0;
}

// ---------- Recommended Next (uses mastery + progress) ----------
export interface Recommendation {
  courseId: string;
  reason: string;
  priority: number; // higher = more urgent
}

export async function getRecommendations(): Promise<Recommendation[]> {
  const sets = await library.list();
  const recs: Recommendation[] = [];

  for (const set of sets) {
    const { mastery } = await import('../../core/mastery.js');
    const records = await mastery.load(set.id);
    const summary = mastery.summary(set, records);

    if (summary.due > 0) {
      recs.push({
        courseId: `set:${set.id}`,
        reason: `${summary.due} items due for review in "${set.title}"`,
        priority: summary.due * 2,
      });
    }
    if (summary.percent < 50 && summary.total > 5) {
      recs.push({
        courseId: `set:${set.id}`,
        reason: `Only ${summary.percent}% mastered in "${set.title}" — good practice target`,
        priority: (100 - summary.percent) / 2,
      });
    }
  }

  // Also check path progress (stored in db)
  const { db } = await import('../../core/db.js');
  const pathEntries = await db.entries<{ lastPracticed: number; completedLessons: string[] }>('paths');
  const now = Date.now();
  for (const [key, data] of pathEntries) {
    const daysSince = (now - (data.lastPracticed || 0)) / 86400000;
    if (daysSince > 2) {
      recs.push({
        courseId: key,
        reason: `Haven't practiced "${key}" in ${Math.round(daysSince)} days`,
        priority: Math.min(50, daysSince * 5),
      });
    }
  }

  return recs.sort((a, b) => b.priority - a.priority).slice(0, 5);
}
