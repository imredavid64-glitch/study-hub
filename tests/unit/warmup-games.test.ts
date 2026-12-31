import { describe, expect, it } from 'vitest';
import {
  ARITH_RANGES,
  ARITH_TOTAL,
  FOCUS_TRIALS,
  JUMBLE_WORDS,
  READING_PASSAGES,
  arithmeticTier,
  checkJumble,
  emptyWarmupData,
  generateArithmeticSet,
  generateFocusTrials,
  generateJumbleSet,
  generateMemorySet,
  gradeLabel,
  jumbleWord,
  makeMemoryAddition,
  mulberry32,
  normalizeWarmupData,
  parseNumberAnswer,
  recordFocus,
  recordGame,
  scoreArithmetic,
  scoreFocus,
  scoreRounds,
  speedBonus,
  wordsPerMinute,
  type ArithResult,
} from '../../src/features/warmup/games';
import {
  STICKY_H,
  STICKY_MAX_NOTES,
  STICKY_W,
  addSticky,
  bringToFront,
  clampPosition,
  moveSticky,
  nextColor,
  normalizeStickies,
  removeSticky,
  setStickyColor,
  setStickyText,
} from '../../src/features/warmup/stickies';

describe('seeded rng', () => {
  it('is deterministic per seed and stays in [0, 1)', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const seqA = Array.from({ length: 50 }, a);
    expect(seqA).toEqual(Array.from({ length: 50 }, b));
    expect(seqA.every(n => n >= 0 && n < 1)).toBe(true);
    expect(Array.from({ length: 5 }, mulberry32(43))).not.toEqual(seqA.slice(0, 5));
  });
});

describe('arithmetic generation', () => {
  it('produces 20 problems and is deterministic with a seeded RNG', () => {
    const a = generateArithmeticSet(mulberry32(7));
    expect(a).toHaveLength(ARITH_TOTAL);
    expect(a).toEqual(generateArithmeticSet(mulberry32(7)));
    expect(a).not.toEqual(generateArithmeticSet(mulberry32(8)));
  });

  it('ramps difficulty 1-10 -> 10-100 -> 50-100', () => {
    expect(arithmeticTier(0)).toBe(0);
    expect(arithmeticTier(6)).toBe(0);
    expect(arithmeticTier(7)).toBe(1);
    expect(arithmeticTier(13)).toBe(1);
    expect(arithmeticTier(14)).toBe(2);
    expect(arithmeticTier(19)).toBe(2);
    for (const seed of [1, 2, 3, 4, 5]) {
      generateArithmeticSet(mulberry32(seed)).forEach((p, i) => {
        const [lo, hi] = ARITH_RANGES[arithmeticTier(i)];
        expect(p.tier).toBe(arithmeticTier(i));
        for (const n of [p.a, p.b]) {
          expect(n).toBeGreaterThanOrEqual(lo);
          expect(n).toBeLessThanOrEqual(hi);
        }
      });
    }
  });

  it('computes correct answers and never goes negative', () => {
    for (const seed of [11, 12, 13, 14]) {
      for (const p of generateArithmeticSet(mulberry32(seed))) {
        const expected = p.op === '+' ? p.a + p.b : p.op === '-' ? p.a - p.b : p.a * p.b;
        expect(p.answer).toBe(expected);
        expect(p.answer).toBeGreaterThanOrEqual(0);
        if (p.tier > 0) expect(p.op).not.toBe('×');
      }
    }
  });

  it('parses answer input leniently but rejects junk', () => {
    expect(parseNumberAnswer(' 42 ')).toBe(42);
    expect(parseNumberAnswer('')).toBeNull();
    expect(parseNumberAnswer('4x')).toBeNull();
    expect(parseNumberAnswer('1.5')).toBeNull();
  });
});

describe('scoring', () => {
  it('speed bonus is 10 when instant and 0 at 6s or slower', () => {
    expect(speedBonus(0)).toBe(10);
    expect(speedBonus(3000)).toBe(5);
    expect(speedBonus(6000)).toBe(0);
    expect(speedBonus(60000)).toBe(0);
  });

  it('scores arithmetic by accuracy over the full set, harder tiers worth more', () => {
    const results: ArithResult[] = [
      { tier: 0, correct: true, ms: 0 },
      { tier: 2, correct: true, ms: 0 },
      { tier: 1, correct: false, ms: 1000 },
    ];
    const s = scoreArithmetic(results, 4);
    expect(s.correct).toBe(2);
    expect(s.total).toBe(4);
    expect(s.accuracy).toBe(50);
    expect(s.score).toBe(20 + 30);
    expect(scoreArithmetic([], 20)).toMatchObject({ score: 0, accuracy: 0, avgMs: 0, correct: 0 });
  });

  it('faster answers score higher than slower ones', () => {
    const fast = scoreArithmetic([{ tier: 1, correct: true, ms: 1000 }], 1);
    const slow = scoreArithmetic([{ tier: 1, correct: true, ms: 5500 }], 1);
    expect(fast.score).toBeGreaterThan(slow.score);
    expect(fast.avgMs).toBe(1000);
  });

  it('scores generic rounds and grades accuracy', () => {
    const s = scoreRounds(
      [
        { correct: true, ms: 0 },
        { correct: false, ms: 500 },
      ],
      4,
    );
    expect(s).toMatchObject({ correct: 1, total: 4, accuracy: 25, score: 30 });
    expect(gradeLabel(90)).toBe('Outstanding!');
    expect(gradeLabel(65)).toBe('Good effort!');
    expect(gradeLabel(45)).toBe('Keep practicing!');
    expect(gradeLabel(10)).toBe('Try again!');
  });
});

describe('memory addition', () => {
  it('adds more, larger numbers over rounds and the answer is the sum', () => {
    const rng = mulberry32(3);
    const first = makeMemoryAddition(0, rng);
    const last = makeMemoryAddition(4, rng);
    expect(first.numbers).toHaveLength(3);
    expect(last.numbers.length).toBeGreaterThan(first.numbers.length);
    expect(last.showMs).toBeLessThan(first.showMs);
    expect(first.answer).toBe(first.numbers.reduce((a, b) => a + b, 0));
    expect(first.numbers.every(n => n >= 1 && n <= 9)).toBe(true);
    expect(generateMemorySet(mulberry32(5))).toEqual(generateMemorySet(mulberry32(5)));
  });
});

describe('word jumble', () => {
  it('never returns the original word when avoidable, across every bank word and many seeds', () => {
    for (const { word } of JUMBLE_WORDS) {
      for (let seed = 0; seed < 40; seed++) {
        const j = jumbleWord(word, mulberry32(seed));
        expect(j).not.toBe(word);
        expect([...j].sort().join('')).toBe([...word].sort().join(''));
      }
    }
  });

  it('cannot avoid the original for single-letter words, and does not hang', () => {
    expect(jumbleWord('AAA', mulberry32(1))).toBe('AAA');
    expect(jumbleWord('A', mulberry32(1))).toBe('A');
  });

  it('still avoids the original with a stuck RNG', () => {
    expect(jumbleWord('FOCUS', () => 0)).not.toBe('FOCUS');
    expect(jumbleWord('FOCUS', () => 0.999999)).not.toBe('FOCUS');
  });

  it('is deterministic with a seeded RNG and picks distinct words', () => {
    const a = generateJumbleSet(mulberry32(9), 8);
    expect(a).toEqual(generateJumbleSet(mulberry32(9), 8));
    expect(new Set(a.map(r => r.word)).size).toBe(8);
    a.forEach(r => expect(r.scrambled).not.toBe(r.word));
  });

  it('checks guesses ignoring case and punctuation', () => {
    expect(checkJumble('FOCUS', ' focus ')).toBe(true);
    expect(checkJumble('FOCUS', 'focu')).toBe(false);
    expect(checkJumble('FOCUS', '')).toBe(false);
  });
});

describe('voice reading helpers', () => {
  it('computes words per minute', () => {
    expect(wordsPerMinute('one two three four five six', 3000)).toBe(120);
    expect(wordsPerMinute('hello', 0)).toBe(0);
    expect(READING_PASSAGES.length).toBeGreaterThan(2);
  });
});

describe('focus check', () => {
  it('generates a shuffled, deterministic trial list with targets and jittered gaps', () => {
    const t = generateFocusTrials(mulberry32(21));
    expect(t).toHaveLength(FOCUS_TRIALS);
    expect(t).toEqual(generateFocusTrials(mulberry32(21)));
    const targets = t.filter(x => x.isTarget);
    expect(targets.length).toBeGreaterThanOrEqual(4);
    expect(targets.length).toBeLessThan(FOCUS_TRIALS);
    expect(new Set(targets.map(x => x.symbol)).size).toBe(1);
    t.forEach(x => {
      expect(x.gapMs).toBeGreaterThanOrEqual(500);
      expect(x.gapMs).toBeLessThanOrEqual(1400);
    });
  });

  it('scores hits, penalises false alarms, and clamps to 0-100', () => {
    const trials = [
      { isTarget: true, responded: true, rtMs: 300 },
      { isTarget: true, responded: true, rtMs: 500 },
      { isTarget: true, responded: false, rtMs: null },
      { isTarget: false, responded: true, rtMs: null },
      { isTarget: false, responded: false, rtMs: null },
    ];
    const s = scoreFocus(trials, 1);
    expect(s).toMatchObject({ hits: 2, targets: 3, falseAlarms: 2, avgMs: 400 });
    expect(s.score).toBe(Math.round((2 / 3) * 100 - 20));
    expect(scoreFocus([{ isTarget: false, responded: true, rtMs: null }], 5).score).toBe(0);
    expect(scoreFocus([], 0).score).toBe(0);
    expect(scoreFocus([{ isTarget: true, responded: true, rtMs: 200 }], 0).score).toBe(100);
  });
});

describe('persisted warmup data', () => {
  it('tolerates missing and corrupt data', () => {
    expect(normalizeWarmupData(undefined)).toEqual(emptyWarmupData());
    expect(normalizeWarmupData('nope')).toEqual(emptyWarmupData());
    const d = normalizeWarmupData({
      plays: 'x',
      best: { arithmetic: { score: 50, accuracy: 900 }, memory: 'bad', bogus: { score: 1 } },
      focus: [null, { score: 70, selfRating: 9, at: 5 }, 'junk'],
    });
    expect(d.plays).toBe(0);
    expect(d.best.arithmetic).toMatchObject({ score: 50, accuracy: 100 });
    expect(d.best.memory).toBeUndefined();
    expect(Object.keys(d.best)).toEqual(['arithmetic']);
    expect(d.focus).toHaveLength(1);
    expect(d.focus[0]).toMatchObject({ score: 70, selfRating: null, at: 5 });
  });

  it('keeps only the best score and counts plays', () => {
    const sum = { score: 100, accuracy: 80, avgMs: 2000, correct: 16, total: 20 };
    const first = recordGame(emptyWarmupData(), 'arithmetic', sum, 1);
    expect(first.isBest).toBe(true);
    const worse = recordGame(first.data, 'arithmetic', { ...sum, score: 90 }, 2);
    expect(worse.isBest).toBe(false);
    expect(worse.data.best.arithmetic?.score).toBe(100);
    expect(worse.data.plays).toBe(2);
    const better = recordGame(worse.data, 'arithmetic', { ...sum, score: 120 }, 3);
    expect(better.data.best.arithmetic).toMatchObject({ score: 120, at: 3 });
  });

  it('caps focus history', () => {
    let d = emptyWarmupData();
    for (let i = 0; i < 40; i++) d = recordFocus(d, { at: i, score: 50, hits: 1, targets: 2, falseAlarms: 0, avgMs: 300, selfRating: null });
    expect(d.focus).toHaveLength(30);
    expect(d.focus[29].at).toBe(39);
  });
});

describe('sticky notes model', () => {
  const bounds = { width: 600, height: 400 };

  it('adds notes with staggered positions, rising z and a cap', () => {
    let list = addSticky([], { bounds, id: 'a', now: 1 });
    list = addSticky(list, { bounds, id: 'b', color: 'pink', now: 2 });
    expect(list.map(n => n.id)).toEqual(['a', 'b']);
    expect(list[1].color).toBe('pink');
    expect(list[1].z).toBeGreaterThan(list[0].z);
    expect(list[1].x).toBeGreaterThan(list[0].x);
    let full = list;
    for (let i = 0; i < STICKY_MAX_NOTES + 5; i++) full = addSticky(full, { bounds });
    expect(full).toHaveLength(STICKY_MAX_NOTES);
  });

  it('clamps positions to the board, even a board narrower than a note', () => {
    expect(clampPosition(-50, -50, bounds)).toEqual({ x: 0, y: 0 });
    expect(clampPosition(9999, 9999, bounds)).toEqual({ x: 600 - STICKY_W, y: 400 - STICKY_H });
    expect(clampPosition(50, 50, { width: 100, height: 100 })).toEqual({ x: 0, y: 0 });
  });

  it('moves, edits, recolours, raises and removes without mutating the input', () => {
    const base = addSticky(addSticky([], { bounds, id: 'a' }), { bounds, id: 'b' });
    const snapshot = JSON.stringify(base);
    const moved = moveSticky(base, 'a', 5000, 20, bounds);
    expect(moved[0]).toMatchObject({ x: 600 - STICKY_W, y: 20 });
    expect(setStickyText(base, 'a', 'hi')[0].text).toBe('hi');
    expect(setStickyText(base, 'a', 'x'.repeat(9999))[0].text.length).toBeLessThan(9999);
    expect(setStickyColor(base, 'b', 'blue')[1].color).toBe('blue');
    const raised = bringToFront(base, 'a');
    expect(raised[0].z).toBeGreaterThan(raised[1].z);
    expect(removeSticky(base, 'a').map(n => n.id)).toEqual(['b']);
    expect(JSON.stringify(base)).toBe(snapshot);
    expect(moveSticky(base, 'missing', 1, 1, bounds)).toEqual(base);
  });

  it('cycles colours', () => {
    expect(nextColor('yellow')).toBe('pink');
    expect(nextColor('purple')).toBe('yellow');
  });

  it('normalizes corrupt storage', () => {
    expect(normalizeStickies(undefined)).toEqual([]);
    expect(normalizeStickies({ notes: 'bad' })).toEqual([]);
    const out = normalizeStickies({
      notes: [null, 5, { id: 'a', text: 'ok', color: 'neon', x: -3, y: 'q', z: 2 }, { id: 'a', text: 'dup' }, { text: 7 }],
    });
    expect(out).toHaveLength(3);
    expect(out[0]).toMatchObject({ id: 'a', text: 'ok', color: 'yellow', x: 0, y: 0, z: 2 });
    expect(new Set(out.map(n => n.id)).size).toBe(3);
    expect(out[2].text).toBe('');
    expect(normalizeStickies([{ id: 'z', text: 'legacy array' }])[0].text).toBe('legacy array');
  });
});
