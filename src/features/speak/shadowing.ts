/**
 * Shadowing practice logic.
 * Loop a phrase at different speeds, optional repeat count, then record and compare.
 * Pure logic, no DOM dependencies.
 */
import { type StudyItem } from '../../core/library.js';

export interface ShadowingSettings {
  /** Playback rate: 0.5, 0.7, 1.0, 1.25 */
  rate: number;
  /** Number of times to repeat the phrase before recording */
  repeatCount: number;
  /** Pause between repetitions in ms */
  pauseMs: number;
  /** Whether to auto-advance after recording */
  autoAdvance: boolean;
}

export const DEFAULT_SHADOWING_SETTINGS: ShadowingSettings = {
  rate: 0.7,
  repeatCount: 3,
  pauseMs: 1500,
  autoAdvance: false,
};

export interface ShadowingSession {
  item: StudyItem;
  settings: ShadowingSettings;
  /** Total duration of the loop phase in ms */
  loopDurationMs: number;
  /** Start time of recording phase */
  recordStartTime?: number;
  /** End time of recording phase */
  recordEndTime?: number;
}

/** Calculate total loop duration for a shadowing session */
export function calculateLoopDuration(item: StudyItem, settings: ShadowingSettings): number {
  // Estimate speech duration: ~150 words per minute at 1.0 rate
  const words = item.prompt.split(/\s+/).filter(Boolean).length;
  const baseDurationMs = (words / 150) * 60 * 1000; // at 1.0 rate
  const adjustedDuration = baseDurationMs / settings.rate;
  return Math.round(adjustedDuration * settings.repeatCount + settings.pauseMs * (settings.repeatCount - 1));
}

/** Generate a shadowing practice plan (timestamps for UI) */
export interface ShadowingTimelineEvent {
  type: 'play' | 'pause' | 'record-start' | 'record-end';
  timeMs: number;
  label: string;
  /** For play events: which repetition (0-indexed) */
  repetition?: number;
}

export function generateShadowingTimeline(
  item: StudyItem,
  settings: ShadowingSettings,
): ShadowingTimelineEvent[] {
  const events: ShadowingTimelineEvent[] = [];
  const words = item.prompt.split(/\s+/).filter(Boolean).length;
  const baseDurationMs = (words / 150) * 60 * 1000;
  const phraseDurationMs = baseDurationMs / settings.rate;

  let currentTime = 0;

  for (let rep = 0; rep < settings.repeatCount; rep++) {
    // Play phrase
    events.push({
      type: 'play',
      timeMs: currentTime,
      label: `Listen ${rep + 1}/${settings.repeatCount}`,
      repetition: rep,
    });
    currentTime += phraseDurationMs;

    // Pause (except after last repetition)
    if (rep < settings.repeatCount - 1) {
      events.push({
        type: 'pause',
        timeMs: currentTime,
        label: `Pause`,
      });
      currentTime += settings.pauseMs;
    }
  }

  // Recording phase starts
  events.push({
    type: 'record-start',
    timeMs: currentTime,
    label: 'Your turn — Speak!',
  });

  // Recording ends after estimated phrase duration * 1.5 (give extra time)
  events.push({
    type: 'record-end',
    timeMs: currentTime + phraseDurationMs * 1.5,
    label: 'Recording complete',
  });

  return events;
}

/** Compare shadowing recording to model (simplified - would use scoring.ts in practice) */
export interface ShadowingComparison {
  /** 0-100 similarity score */
  score: number;
  /** Feedback text */
  feedback: string;
  /** Timing difference in ms (positive = slower than model) */
  timingDiffMs: number;
}

/**
 * Compare a shadowing attempt to the model.
 * In reality this would use the alignment from scoring.ts with the recorded audio.
 * Here we provide a framework for when audio comparison is available.
 */
export function compareShadowing(
  _modelText: string,
  _userTranscript: string,
  _modelDurationMs: number,
  _userDurationMs: number,
): ShadowingComparison {
  // This would integrate with scoring.ts alignWords
  // For now, return a placeholder that the UI can use with real scoring
  const timingDiffMs = _userDurationMs - _modelDurationMs;
  let feedback = '';
  let score = 70; // baseline

  if (Math.abs(timingDiffMs) < 500) {
    feedback = 'Great timing!';
    score += 15;
  } else if (timingDiffMs > 0) {
    feedback = `You were ${Math.round(timingDiffMs / 1000)}s slower than the model. Try to match the rhythm.`;
    score -= Math.min(20, Math.round(timingDiffMs / 200));
  } else {
    feedback = `You were ${Math.round(-timingDiffMs / 1000)}s faster than the model. Don't rush!`;
    score -= Math.min(20, Math.round(-timingDiffMs / 200));
  }

  score = Math.max(0, Math.min(100, score));

  return { score, feedback, timingDiffMs };
}

/** Get available playback rates for UI */
export const SHADOWING_RATES = [0.5, 0.7, 1.0, 1.25] as const;

/** Get available repeat counts for UI */
export const SHADOWING_REPEATS = [1, 2, 3, 4, 5] as const;