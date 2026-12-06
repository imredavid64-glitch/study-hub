/**
 * Adaptive learning logic: skill tracking, hint nudges, skip-ahead,
 * extra practice generation, recommended next challenge.
 * Pure logic, no DOM dependencies.
 */

import { allChallenges, getChallenge, type Hint } from '../../data/code-challenges';
import { db } from '../../core/db';

export interface SkillLevel {
  concept: string;
  level: number; // 0-100
  attempts: number;
  correct: number;
  lastPracticed: number;
}

export interface UserProgress {
  completedChallenges: Record<string, {
    completed: boolean;
    attempts: number;
    firstTry: boolean;
    noHints: boolean;
    stars: number; // 0-3
    completedAt: number;
  }>;
  skills: Record<string, SkillLevel>;
  currentWorld: string;
  currentChallenge: string | null;
  totalXP: number;
  streak: number;
  lastActive: number;
}

const DEFAULT_PROGRESS: UserProgress = {
  completedChallenges: {},
  skills: {},
  currentWorld: 'html-css',
  currentChallenge: null,
  totalXP: 0,
  streak: 0,
  lastActive: 0,
};

const CONCEPTS = [
  'html-basics', 'headings', 'paragraphs', 'links', 'nav',
  'css-basics', 'color', 'text-align', 'flexbox', 'hover', 'buttons', 'card-layout', 'centering',
  'variables', 'const', 'let', 'arrays', 'console',
  'functions', 'parameters', 'return',
  'conditionals', 'if', 'else', 'comparison',
  'loops', 'forEach', 'iteration',
  'objects', 'nested-objects', 'arrays-in-objects',
  'array-methods', 'filter', 'map', 'chaining',
  'canvas', 'shapes-api', 'circle', 'rect', 'coordinates',
  'polygon', 'composition', 'group', 'label',
  'animation', 'onStep', 'game-loop',
  'interaction', 'onKeyPress', 'onMousePress', 'events',
  'visual-match', 'precision',
];

function getDefaultSkills(): Record<string, SkillLevel> {
  const skills: Record<string, SkillLevel> = {};
  for (const concept of CONCEPTS) {
    skills[concept] = { concept, level: 0, attempts: 0, correct: 0, lastPracticed: 0 };
  }
  return skills;
}

const STORAGE_KEY = 'codequest_progress';

let cachedProgress: UserProgress | null = null;

export async function loadProgress(): Promise<UserProgress> {
  if (cachedProgress) return cachedProgress;
  try {
    const stored = await db.get<Partial<UserProgress>>('code', STORAGE_KEY);
    if (stored) {
      cachedProgress = { ...DEFAULT_PROGRESS, ...stored, skills: { ...getDefaultSkills(), ...stored.skills } };
      return cachedProgress;
    }
  } catch {}
  cachedProgress = { ...DEFAULT_PROGRESS, skills: getDefaultSkills() };
  return cachedProgress;
}

export async function saveProgress(progress: UserProgress): Promise<void> {
  cachedProgress = progress;
  await db.put('code', STORAGE_KEY, progress);
}

export function getChallengeProgress(progress: UserProgress, challengeId: string) {
  return progress.completedChallenges[challengeId] || {
    completed: false,
    attempts: 0,
    firstTry: false,
    noHints: false,
    stars: 0,
    completedAt: 0,
  };
}

export function isChallengeLocked(progress: UserProgress, challengeId: string): boolean {
  const challenge = getChallenge(challengeId);
  if (!challenge) return true;

  // First challenge of first world is never locked
  if (challengeId === 'html-1') return false;

  // Check if previous challenge in same world is completed
  const worldChallenges = allChallenges.filter(c => c.worldId === challenge.worldId);
  const index = worldChallenges.findIndex(c => c.id === challengeId);
  if (index === 0) {
    // First challenge of a world - check if previous world's last challenge is done
    const worldIndex = ['html-css', 'javascript', 'canvas'].indexOf(challenge.worldId);
    if (worldIndex > 0) {
      const prevWorld = ['html-css', 'javascript', 'canvas'][worldIndex - 1];
      const prevWorldChallenges = allChallenges.filter(c => c.worldId === prevWorld);
      const lastPrev = prevWorldChallenges[prevWorldChallenges.length - 1];
      return !progress.completedChallenges[lastPrev.id]?.completed;
    }
    return false;
  }

  const prevChallenge = worldChallenges[index - 1];
  return !progress.completedChallenges[prevChallenge.id]?.completed;
}

export function getChallengeStatus(progress: UserProgress, challengeId: string): 'locked' | 'available' | 'done' {
  if (isChallengeLocked(progress, challengeId)) return 'locked';
  if (progress.completedChallenges[challengeId]?.completed) return 'done';
  return 'available';
}

export function calculateStars(challengeProgress: UserProgress['completedChallenges'][string]): number {
  if (!challengeProgress || !challengeProgress.completed) return 0;
  let stars = 1; // Base star for completion
  if (challengeProgress.firstTry) stars++;
  if (challengeProgress.noHints) stars++;
  return Math.min(stars, 3);
}

export function recordAttempt(
  progress: UserProgress,
  challengeId: string,
  passed: boolean,
  hintsUsed: number,
  isFirstAttempt: boolean
): { progress: UserProgress; starsEarned: number; xpEarned: number; leveledUp: string[] } {
  const challenge = getChallenge(challengeId)!;
  const existing = progress.completedChallenges[challengeId] || {
    completed: false,
    attempts: 0,
    firstTry: false,
    noHints: false,
    stars: 0,
    completedAt: 0,
  };

  const newAttempts = existing.attempts + 1;
  const firstTry = isFirstAttempt && passed;
  const noHints = passed && hintsUsed === 0;

  let starsEarned = 0;
  let xpEarned = 0;
  const leveledUp: string[] = [];

  if (passed && !existing.completed) {
    // First completion
    existing.completed = true;
    existing.firstTry = firstTry;
    existing.noHints = noHints;
    existing.completedAt = Date.now();
    starsEarned = calculateStars({ ...existing, firstTry, noHints });
    existing.stars = starsEarned;
    xpEarned = challenge.xp * (firstTry ? 1.5 : 1) * (noHints ? 1.2 : 1);
    progress.totalXP += Math.round(xpEarned);

    // Update skills
    for (const concept of challenge.concepts) {
      const skill = progress.skills[concept] || { concept, level: 0, attempts: 0, correct: 0, lastPracticed: 0 };
      skill.attempts++;
      skill.correct++;
      skill.lastPracticed = Date.now();
      const newLevel = Math.min(100, Math.round((skill.correct / skill.attempts) * 100));
      if (newLevel > skill.level && newLevel >= 25 && newLevel % 25 === 0) {
        leveledUp.push(concept);
      }
      skill.level = newLevel;
      progress.skills[concept] = skill;
    }
  } else if (!passed) {
    // Failed attempt - still update skill attempts
    for (const concept of challenge.concepts) {
      const skill = progress.skills[concept] || { concept, level: 0, attempts: 0, correct: 0, lastPracticed: 0 };
      skill.attempts++;
      skill.lastPracticed = Date.now();
      skill.level = Math.min(100, Math.round((skill.correct / skill.attempts) * 100));
      progress.skills[concept] = skill;
    }
  }

  existing.attempts = newAttempts;
  progress.completedChallenges[challengeId] = existing;
  progress.lastActive = Date.now();

  return { progress, starsEarned, xpEarned: Math.round(xpEarned), leveledUp };
}

export function shouldOfferHint(progress: UserProgress, challengeId: string, timeSpentMs: number): Hint | null {
  const challenge = getChallenge(challengeId);
  if (!challenge) return null;

  const challengeProgress = getChallengeProgress(progress, challengeId);
  const failedAttempts = challengeProgress.attempts - (challengeProgress.completed ? 1 : 0);

  // Offer hint after N failed attempts or time spent
  for (const hint of challenge.hints) {
    if (failedAttempts >= hint.unlockAfter || timeSpentMs > hint.unlockAfter * 60000) {
      // Check if this hint was already shown (simplified - could track per-hint)
      return hint;
    }
  }
  return null;
}

export function shouldSkipAhead(progress: UserProgress, challengeId: string): boolean {
  const challengeProgress = getChallengeProgress(progress, challengeId);
  return challengeProgress.firstTry && challengeProgress.noHints;
}

export function getRecommendedChallenge(progress: UserProgress): { challengeId: string; reason: string } | null {
  // 1. Current challenge if available
  if (progress.currentChallenge) {
    const status = getChallengeStatus(progress, progress.currentChallenge);
    if (status === 'available') {
      return { challengeId: progress.currentChallenge, reason: 'Continue where you left off' };
    }
  }

  // 2. Next unlocked challenge in current world
  const currentWorldChallenges = allChallenges.filter(c => c.worldId === progress.currentWorld);
  for (const challenge of currentWorldChallenges) {
    if (getChallengeStatus(progress, challenge.id) === 'available') {
      return { challengeId: challenge.id, reason: `Next on ${progress.currentWorld}` };
    }
  }

  // 3. First available challenge in next world
  const worldOrder = ['html-css', 'javascript', 'canvas'];
  const currentWorldIndex = worldOrder.indexOf(progress.currentWorld);
  for (let i = currentWorldIndex + 1; i < worldOrder.length; i++) {
    const worldChallenges = allChallenges.filter(c => c.worldId === worldOrder[i]);
    for (const challenge of worldChallenges) {
      if (getChallengeStatus(progress, challenge.id) === 'available') {
        return { challengeId: challenge.id, reason: `Start ${worlds.find(w => w.id === worldOrder[i])?.name}` };
      }
    }
  }

  // 4. Weakest skill practice
  const weakSkills = Object.values(progress.skills)
    .filter(s => s.attempts > 0 && s.level < 70)
    .sort((a, b) => a.level - b.level);

  if (weakSkills.length > 0) {
    const weakest = weakSkills[0];
    // Find a challenge covering this concept that's not completed
    const practiceChallenges = allChallenges.filter(c =>
      c.concepts.includes(weakest.concept) && !progress.completedChallenges[c.id]?.completed
    );
    if (practiceChallenges.length > 0) {
      return { challengeId: practiceChallenges[0].id, reason: `Practice ${weakest.concept} (level ${weakest.level}%)` };
    }
  }

  // 5. Any incomplete challenge
  const incomplete = allChallenges.find(c => !progress.completedChallenges[c.id]?.completed);
  if (incomplete) {
    return { challengeId: incomplete.id, reason: 'Continue your journey' };
  }

  return null;
}

export function generateExtraPractice(concept: string, count = 3): string[] {
  // Return challenge IDs that cover this concept, prioritizing incomplete ones
  const challenges = allChallenges.filter(c => c.concepts.includes(concept));
  return challenges.slice(0, count).map(c => c.id);
}

export function getSkillPanelData(progress: UserProgress) {
  return CONCEPTS.map(concept => {
    const skill = progress.skills[concept] || { concept, level: 0, attempts: 0, correct: 0, lastPracticed: 0 };
    return {
      concept,
      level: skill.level,
      attempts: skill.attempts,
      accuracy: skill.attempts > 0 ? Math.round((skill.correct / skill.attempts) * 100) : 0,
      lastPracticed: skill.lastPracticed,
    };
  });
}

export function getWorldProgress(progress: UserProgress, worldId: string) {
  const worldChallenges = allChallenges.filter(c => c.worldId === worldId);
  let completed = 0;
  let totalStars = 0;
  let maxStars = 0;

  for (const challenge of worldChallenges) {
    const cp = progress.completedChallenges[challenge.id];
    if (cp?.completed) {
      completed++;
      totalStars += cp.stars;
    }
    maxStars += 3;
  }

  return {
    worldId,
    completed,
    total: worldChallenges.length,
    stars: totalStars,
    maxStars,
    percent: worldChallenges.length > 0 ? Math.round((completed / worldChallenges.length) * 100) : 0,
    starPercent: maxStars > 0 ? Math.round((totalStars / maxStars) * 100) : 0,
  };
}

import { worlds } from '../../data/code-challenges';