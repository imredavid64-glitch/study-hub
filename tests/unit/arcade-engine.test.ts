import { describe, it, expect, beforeEach } from 'vitest';
import {
  calculateSpeedQuizScore,
  createSimulatedOpponents,
  simulateOpponentAnswer,
  seededRandom,
  openChest,
  generateMatchGrid,
  classroomReducer,
  type ClassroomState,
  type ClassroomPlayer,
  type ChestOutcome,
  type SimulatedOpponent,
} from '../../src/features/arcade/engine.js';
import { newItem, type StudySet, type StudyItem } from '../../src/core/library.js';
import { gradeTyped } from '../../src/core/util.js';

// Helper to create a test set
function makeSet(n = 8): StudySet {
  return {
    id: 'test-set',
    title: 'Test Set',
    type: 'facts',
    items: Array.from({ length: n }, (_, i) => newItem({ prompt: `Q${i}`, answer: `A${i}` })),
    source: 'manual',
    createdAt: 0,
    updatedAt: 0,
  };
}

describe('arcade engine', () => {
  describe('calculateSpeedQuizScore', () => {
    it('returns 0 for incorrect answers', () => {
      const result = calculateSpeedQuizScore({ correct: false, timeRemaining: 10, maxTime: 15, streak: 3 });
      expect(result.points).toBe(0);
      expect(result.timeBonus).toBe(0);
      expect(result.streakBonus).toBe(0);
    });

    it('calculates base + time + streak bonuses correctly', () => {
      const result = calculateSpeedQuizScore({ correct: true, timeRemaining: 15, maxTime: 15, streak: 0 });
      expect(result.points).toBe(150); // 100 + 50 + 0
      expect(result.timeBonus).toBe(50);
      expect(result.streakBonus).toBe(0);
    });

    it('time bonus scales with remaining time', () => {
      const full = calculateSpeedQuizScore({ correct: true, timeRemaining: 10, maxTime: 10, streak: 0 });
      const half = calculateSpeedQuizScore({ correct: true, timeRemaining: 5, maxTime: 10, streak: 0 });
      const zero = calculateSpeedQuizScore({ correct: true, timeRemaining: 0, maxTime: 10, streak: 0 });

      expect(full.timeBonus).toBe(50);
      expect(half.timeBonus).toBe(25);
      expect(zero.timeBonus).toBe(0);
    });

    it('streak bonus caps at 200', () => {
      const low = calculateSpeedQuizScore({ correct: true, timeRemaining: 10, maxTime: 10, streak: 2 });
      const high = calculateSpeedQuizScore({ correct: true, timeRemaining: 10, maxTime: 10, streak: 10 });

      expect(low.streakBonus).toBe(50);
      expect(high.streakBonus).toBe(200); // capped
    });

    it('applies difficulty multiplier', () => {
      const normal = calculateSpeedQuizScore({ correct: true, timeRemaining: 10, maxTime: 10, streak: 0, difficultyMultiplier: 1 });
      const double = calculateSpeedQuizScore({ correct: true, timeRemaining: 10, maxTime: 10, streak: 0, difficultyMultiplier: 2 });

      expect(double.points).toBe(normal.points * 2);
    });
  });

  describe('simulated opponents', () => {
    it('creates three opponents with different stats', () => {
      const opps = createSimulatedOpponents();
      expect(opps).toHaveLength(3);
      expect(opps[0].name).toBe('Alex AI');
      expect(opps[1].name).toBe('Blaze Bot');
      expect(opps[2].name).toBe('Cerebro');
      expect(opps[0].accuracy).toBe(0.85);
      expect(opps[1].accuracy).toBe(0.75);
      expect(opps[2].accuracy).toBe(0.90);
    });

    it('simulateOpponentAnswer returns correct structure', () => {
      const opps = createSimulatedOpponents();
      const result = simulateOpponentAnswer(opps[0], true);
      expect(result).toHaveProperty('correct');
      expect(result).toHaveProperty('timeMs');
      expect(result).toHaveProperty('points');
      expect(typeof result.correct).toBe('boolean');
      expect(typeof result.timeMs).toBe('number');
      expect(typeof result.points).toBe('number');
    });

    it('awards 0 points for incorrect simulated answers', () => {
      const opps = createSimulatedOpponents();
      const result = simulateOpponentAnswer(opps[0], false);
      expect(result.correct).toBe(false);
      expect(result.points).toBe(0);
    });
  });

  describe('seededRandom', () => {
    it('produces deterministic sequence for same seed', () => {
      const rng1 = seededRandom(42);
      const rng2 = seededRandom(42);

      for (let i = 0; i < 100; i++) {
        expect(rng1()).toBe(rng2());
      }
    });

    it('produces different sequences for different seeds', () => {
      const rng1 = seededRandom(1);
      const rng2 = seededRandom(2);

      let different = false;
      for (let i = 0; i < 10; i++) {
        if (rng1() !== rng2()) { different = true; break; }
      }
      expect(different).toBe(true);
    });

    it('returns values in [0, 1)', () => {
      const rng = seededRandom(123);
      for (let i = 0; i < 1000; i++) {
        const v = rng();
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(1);
      }
    });
  });

  describe('openChest', () => {
    it('returns valid chest outcome structure', () => {
      const outcome = openChest(1);
      expect(outcome).toHaveProperty('type');
      expect(outcome).toHaveProperty('value');
      expect(outcome).toHaveProperty('message');
      expect(['gold', 'bonus', 'swap', 'bad_luck']).toContain(outcome.type);
      expect(typeof outcome.value).toBe('number');
      expect(typeof outcome.message).toBe('string');
    });

    it('is deterministic with same seed', () => {
      const o1 = openChest(999);
      const o2 = openChest(999);
      expect(o1.type).toBe(o2.type);
      expect(o1.value).toBe(o2.value);
      expect(o1.message).toBe(o2.message);
    });

    it('gold gives positive value 100-399', () => {
      let foundGold = false;
      for (let seed = 0; seed < 1000; seed++) {
        const o = openChest(seed);
        if (o.type === 'gold') {
          foundGold = true;
          expect(o.value).toBeGreaterThanOrEqual(100);
          expect(o.value).toBeLessThanOrEqual(399);
        }
      }
      expect(foundGold).toBe(true);
    });

    it('bonus gives higher positive value 300-799', () => {
      let foundBonus = false;
      for (let seed = 0; seed < 1000; seed++) {
        const o = openChest(seed);
        if (o.type === 'bonus') {
          foundBonus = true;
          expect(o.value).toBeGreaterThanOrEqual(300);
          expect(o.value).toBeLessThanOrEqual(799);
        }
      }
      expect(foundBonus).toBe(true);
    });

    it('swap gives positive value 50-199', () => {
      let foundSwap = false;
      for (let seed = 0; seed < 1000; seed++) {
        const o = openChest(seed);
        if (o.type === 'swap') {
          foundSwap = true;
          expect(o.value).toBeGreaterThanOrEqual(50);
          expect(o.value).toBeLessThanOrEqual(199);
        }
      }
      expect(foundSwap).toBe(true);
    });

    it('bad_luck gives negative value -249 to -50', () => {
      let foundBad = false;
      for (let seed = 0; seed < 1000; seed++) {
        const o = openChest(seed);
        if (o.type === 'bad_luck') {
          foundBad = true;
          expect(o.value).toBeLessThanOrEqual(-50);
          expect(o.value).toBeGreaterThanOrEqual(-249);
        }
      }
      expect(foundBad).toBe(true);
    });

    it('distribution roughly matches expected probabilities over many trials', () => {
      const counts = { gold: 0, bonus: 0, swap: 0, bad_luck: 0 };
      const trials = 10000;

      for (let i = 0; i < trials; i++) {
        counts[openChest(i).type]++;
      }

      // Allow generous margin for statistical variation
      expect(counts.gold / trials).toBeCloseTo(0.45, 1);
      expect(counts.bonus / trials).toBeCloseTo(0.25, 1);
      expect(counts.swap / trials).toBeCloseTo(0.18, 1);
      expect(counts.bad_luck / trials).toBeCloseTo(0.12, 1);
    });
  });

  describe('generateMatchGrid', () => {
    it('creates prompt/answer pairs for each item', () => {
      const set = makeSet(4);
      const grid = generateMatchGrid(set, 4);

      expect(grid).toHaveLength(8); // 4 items × 2
      const prompts = grid.filter(t => t.type === 'prompt');
      const answers = grid.filter(t => t.type === 'answer');
      expect(prompts).toHaveLength(4);
      expect(answers).toHaveLength(4);
    });

    it('matches itemId between prompt and answer', () => {
      const set = makeSet(3);
      const grid = generateMatchGrid(set, 3);

      for (const item of set.items) {
        const p = grid.find(t => t.type === 'prompt' && t.itemId === item.id);
        const a = grid.find(t => t.type === 'answer' && t.itemId === item.id);
        expect(p).toBeDefined();
        expect(a).toBeDefined();
        expect(p!.text).toBe(item.prompt);
        expect(a!.text).toBe(item.answer);
      }
    });

    it('respects maxPairs limit', () => {
      const set = makeSet(10);
      const grid = generateMatchGrid(set, 3);
      expect(grid).toHaveLength(6); // 3 pairs × 2
    });

    it('all tiles start unmatched', () => {
      const set = makeSet(3);
      const grid = generateMatchGrid(set, 3);
      expect(grid.every(t => t.matched === false)).toBe(true);
    });

    it('tiles have unique ids', () => {
      const set = makeSet(4);
      const grid = generateMatchGrid(set, 4);
      const ids = grid.map(t => t.id);
      expect(new Set(ids).size).toBe(ids.length);
    });
  });

  describe('classroomReducer', () => {
    const initialState: ClassroomState = {
      roomCode: 'ABC123',
      hostId: 'host1',
      phase: 'lobby',
      currentIndex: 0,
      players: [
        { id: 'host1', name: 'Host', score: 0, streak: 0, isHost: true, ready: true, lastAnswerCorrect: false },
        { id: 'player2', name: 'Player 2', score: 0, streak: 0, isHost: false, ready: true, lastAnswerCorrect: false },
      ],
      questionStartTime: 0,
      timePerQuestion: 20,
    };

    it('JOIN_ROOM adds player', () => {
      const newPlayer: ClassroomPlayer = {
        id: 'player3', name: 'Player 3', score: 0, streak: 0, isHost: false, ready: true, lastAnswerCorrect: false
      };
      const next = classroomReducer(initialState, { type: 'JOIN_ROOM', payload: newPlayer });
      expect(next.players).toHaveLength(3);
      expect(next.players.find(p => p.id === 'player3')).toBeDefined();
    });

    it('JOIN_ROOM does not duplicate existing player', () => {
      const next = classroomReducer(initialState, { type: 'JOIN_ROOM', payload: initialState.players[0] });
      expect(next.players).toHaveLength(2);
    });

    it('LEAVE_ROOM removes player', () => {
      const next = classroomReducer(initialState, { type: 'LEAVE_ROOM', payload: 'player2' });
      expect(next.players).toHaveLength(1);
      expect(next.players.find(p => p.id === 'player2')).toBeUndefined();
    });

    it('START_GAME transitions to question phase', () => {
      const next = classroomReducer(initialState, { type: 'START_GAME' });
      expect(next.phase).toBe('question');
      expect(next.currentIndex).toBe(0);
      expect(next.questionStartTime).toBeGreaterThan(0);
    });

    it('SUBMIT_ANSWER awards points for correct answer', () => {
      let state = { ...initialState, phase: 'question' as const };
      state = classroomReducer(state, { type: 'SUBMIT_ANSWER', payload: { playerId: 'player2', correct: true, timeSpent: 5 } });
      const player = state.players.find(p => p.id === 'player2')!;
      expect(player.score).toBeGreaterThan(0);
      expect(player.streak).toBe(1);
      expect(player.lastAnswerCorrect).toBe(true);
    });

    it('SUBMIT_ANSWER resets streak on wrong answer', () => {
      let state = { ...initialState, phase: 'question' as const };
      // First correct
      state = classroomReducer(state, { type: 'SUBMIT_ANSWER', payload: { playerId: 'player2', correct: true, timeSpent: 5 } });
      // Then wrong
      state = classroomReducer(state, { type: 'SUBMIT_ANSWER', payload: { playerId: 'player2', correct: false, timeSpent: 10 } });
      const player = state.players.find(p => p.id === 'player2')!;
      expect(player.streak).toBe(0);
      expect(player.lastAnswerCorrect).toBe(false);
    });

    it('NEXT_QUESTION increments index and resets timer', () => {
      let state = { ...initialState, phase: 'question' as const, currentIndex: 0, questionStartTime: 1000 };
      state = classroomReducer(state, { type: 'NEXT_QUESTION' });
      expect(state.currentIndex).toBe(1);
      expect(state.phase).toBe('question');
      expect(state.questionStartTime).toBeGreaterThan(1000);
    });

    it('SHOW_RESULTS transitions to results phase', () => {
      let state = { ...initialState, phase: 'question' as const };
      state = classroomReducer(state, { type: 'SHOW_RESULTS' });
      expect(state.phase).toBe('results');
    });

    it('SHOW_PODIUM transitions to podium phase', () => {
      let state = { ...initialState, phase: 'results' as const };
      state = classroomReducer(state, { type: 'SHOW_PODIUM' });
      expect(state.phase).toBe('podium');
    });

    it('unknown action returns state unchanged', () => {
      const next = classroomReducer(initialState, { type: 'UNKNOWN_ACTION' });
      expect(next).toBe(initialState);
    });
  });

  describe('gradeTyped (from util)', () => {
    it('handles exact matches case-insensitively', () => {
      expect(gradeTyped('Canberra', 'canberra')).toBe('correct');
      expect(gradeTyped('PARIS', 'paris')).toBe('correct');
    });

    it('accepts alternative answers separated by /', () => {
      expect(gradeTyped('color / colour', 'colour')).toBe('correct');
      expect(gradeTyped('a / b / c', 'b')).toBe('correct');
    });

    it('tolerates small typos for longer words', () => {
      expect(gradeTyped('Canberra', 'canbera')).toBe('close');
      expect(gradeTyped('Wellington', 'wellingon')).toBe('close');
    });

    it('does not tolerate typos on short words', () => {
      expect(gradeTyped('cat', 'cut')).toBe('wrong');
      expect(gradeTyped('dog', 'dag')).toBe('wrong');
    });

    it('handles accented characters', () => {
      expect(gradeTyped('café', 'cafe')).toBe('correct');
      expect(gradeTyped('naïve', 'naive')).toBe('correct');
    });

    it('returns wrong for empty input', () => {
      expect(gradeTyped('anything', '')).toBe('wrong');
    });
  });
});
