/**
 * Typed content model for Paths: courses -> units -> lessons -> exercises.
 * Exercises are a discriminated union on `kind`; every kind has exactly one
 * grader (grading.ts) and one renderer (views/*.ts).
 */

export interface SpeakSpec {
  text: string;
  /** BCP-47 tag, e.g. 'es-ES'. */
  lang: string;
}

interface ExerciseBase {
  /** Unique id; added by helper at creation time. */
  id?: string;
  prompt: string;
  /** Shown after answering (right or wrong): the "why". */
  explanation?: string;
  /** Optional nudge the learner can ask for before answering. */
  hint?: string;
  /** Adds a speaker button to the prompt. */
  speak?: SpeakSpec;
  /** core/media blob id shown with the prompt (path-from-set items with images). */
  imageId?: string;
  /** Tags used when mixing exercises into review / checkpoint rounds. */
  skill?: string;
}

export interface MultipleChoiceExercise extends ExerciseBase {
  kind: 'mcq';
  choices: string[];
  /** Index into `choices` of the right answer. */
  answer: number;
}

export interface NumericExercise extends ExerciseBase {
  kind: 'numeric';
  answer: number;
  /** Absolute tolerance. Default 0 (exact). */
  tolerance?: number;
  /** Shown beside the input and accepted (optionally) in the answer, e.g. 'cm²'. */
  unit?: string;
  /** For fraction answers: a reducible fraction like 6/8 is "right but not finished". */
  requireSimplest?: boolean;
  /** How to show the right answer when the learner misses it (e.g. '3/4'). */
  answerText?: string;
}

export interface TypedExercise extends ExerciseBase {
  kind: 'typed';
  /** Expected text; "a / b" lists alternatives (see util.gradeTyped). */
  answer: string;
  /** 'ratio' compares 3:2 / 3 : 2 / "3 to 2" as the same ratio. */
  mode?: 'text' | 'ratio';
  placeholder?: string;
}

export interface ArrangeExercise extends ExerciseBase {
  kind: 'arrange';
  /** The correct token order. */
  answer: string[];
  /** Other accepted orders. */
  alternatives?: string[][];
  /** Extra wrong tokens mixed into the bank. */
  distractors?: string[];
  /** Join with a space (sentences) or nothing (e.g. arranging characters). */
  joiner?: ' ' | '';
}

export interface MatchExercise extends ExerciseBase {
  kind: 'match';
  pairs: Array<{ left: string; right: string }>;
}

export interface BlankExercise extends ExerciseBase {
  kind: 'blank';
  /** Text containing exactly one `___`. */
  text: string;
  answer: string;
  /** When present the learner picks from a word bank instead of typing. */
  options?: string[];
}

export type VisualSpec =
  /** y = m x + c on a -6..6 grid. `vary` says what the slider controls. */
  | { kind: 'line'; vary: 'slope' | 'intercept'; slope?: number; intercept?: number; target?: { x: number; y: number } }
  /** `total` dots, `value` of them filled. */
  | { kind: 'dots'; total: number; cols?: number }
  /** A bar filled to `value` of `max`. */
  | { kind: 'bar'; max: number; unit?: string }
  /** Rectangle of fixed height whose width is `value`. */
  | { kind: 'rect'; height: number; maxWidth: number }
  /** The 36 outcomes of two dice; cells with sum === value are highlighted. */
  | { kind: 'dice' }
  /** Pie with `value` of `total` equal slices shaded. */
  | { kind: 'pie'; total: number };

export interface PredictExercise extends ExerciseBase {
  kind: 'predict';
  slider: { min: number; max: number; step: number; start: number; unit?: string };
  answer: number;
  /** Prediction within +/- tolerance counts as right. */
  tolerance: number;
  visual: VisualSpec;
}

export interface WorkedStep {
  /** The model line (an equation, inequality or expression). */
  line: string;
  /** Nudge shown when the learner asks for a hint at this step. */
  hint: string;
  /** Why this step is legal, shown in the full worked solution. */
  why: string;
}

export interface StepsExercise extends ExerciseBase {
  kind: 'steps';
  /** The starting line, e.g. "3x + 5 = 20". */
  problem: string;
  /** Model working; the last step is the final answer. */
  steps: WorkedStep[];
}

export type Exercise =
  | MultipleChoiceExercise
  | NumericExercise
  | TypedExercise
  | ArrangeExercise
  | MatchExercise
  | BlankExercise
  | PredictExercise
  | StepsExercise;

export type ExerciseKind = Exercise['kind'];

export interface Lesson {
  id: string;
  title: string;
  blurb: string;
  /** Lucide icon name shown on the map node. */
  icon?: string;
  exercises: Exercise[];
}

export interface Unit {
  id: string;
  title: string;
  blurb: string;
  lessons: Lesson[];
}

export interface Course {
  id: string;
  title: string;
  subtitle: string;
  /** Lucide icon name. */
  icon: string;
  /** Short tag, e.g. 'Math', 'Language'. */
  subject: string;
  units: Unit[];
  /** Present on courses built from a StudySet. */
  sourceSetId?: string;
  /** True for user-built (stored) courses, false for bundled ones. */
  custom?: boolean;
}

// ------------------------------------------------------------------ answers

export type Response =
  | { kind: 'mcq'; index: number }
  | { kind: 'numeric'; text: string }
  | { kind: 'typed'; text: string }
  | { kind: 'arrange'; tokens: string[] }
  | { kind: 'match'; mistakes: number; matched: number }
  | { kind: 'blank'; text: string }
  | { kind: 'predict'; value: number }
  | { kind: 'steps'; wrongLines: number; revealed: boolean; hintsUsed: number; done: boolean }
  | { kind: 'skip' };

export interface Verdict {
  ok: boolean;
  /** Right but with a small slip (typo, unsimplified fraction). */
  close?: boolean;
  /** Short tailored feedback line. */
  message?: string;
  /** The model answer, shown when the learner was wrong. */
  correctText?: string;
}
