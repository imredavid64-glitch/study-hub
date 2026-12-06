/**
 * Content model for Sim Lab guided-inquiry sheets. Pure data types, no DOM.
 *
 * Text fields may use `**bold**` for control names; everything is HTML-escaped
 * at render time, so never put markup in content.
 */

export type LabSubject = 'Physics' | 'Chemistry' | 'Biology' | 'Math';
export type LabDifficulty = 'Intro' | 'Core' | 'Challenge';

/** A setting value for a sim control: slider/number, select option id, or checkbox. */
export type LabParamValue = number | string | boolean;

export interface LabChoiceQuestion {
  kind: 'mc';
  id: string;
  prompt: string;
  options: string[];
  /** Index into options. Options are shown in authored order. */
  answer: number;
  explain: string;
}

export interface LabNumericQuestion {
  kind: 'num';
  id: string;
  prompt: string;
  /** A fixed expected value... */
  expected?: number;
  /** ...or a value computed from the student's own recorded trials (column id + aggregate). */
  fromTrials?: { column: string; agg: 'max' | 'min' | 'mean' | 'first' | 'last' | 'count' };
  unit?: string;
  /** Relative tolerance, e.g. 0.02 = within 2% of the expected value. */
  tolerance: number;
  /** Absolute tolerance floor for expected values near zero. */
  absTolerance?: number;
  explain: string;
}

export type LabQuestion = LabChoiceQuestion | LabNumericQuestion;

export interface LabPredict {
  id: string;
  prompt: string;
  /** Shown after the student has written a prediction and asks to compare. */
  expert: string;
}

export interface LabActivity {
  id: string;
  title: string;
  /** One-sentence learning goal. */
  goal: string;
  /** Control values applied by the "Set up this activity" button (keys must be sim param ids). */
  setup?: Record<string, LabParamValue>;
  /** Numbered instructions that name controls in **bold**. */
  steps: string[];
  /** Check-your-understanding questions; all must be answered correctly to complete the activity. */
  checks: LabQuestion[];
}

export interface LabVocab {
  term: string;
  definition: string;
  example?: string;
}

export interface LabSim {
  id: string;
  title: string;
  subject: LabSubject;
  difficulty: LabDifficulty;
  minutes: number;
  /** Lucide icon name. */
  icon: string;
  blurb: string;
  /** Control ids this sim exposes (validated against activity setups). */
  params: string[];
  /** Trial-table column ids this sim records (validated against fromTrials). */
  columns: string[];
  predict: LabPredict[];
  activities: LabActivity[];
  vocab: LabVocab[];
  /** Exactly five questions, scored together. */
  assessment: LabQuestion[];
}
