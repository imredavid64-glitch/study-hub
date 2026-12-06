/**
 * Pure arcade engine functions for scoring, simulated opponents, gold quest RNG,
 * match board layout, and classroom multiplayer state machine.
 */
import { StudySet } from '../../core/library.js';

export interface ScoreParams {
  correct: boolean;
  timeRemaining: number;
  maxTime: number;
  streak: number;
  difficultyMultiplier?: number;
}

/** Calculates points for Speed Quiz based on speed and streak */
export function calculateSpeedQuizScore(params: ScoreParams): { points: number; timeBonus: number; streakBonus: number } {
  if (!params.correct) return { points: 0, timeBonus: 0, streakBonus: 0 };
  const basePoints = 100;
  const timeRatio = Math.max(0, Math.min(1, params.timeRemaining / params.maxTime));
  const timeBonus = Math.round(timeRatio * 50);
  const streakBonus = Math.min(params.streak * 25, 200);
  const mult = params.difficultyMultiplier ?? 1;
  const points = Math.round((basePoints + timeBonus + streakBonus) * mult);
  return { points, timeBonus, streakBonus };
}

export interface SimulatedOpponent {
  id: string;
  name: string;
  avatar: string;
  score: number;
  streak: number;
  accuracy: number; // 0 to 1
  speedMs: number; // average response time in ms
  gold?: number; // for Gold Quest
}

export function createSimulatedOpponents(): SimulatedOpponent[] {
  return [
    { id: 'opp_1', name: 'Alex AI', avatar: '🤖', score: 0, streak: 0, accuracy: 0.85, speedMs: 2500 },
    { id: 'opp_2', name: 'Blaze Bot', avatar: '🔥', score: 0, streak: 0, accuracy: 0.75, speedMs: 3200 },
    { id: 'opp_3', name: 'Cerebro', avatar: '🧠', score: 0, streak: 0, accuracy: 0.90, speedMs: 2000 },
  ];
}

export function simulateOpponentAnswer(opponent: SimulatedOpponent, isCorrectItem: boolean): { correct: boolean; timeMs: number; points: number } {
  const correct = Math.random() < opponent.accuracy && isCorrectItem;
  const timeMs = Math.round(opponent.speedMs * (0.8 + Math.random() * 0.4));
  const points = correct ? 100 + Math.max(0, Math.round((5000 - timeMs) / 50)) : 0;
  return { correct, timeMs, points };
}

/** Seeded PRNG for testable Gold Quest chests - uses splitmix32 for good distribution */
export function seededRandom(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x9e3779b9) | 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 15), 0x85ebca6b);
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
    z ^= z >>> 16;
    return (z >>> 0) / 4294967296;
  };
}

export type ChestOutcomeType = 'gold' | 'bonus' | 'swap' | 'bad_luck';

export interface ChestOutcome {
  type: ChestOutcomeType;
  value: number;
  message: string;
}

export function openChest(seed: number): ChestOutcome {
  const rng = seededRandom(seed);
  const roll = rng();
  const next = rng();
  if (roll < 0.45) {
    const gold = Math.floor(next * 300) + 100;
    return { type: 'gold', value: gold, message: `Found a chest with +${gold} gold!` };
  } else if (roll < 0.70) {
    const bonus = Math.floor(next * 500) + 300;
    return { type: 'bonus', value: bonus, message: `Jackpot! Bonus +${bonus} gold!` };
  } else if (roll < 0.88) {
    const swap = Math.floor(next * 150) + 50;
    return { type: 'swap', value: swap, message: `Swap! Stole ${swap} gold from an opponent!` };
  } else {
    const loss = Math.floor(next * 200) + 50;
    return { type: 'bad_luck', value: -loss, message: `Trap! Lost ${loss} gold!` };
  }
}

export interface MatchTile {
  id: string;
  itemId: string;
  text: string;
  type: 'prompt' | 'answer';
  matched: boolean;
}

export function generateMatchGrid(set: StudySet, maxPairs = 6): MatchTile[] {
  const items = set.items.slice(0, maxPairs);
  const tiles: MatchTile[] = [];
  for (const item of items) {
    tiles.push({
      id: `p_${item.id}`,
      itemId: item.id,
      text: item.prompt,
      type: 'prompt',
      matched: false,
    });
    tiles.push({
      id: `a_${item.id}`,
      itemId: item.id,
      text: item.answer,
      type: 'answer',
      matched: false,
    });
  }
  // Shuffle
  return tiles.sort(() => Math.random() - 0.5);
}

/** Classroom multiplayer state machine protocol */
export type ClassroomPhase = 'lobby' | 'question' | 'results' | 'podium';

export interface ClassroomPlayer {
  id: string;
  name: string;
  score: number;
  streak: number;
  isHost: boolean;
  ready: boolean;
  lastAnswerCorrect?: boolean;
}

export interface ClassroomState {
  roomCode: string;
  hostId: string;
  phase: ClassroomPhase;
  currentIndex: number;
  players: ClassroomPlayer[];
  questionStartTime: number;
  timePerQuestion: number;
}

export function classroomReducer(state: ClassroomState, action: { type: string; payload?: any }): ClassroomState {
  switch (action.type) {
    case 'JOIN_ROOM': {
      const player: ClassroomPlayer = action.payload;
      if (state.players.some(p => p.id === player.id)) return state;
      return { ...state, players: [...state.players, player] };
    }
    case 'LEAVE_ROOM': {
      const playerId = action.payload;
      const players = state.players.filter(p => p.id !== playerId);
      return { ...state, players };
    }
    case 'START_GAME': {
      return { ...state, phase: 'question', currentIndex: 0, questionStartTime: Date.now() };
    }
    case 'SUBMIT_ANSWER': {
      const { playerId, correct, timeSpent } = action.payload;
      const players = state.players.map(p => {
        if (p.id !== playerId) return p;
        const pts = correct ? Math.max(50, 200 - Math.floor(timeSpent * 20)) : 0;
        const streak = correct ? p.streak + 1 : 0;
        return { ...p, score: p.score + pts, streak, lastAnswerCorrect: correct };
      });
      return { ...state, players };
    }
    case 'NEXT_QUESTION': {
      return { ...state, phase: 'question', currentIndex: state.currentIndex + 1, questionStartTime: Date.now() };
    }
    case 'SHOW_RESULTS': {
      return { ...state, phase: 'results' };
    }
    case 'SHOW_PODIUM': {
      return { ...state, phase: 'podium' };
    }
    default:
      return state;
  }
}
