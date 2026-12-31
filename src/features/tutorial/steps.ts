/**
 * Quick Tips content and persistence helpers — no DOM. Adapted from the old
 * app's onboarding tour and Quick Tips card (tabs tour, keyboard help, dark
 * mode, data safety).
 */
import { db } from '../../core/db.js';
import type { TabId } from '../../core/config.js';

export interface TutorialStep {
  title: string;
  body: string;
  icon: string;
  /** Optional shortcut into the tab the step is about. */
  go?: { tab: TabId; label: string };
}

export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    title: 'Start on Today',
    icon: 'sun',
    body: 'The "What to do now" list ranks your next best actions from your tasks, goals, due cards and streak. One click takes you to the right tab.',
  },
  {
    title: 'Plan around deadlines',
    icon: 'calendar',
    body: 'Add goals with deadlines and tasks with due dates in Plan. Today turns them into a countdown and a daily target.',
    go: { tab: 'plan', label: 'Open Plan' },
  },
  {
    title: 'Build sets, then review them',
    icon: 'library',
    body: 'Keep study sets in Library. Mastery schedules each item with spaced repetition, so reviewing on time beats cramming.',
    go: { tab: 'library', label: 'Open Library' },
  },
  {
    title: 'Notes and notebooks',
    icon: 'notebook-pen',
    body: 'Capture notes, then turn a notebook into flashcards that join your spaced-repetition reviews.',
    go: { tab: 'notebooks', label: 'Open Notebooks' },
  },
  {
    title: 'Move fast with the keyboard',
    icon: 'keyboard',
    body: 'Press ? anywhere to see every shortcut. Ctrl/Cmd+K opens the command palette and Ctrl/Cmd+1-9 jumps between tabs.',
  },
  {
    title: 'Your data stays on this device',
    icon: 'shield-check',
    body: 'Study Hub works offline and stores everything locally. Use Export to back it up regularly, and Settings for dark mode and accessibility options.',
    go: { tab: 'export', label: 'Open Export' },
  },
];

export const TUTORIAL_DOC_ID = 'tutorial-v1';

interface TutorialDoc {
  seen: boolean;
  seenAt: number;
}

export async function hasSeenTutorial(): Promise<boolean> {
  const d = await db.get<Partial<TutorialDoc>>('misc', TUTORIAL_DOC_ID);
  return d?.seen === true;
}

export async function markTutorialSeen(): Promise<void> {
  const doc: TutorialDoc = { seen: true, seenAt: Date.now() };
  await db.put('misc', TUTORIAL_DOC_ID, doc);
}

/** Clamp a step index into range (used by the Back/Next buttons). */
export function clampStep(i: number): number {
  return Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, Math.round(i)));
}
