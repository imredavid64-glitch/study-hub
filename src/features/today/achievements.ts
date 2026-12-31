/**
 * Achievements — pure rules plus persistence of which badges were already
 * unlocked (so the unlock toast shows once). Rules are ported from the old
 * app; where the old counter has no equivalent here the rule is derived from
 * real data, or dropped (see PORT NOTES in each definition).
 */
import { db } from '../../core/db.js';

export interface AchievementSnapshot {
  tasksDone: number;
  /** Tasks finished before their due date. */
  tasksDoneEarly: number;
  goalsCompleted: number;
  perfectQuiz: boolean;
  /** Current study streak in days. */
  streak: number;
  flashcards: number;
  /** Flashcards that have graduated past a 1 day interval. */
  flashcardsGraduated: number;
  notes: number;
  quizAttempts: number;
  sessions: number;
  totalMinutes: number;
  aiChats: number;
  mockTests: number;
  /** Goals that have an AI-generated plan. */
  plannedGoals: number;
  /** Library items at the top mastery box. */
  masteredItems: number;
}

export interface AchievementDef {
  id: string;
  title: string;
  desc: string;
  icon: string;
  /** True for badges that do not exist in the old app. */
  isNew?: boolean;
  test: (s: AchievementSnapshot) => boolean;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'firstTask', title: 'First Task', desc: 'Complete your first task', icon: 'check', test: s => s.tasksDone >= 1 },
  { id: 'taskTen', title: 'Task Crusher', desc: 'Complete 10 tasks', icon: 'list-checks', test: s => s.tasksDone >= 10 },
  { id: 'goalOne', title: 'Goal Down', desc: 'Complete a goal', icon: 'target', test: s => s.goalsCompleted >= 1 },
  { id: 'goalThree', title: 'Goal Crusher', desc: 'Complete 3 goals', icon: 'trophy', test: s => s.goalsCompleted >= 3 },
  { id: 'perfectQuiz', title: 'Perfect Score', desc: 'Score 100% on a quiz', icon: 'award', test: s => s.perfectQuiz },
  { id: 'streakThree', title: 'On Fire', desc: 'Study 3 days in a row', icon: 'flame', test: s => s.streak >= 3 },
  { id: 'streakSeven', title: 'Week Warrior', desc: 'Study 7 days in a row', icon: 'calendar-check', test: s => s.streak >= 7 },
  { id: 'flashcardsTen', title: 'Flashcard Fan', desc: 'Have 10 flashcards', icon: 'layers', test: s => s.flashcards >= 10 },
  { id: 'notesThree', title: 'Note Taker', desc: 'Write 3 notes', icon: 'notebook-pen', test: s => s.notes >= 3 },
  { id: 'quizThree', title: 'Quiz Explorer', desc: 'Take 3 quizzes', icon: 'help-circle', test: s => s.quizAttempts >= 3 },
  { id: 'sessionFirst', title: 'First Session', desc: 'Finish a focus session', icon: 'timer', test: s => s.sessions >= 1 },
  { id: 'centuryMin', title: 'Century Mark', desc: 'Study 100 minutes in total', icon: 'clock', test: s => s.totalMinutes >= 100 },
  { id: 'aiChatter', title: 'AI Explorer', desc: 'Have 5 AI chats', icon: 'bot', test: s => s.aiChats >= 5 },
  // PORT NOTE: the old rule counted "plans generated"; here it is goals that carry an AI plan.
  { id: 'planned', title: 'Planned Ahead', desc: 'Generate a study plan', icon: 'map', test: s => s.plannedGoals >= 1 },
  // PORT NOTE: derived from task completedAt < dueDate.
  { id: 'earlyBird', title: 'Early Bird', desc: 'Finish a task before it is due', icon: 'sunrise', test: s => s.tasksDoneEarly >= 1 },
  { id: 'flashcardRate', title: 'Card Shark', desc: 'Get 10 cards past a 1 day interval', icon: 'zap', test: s => s.flashcardsGraduated >= 10 },
  {
    id: 'wellRounded',
    title: 'Well Rounded',
    desc: 'Use cards, quizzes, notes and focus sessions',
    icon: 'compass',
    test: s => s.flashcards >= 3 && s.quizAttempts >= 3 && s.notes >= 3 && s.sessions >= 5,
  },
  { id: 'mockMaster', title: 'Mock Master', desc: 'Complete a mock test', icon: 'graduation-cap', test: s => s.mockTests >= 1 },
  // NEW (not in the old app): the only invented badge, tied to Mastery.
  { id: 'cardMastery', title: 'Memory Keeper', desc: 'Master 10 library items', icon: 'brain', isNew: true, test: s => s.masteredItems >= 10 },
];
// Dropped from the old list: "walkthrough" (no walkthrough feature), "reflections"
// (no matching counter) and "socialStart" (was unconditionally unlocked).

export interface AchievementResult {
  id: string;
  title: string;
  desc: string;
  icon: string;
  isNew: boolean;
  earned: boolean;
}

/** Evaluate every badge. A badge in `unlocked` stays earned even if the live rule no longer holds (e.g. a broken streak). */
export function evaluateAchievements(s: AchievementSnapshot, unlocked: ReadonlySet<string> = new Set()): AchievementResult[] {
  return ACHIEVEMENTS.map(a => ({
    id: a.id,
    title: a.title,
    desc: a.desc,
    icon: a.icon,
    isNew: !!a.isNew,
    earned: unlocked.has(a.id) || a.test(s),
  }));
}

// ----------------------------------------------------------------- persistence

export const TODAY_DOC_ID = 'today-v1';

export interface TodayDoc {
  unlocked: string[];
  /** Set after the first evaluation, so badges earned before this feature shipped are not toasted. */
  seeded: boolean;
}

async function loadDoc(): Promise<TodayDoc> {
  const d = await db.get<Partial<TodayDoc>>('misc', TODAY_DOC_ID);
  return { unlocked: Array.isArray(d?.unlocked) ? d!.unlocked.filter(x => typeof x === 'string') : [], seeded: !!d?.seeded };
}

/** Pure part of the unlock flow: which ids should toast now, and the new persisted doc. */
export function applyUnlocks(doc: TodayDoc, earnedIds: string[]): { newlyUnlocked: string[]; doc: TodayDoc } {
  const known = new Set(doc.unlocked);
  const fresh = earnedIds.filter(id => !known.has(id));
  return {
    // First ever run: record silently, nobody wants 12 toasts on day one.
    newlyUnlocked: doc.seeded ? fresh : [],
    doc: { unlocked: [...doc.unlocked, ...fresh], seeded: true },
  };
}

let chain: Promise<unknown> = Promise.resolve();

/**
 * Evaluate, persist newly earned ids and report which ones to toast. Calls are
 * serialised so two quick renders cannot both toast the same badge.
 */
export function syncAchievements(s: AchievementSnapshot): Promise<{ results: AchievementResult[]; newlyUnlocked: AchievementResult[] }> {
  const run = async () => {
    const doc = await loadDoc();
    const earnedNow = evaluateAchievements(s, new Set(doc.unlocked));
    const applied = applyUnlocks(doc, earnedNow.filter(r => r.earned).map(r => r.id));
    if (applied.doc.unlocked.length !== doc.unlocked.length || !doc.seeded) await db.put('misc', TODAY_DOC_ID, applied.doc);
    const fresh = new Set(applied.newlyUnlocked);
    return { results: earnedNow, newlyUnlocked: earnedNow.filter(r => fresh.has(r.id)) };
  };
  const p = chain.then(run, run);
  chain = p.catch(() => undefined);
  return p;
}
