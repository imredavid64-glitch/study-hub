/** Shared data model for video lessons. Plain JSON so it persists in db 'misc' and exports cleanly. */

export type QuestionKind = 'mcq' | 'short' | 'tf' | 'note';

export interface VideoQuestion {
  id: string;
  kind: QuestionKind;
  /** Seconds into the video where playback pauses. */
  at: number;
  prompt: string;
  /** mcq: 2-5 choices. */
  options?: string[];
  /** mcq: indices of the correct options (one or more). */
  correct?: number[];
  /** tf: the correct truth value. */
  truth?: boolean;
  /** short: accepted answers (graded with gradeTyped, so typos are tolerated). */
  answers?: string[];
  explanation?: string;
  /** Ignored for notes. */
  points: number;
}

export interface Cue {
  t: number;
  text: string;
}

export type LessonSource =
  | { kind: 'youtube'; videoId: string }
  /** blobId is absent after importing a lesson file: the learner re-attaches their own copy. */
  | { kind: 'local'; blobId?: string; name: string; mime?: string };

export interface Crop {
  start: number;
  end: number;
}

export interface LearnerNote {
  id: string;
  t: number;
  text: string;
}

export interface Lesson {
  id: string;
  title: string;
  description?: string;
  source: LessonSource;
  /** Clip the video to [start, end]. Undefined = whole video. */
  crop?: Crop;
  /** Known after the video has loaded once; used for cards and the editor timeline. */
  duration?: number;
  noSkipping: boolean;
  questions: VideoQuestion[];
  transcript: Cue[];
  /** Personal notes. Never exported. */
  notes: LearnerNote[];
  createdAt: number;
  updatedAt: number;
}

export type Response = { choice: number[] } | { text: string } | { truth: boolean } | { ack: true };

export interface AnswerRecord {
  qid: string;
  response: Response;
  correct: boolean;
  /** Right but for a small typo (short answers). */
  close: boolean;
  /** Points actually earned. */
  earned: number;
  /** Video time at which it was answered. */
  at: number;
}

export interface Attempt {
  id: string;
  lessonId: string;
  lessonTitle: string;
  startedAt: number;
  finishedAt: number;
  score: number;
  maxScore: number;
  percent: number;
  watchedSec: number;
  rewatches: number;
  xp: number;
  answers: AnswerRecord[];
  /** Snapshot so the review still makes sense if the lesson is edited later. */
  questions: VideoQuestion[];
}

export interface VideoSettings {
  focusGuard: boolean;
  captions: boolean;
  rate: number;
}

export const DEFAULT_SETTINGS: VideoSettings = { focusGuard: true, captions: true, rate: 1 };
export const RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;
