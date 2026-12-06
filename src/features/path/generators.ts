/**
 * Procedural exercise generators (pure, seeded, tested).
 * Every generator takes a seeded RNG and returns a single Exercise.
 */
import { shuffle, uid } from '../../core/util.js';
import type { Exercise, VisualSpec } from './types.js';

// ---------- Seeded RNG (Mulberry32) ----------
export interface RNG {
  (): number;
  next(): number;
  int(max: number): number;
  pick<T>(arr: readonly T[]): T;
  shuffle<T>(arr: T[]): T[];
}

export function createRng(seed: number): RNG {
  let t = seed >>> 0;
  const next = () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 0x100000000;
  };
  const rng = Object.assign(next, {
    next,
    int(max: number) { return Math.floor(next() * max); },
    pick<T>(arr: readonly T[]) { return arr[rng.int(arr.length)]; },
    shuffle<T>(arr: T[]) { return shuffle(arr.slice()); },
  });
  return rng;
}

// ---------- Generator config ----------
export interface GeneratorOpts {
  difficulty: 1 | 2 | 3;
  skill: string;
  /** Seed = hash(courseId + lessonId + exerciseIndex + date) for reproducibility. */
  rng: RNG;
  /** Previous streak affects difficulty on practice screen. */
  streak?: number;
}

function applyStreakDifficulty(opts: GeneratorOpts): 1 | 2 | 3 {
  if (!opts.streak || opts.streak < 3) return opts.difficulty;
  const bump = Math.min(2, Math.floor(opts.streak / 5));
  return Math.min(3, opts.difficulty + bump) as 1 | 2 | 3;
}

// ---------- Linear equations: ax + b = c ----------
export function genLinearEquation(opts: GeneratorOpts): Exercise {
  const d = applyStreakDifficulty(opts);
  const { rng } = opts;
  let a: number, b: number, c: number, answer: number, explanation: string;

  if (d === 1) {
    // x + b = c
    a = 1;
    b = rng.int(19) + 1;
    answer = rng.int(19) + 1;
    c = a * answer + b;
    explanation = `Subtract ${b} from both sides: x = ${c} - ${b} = ${answer}`;
  } else if (d === 2) {
    // ax + b = c, a > 1
    a = rng.int(4) + 2;
    b = rng.int(19) + 1;
    answer = rng.int(19) + 1;
    c = a * answer + b;
    explanation = `Subtract ${b}: ${a}x = ${c - b}. Divide by ${a}: x = ${answer}`;
  } else {
    // ax + b = cx + d
    a = rng.int(4) + 2;
    c = rng.int(a) + 1;
    b = rng.int(19) + 1;
    const d_ = rng.int(19) + 1;
    answer = Math.round((d_ - b) / (a - c));
    c = a * answer + b;
    explanation = `Bring x terms together: ${a - c}x = ${d_ - b}. Divide: x = ${answer}`;
  }

  return {
    kind: 'numeric',
    id: uid('ex'),
    skill: opts.skill,
    prompt: `Solve for x: ${a}x ${b >= 0 ? '+' : '-'} ${Math.abs(b)} = ${c}`,
    answer,
    tolerance: 0,
    explanation,
    hint: 'Isolate x by doing the same thing to both sides.',
  };
}

// ---------- Fractions arithmetic ----------
export function genFractionArithmetic(opts: GeneratorOpts): Exercise {
  const d = applyStreakDifficulty(opts);
  const { rng } = opts;
  const ops = ['+', '-', '×', '÷'];
  const op = rng.pick(ops);

  // Generate fractions with denominators up to 12 (d=1), 20 (d=2), 24 (d=3)
  const maxDen = [12, 20, 24][d - 1];
  const n1 = rng.int(maxDen) + 1;
  const d1 = rng.int(maxDen) + 1;
  const n2 = rng.int(maxDen) + 1;
  const d2 = rng.int(maxDen) + 1;

  let num: number, den: number, explanation: string;

  if (op === '+') {
    num = n1 * d2 + n2 * d1;
    den = d1 * d2;
    explanation = `${n1}/${d1} + ${n2}/${d2} = ${n1 * d2}/${d1 * d2} + ${n2 * d1}/${d1 * d2} = ${num}/${den}`;
  } else if (op === '-') {
    num = n1 * d2 - n2 * d1;
    den = d1 * d2;
    explanation = `${n1}/${d1} - ${n2}/${d2} = ${n1 * d2}/${d1 * d2} - ${n2 * d1}/${d1 * d2} = ${num}/${den}`;
  } else if (op === '×') {
    num = n1 * n2;
    den = d1 * d2;
    explanation = `${n1}/${d1} × ${n2}/${d2} = ${num}/${den}`;
  } else {
    num = n1 * d2;
    den = d1 * n2;
    if (den < 0) { num = -num; den = -den; }
    explanation = `${n1}/${d1} ÷ ${n2}/${d2} = ${n1}/${d1} × ${d2}/${n2} = ${num}/${den}`;
  }

  const [sn, sd] = simplify(num, den);
  const isImproper = Math.abs(sn) >= sd;
  const whole = isImproper ? Math.floor(sn / sd) : 0;
  const rem = isImproper ? Math.abs(sn) % sd : Math.abs(sn);
  const answerText = isImproper && rem > 0 ? `${whole} ${rem}/${sd}` : isImproper ? String(whole) : `${sn}/${sd}`;

  return {
    kind: 'numeric',
    id: uid('ex'),
    skill: opts.skill,
    prompt: `Calculate: ${n1}/${d1} ${op} ${n2}/${d2}`,
    answer: sn / sd,
    tolerance: 1e-9,
    answerText,
    requireSimplest: true,
    explanation: `${explanation} = ${answerText}`,
    hint: 'Find a common denominator for + and −. For × multiply across. For ÷ flip the second fraction.',
  };
}

// ---------- Percentages ----------
export function genPercentage(opts: GeneratorOpts): Exercise {
  const d = applyStreakDifficulty(opts);
  const { rng } = opts;
  const types = ['of', 'what%_is', 'percent_of', 'increase', 'decrease'];
  const type = rng.pick(types.slice(0, d === 1 ? 3 : 5));

  let prompt: string, answer: number, explanation: string, answerText: string;

  if (type === 'of') {
    // What is p% of n?
    const p = rng.pick([5, 10, 15, 20, 25, 30, 40, 50, 75]);
    const n = rng.int(100) + 20;
    answer = Math.round(p * n / 100);
    prompt = `What is ${p}% of ${n}?`;
    explanation = `${p}% = ${p}/100. ${p}/100 × ${n} = ${answer}`;
    answerText = String(answer);
  } else if (type === 'what%_is') {
    // What % of n is m?
    const n = rng.int(100) + 20;
    const m = rng.int(n - 1) + 1;
    answer = Math.round(m * 100 / n);
    prompt = `What % of ${n} is ${m}?`;
    explanation = `${m}/${n} = ${m * 100 / n}%`;
    answerText = `${answer}%`;
  } else if (type === 'percent_of') {
    // n is p% of what?
    const p = rng.pick([10, 20, 25, 40, 50, 75]);
    const n = rng.pick([10, 20, 30, 40, 50, 60, 80, 100, 120, 150, 200]);
    answer = Math.round(n * 100 / p);
    prompt = `${n} is ${p}% of what number?`;
    explanation = `${n} = ${p}% × x. x = ${n} / (${p}/100) = ${answer}`;
    answerText = String(answer);
  } else if (type === 'increase') {
    // Increase n by p%
    const n = rng.int(80) + 20;
    const p = rng.pick([5, 10, 15, 20, 25, 30, 50]);
    answer = Math.round(n * (100 + p) / 100);
    prompt = `Increase ${n} by ${p}%`;
    explanation = `${n} × (1 + ${p}/100) = ${n} × ${(100 + p) / 100} = ${answer}`;
    answerText = String(answer);
  } else {
    // Decrease n by p%
    const n = rng.int(80) + 20;
    const p = rng.pick([5, 10, 15, 20, 25, 30]);
    answer = Math.round(n * (100 - p) / 100);
    prompt = `Decrease ${n} by ${p}%`;
    explanation = `${n} × (1 - ${p}/100) = ${n} × ${(100 - p) / 100} = ${answer}`;
    answerText = String(answer);
  }

  return {
    kind: 'numeric',
    id: uid('ex'),
    skill: opts.skill,
    prompt,
    answer,
    tolerance: 0,
    answerText,
    explanation,
    hint: 'Percent = per hundred. "Of" means multiply.',
  };
}

// ---------- Ratios ----------
export function genRatio(opts: GeneratorOpts): Exercise {
  const d = applyStreakDifficulty(opts);
  const { rng } = opts;
  const a = rng.int(8) + 1;
  const b = rng.int(8) + 1;
  const scale = rng.int(d === 1 ? 5 : 10) + 1;

  if (d === 1) {
    // Equivalent ratio: a:b = ? : b*scale
    const answer = a * scale;
    return {
      kind: 'typed',
      id: uid('ex'),
      skill: opts.skill,
      prompt: `Complete the ratio: ${a}:${b} = ?:${b * scale}`,
      answer: `${answer}:${b * scale}`,
      mode: 'ratio',
      explanation: `Multiply both parts by ${scale}: ${a}×${scale} : ${b}×${scale} = ${answer}:${b * scale}`,
      hint: 'Multiply or divide both sides by the same number.',
    };
  }

  // Word problem: "The ratio of A to B is a:b. If A = x, find B."
  const A = a * scale;
  const B = b * scale;
  const askA = rng.int(2) === 0;
  if (askA) {
    return {
      kind: 'numeric',
      id: uid('ex'),
      skill: opts.skill,
      prompt: `The ratio of A to B is ${a}:${b}. If B = ${B}, what is A?`,
      answer: A,
      tolerance: 0,
      explanation: `A:B = ${a}:${b}, so A = ${a}/${b} × B = ${a}/${b} × ${B} = ${A}`,
      hint: 'Set up the proportion A/B = a/b.',
    };
  } else {
    return {
      kind: 'numeric',
      id: uid('ex'),
      skill: opts.skill,
      prompt: `The ratio of A to B is ${a}:${b}. If A = ${A}, what is B?`,
      answer: B,
      tolerance: 0,
      explanation: `A:B = ${a}:${b}, so B = ${b}/${a} × A = ${b}/${a} × ${A} = ${B}`,
      hint: 'Set up the proportion A/B = a/b.',
    };
  }
}

// ---------- Area / Perimeter ----------
export function genAreaPerimeter(opts: GeneratorOpts): Exercise {
  const d = applyStreakDifficulty(opts);
  const { rng } = opts;
  const shapes = ['rectangle', 'triangle', 'circle'];
  const shape = rng.pick(shapes.slice(0, d === 1 ? 2 : 3));
  const isArea = rng.int(2) === 0;

  let prompt: string, answer: number, explanation: string, unit = 'cm';

  if (shape === 'rectangle') {
    const w = rng.int(10) + 2;
    const h = rng.int(10) + 2;
    if (isArea) {
      answer = w * h;
      prompt = `Area of a rectangle ${w} ${unit} by ${h} ${unit}?`;
      explanation = `Area = width × height = ${w} × ${h} = ${answer} ${unit}²`;
    } else {
      answer = 2 * (w + h);
      prompt = `Perimeter of a rectangle ${w} ${unit} by ${h} ${unit}?`;
      explanation = `Perimeter = 2 × (${w} + ${h}) = ${answer} ${unit}`;
    }
  } else if (shape === 'triangle') {
    const b = rng.int(10) + 2;
    const h = rng.int(10) + 2;
    if (isArea) {
      answer = (b * h) / 2;
      prompt = `Area of a triangle with base ${b} ${unit} and height ${h} ${unit}?`;
      explanation = `Area = ½ × base × height = ½ × ${b} × ${h} = ${answer} ${unit}²`;
    } else {
      const s1 = rng.int(10) + 2;
      const s2 = rng.int(10) + 2;
      answer = b + s1 + s2;
      prompt = `Perimeter of a triangle with sides ${b}, ${s1}, ${s2} ${unit}?`;
      explanation = `Perimeter = ${b} + ${s1} + ${s2} = ${answer} ${unit}`;
    }
  } else {
    const r = rng.int(8) + 1;
    if (isArea) {
      answer = Math.round(Math.PI * r * r * 100) / 100;
      prompt = `Area of a circle with radius ${r} ${unit}? (Use π ≈ 3.14)`;
      explanation = `Area = π × r² = 3.14 × ${r}² = ${answer} ${unit}²`;
    } else {
      answer = Math.round(2 * Math.PI * r * 100) / 100;
      prompt = `Circumference of a circle with radius ${r} ${unit}? (Use π ≈ 3.14)`;
      explanation = `Circumference = 2 × π × r = 2 × 3.14 × ${r} = ${answer} ${unit}`;
    }
  }

  return {
    kind: 'numeric',
    id: uid('ex'),
    skill: opts.skill,
    prompt,
    answer,
    tolerance: 0.01,
    unit: isArea ? `${unit}²` : unit,
    explanation,
    hint: isArea ? 'Area formulas: rectangle=w×h, triangle=½bh, circle=πr²' : 'Perimeter = sum of sides. Circle: 2πr.',
  };
}

// ---------- Order of operations ----------
export function genOrderOfOps(opts: GeneratorOpts): Exercise {
  const d = applyStreakDifficulty(opts);
  const { rng } = opts;
  const numTerms = d === 1 ? 3 : d === 2 ? 4 : 5;
  let expr = '';
  let expected = 0;

  // Build expression left-to-right and evaluate
  for (let i = 0; i < numTerms; i++) {
    const n = rng.int(10) + 1;
    if (i === 0) {
      expr = String(n);
      expected = n;
    } else {
      const ops = d === 1 ? ['+', '-'] : d === 2 ? ['+', '-', '×', '÷'] : ['+', '-', '×', '÷', '^'];
      const op = rng.pick(ops);
      expr += ` ${op} ${n}`;
      if (op === '+') expected += n;
      else if (op === '-') expected -= n;
      else if (op === '×') expected *= n;
      else if (op === '÷') expected = Math.round(expected / n * 100) / 100;
      else expected = Math.pow(expected, n);
    }
  }

  return {
    kind: 'numeric',
    id: uid('ex'),
    skill: opts.skill,
    prompt: `Evaluate: ${expr}`,
    answer: expected,
    tolerance: 0.01,
    explanation: `Follow PEMDAS/BODMAS: ${expr} = ${expected}`,
    hint: 'Parentheses, Exponents, Multiply/Divide (left to right), Add/Subtract (left to right).',
  };
}

// ---------- Multiple choice (generic, can wrap any numeric generator) ----------
export function genMcqFromNumeric(opts: GeneratorOpts, numericGen: (o: GeneratorOpts) => Exercise): Exercise {
  const numeric = numericGen(opts);
  // numericGen should return a NumericExercise, narrow the type
  const correct = (numeric as Exercise & { kind: 'numeric'; answer: number }).answer;
  const distractors: number[] = [];
  const rng = opts.rng;

  while (distractors.length < 3) {
    const delta = rng.pick([-5, -4, -3, -2, -1, 1, 2, 3, 4, 5]);
    const d = Math.round((correct + delta) * 100) / 100;
    if (d !== correct && !distractors.includes(d)) distractors.push(d);
  }

  const options = shuffle([String(correct), ...distractors.map(String)]);
  return {
    kind: 'mcq',
    id: uid('ex'),
    skill: opts.skill,
    prompt: numeric.prompt,
    choices: options,
    answer: options.indexOf(String(correct)),
    explanation: numeric.explanation,
    hint: numeric.hint,
  };
}

// ---------- Registry ----------
export const GENERATORS: Record<string, (opts: GeneratorOpts) => Exercise> = {
  'linear-equations': genLinearEquation,
  'fractions': genFractionArithmetic,
  'percentages': genPercentage,
  'ratios': genRatio,
  'area-perimeter': genAreaPerimeter,
  'order-of-ops': genOrderOfOps,
};

// ---------- Fraction helper ----------
function simplify(num: number, den: number): [number, number] {
  const g = gcd(Math.abs(num), Math.abs(den));
  return [num / g, den / g];
}
function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

// ---------- Brilliant-style predict exercises ----------
interface PredictGenOpts extends GeneratorOpts {
  visual: VisualSpec;
}

export function genPredictLinear(opts: PredictGenOpts): Exercise {
  const { rng } = opts;
  const m = rng.int(5) - 2; // -2..2
  const c = rng.int(10) - 5; // -5..4
  const x = rng.int(10) - 5;
  const y = m * x + c;

  const visual: VisualSpec = {
    kind: 'line',
    vary: rng.int(2) === 0 ? 'slope' : 'intercept',
    slope: m,
    intercept: c,
    target: { x, y },
  };

  const slider = {
    min: visual.vary === 'slope' ? -3 : -8,
    max: visual.vary === 'slope' ? 3 : 8,
    step: 0.1,
    start: visual.vary === 'slope' ? m + (rng.int(3) - 1) * 0.5 : c + (rng.int(3) - 1),
    unit: visual.vary === 'slope' ? '' : '',
  };

  return {
    kind: 'predict',
    id: uid('ex'),
    skill: opts.skill,
    prompt: visual.vary === 'slope'
      ? `The line crosses the y-axis at ${c}. Move the slider to set the slope so the line passes through (${x}, ${y}).`
      : `The line has slope ${m}. Move the slider to set the y-intercept so the line passes through (${x}, ${y}).`,
    slider,
    answer: visual.vary === 'slope' ? m : c,
    tolerance: 0.15,
    visual,
    explanation: `y = ${m}x + ${c}. At x = ${x}, y = ${m}*${x} + ${c} = ${y}.`,
    hint: visual.vary === 'slope' ? 'Slope = rise / run. Count grid squares.' : 'y-intercept is where x = 0.',
  };
}

export function genPredictDots(opts: PredictGenOpts): Exercise {
  const { rng } = opts;
  const total = rng.pick([12, 15, 16, 20, 24, 30]);
  const value = rng.int(total - 4) + 2;
  const cols = rng.pick([4, 5, 6]);

  const visual: VisualSpec = { kind: 'dots', total, cols };

  return {
    kind: 'predict',
    id: uid('ex'),
    skill: opts.skill,
    prompt: `There are ${total} dots in a ${cols}-column grid. Slide to show ${value} filled dots.`,
    slider: { min: 0, max: total, step: 1, start: rng.int(total) },
    answer: value,
    tolerance: 0,
    visual,
    explanation: `${value} of ${total} dots filled = ${Math.round(value / total * 100)}%.`,
    hint: 'Count the grid cells or use the columns.',
  };
}

export function genPredictDice(opts: PredictGenOpts): Exercise {
  const { rng } = opts;
  const targetSum = rng.pick([5, 6, 7, 8, 9, 10]);
  const combinations = [
    [1,4],[2,3],[3,2],[4,1], // 5
    [1,5],[2,4],[3,3],[4,2],[5,1], // 6
    [1,6],[2,5],[3,4],[4,3],[5,2],[6,1], // 7
    [2,6],[3,5],[4,4],[5,3],[6,2], // 8
    [3,6],[4,5],[5,4],[6,3], // 9
    [4,6],[5,5],[6,4], // 10
  ].filter(([a,b]) => a+b === targetSum).length;

  const visual: VisualSpec = { kind: 'dice' };

  return {
    kind: 'predict',
    id: uid('ex'),
    skill: opts.skill,
    prompt: `Two dice are rolled. Move the slider to highlight all outcomes where the sum = ${targetSum}.`,
    slider: { min: 2, max: 12, step: 1, start: rng.pick([2,3,4,5,6,7,8,9,10,11,12]) },
    answer: targetSum,
    tolerance: 0,
    visual,
    explanation: `There are ${combinations} outcomes that sum to ${targetSum} out of 36.`,
    hint: 'Make a 6×6 table. Sum = row + column.',
  };
}

export function genPredictPie(opts: PredictGenOpts): Exercise {
  const { rng } = opts;
  const total = rng.pick([4, 5, 6, 8, 10, 12]);
  const value = rng.int(total - 1) + 1;

  const visual: VisualSpec = { kind: 'pie', total };

  return {
    kind: 'predict',
    id: uid('ex'),
    skill: opts.skill,
    prompt: `A pie has ${total} equal slices. Slide to shade ${value} slices.`,
    slider: { min: 0, max: total, step: 1, start: rng.int(total) },
    answer: value,
    tolerance: 0,
    visual,
    explanation: `${value}/${total} = ${Math.round(value / total * 100)}% of the pie.`,
    hint: 'Each slice is 1/' + total + ' of the whole.',
  };
}

// ---------- Worked steps (Mathspace-style) ----------
export function genStepsLinear(opts: GeneratorOpts): Exercise {
  const d = applyStreakDifficulty(opts);
  const { rng } = opts;

  if (d === 1) {
    // 2x + 6 = 18
    const a = rng.pick([2, 3, 4, 5]);
    const b = rng.int(10) + 1;
    const c = a * (rng.int(8) + 2) + b;
    const x = (c - b) / a;

    return {
      kind: 'steps',
      id: uid('ex'),
      skill: opts.skill,
      prompt: `Solve for x step by step: ${a}x + ${b} = ${c}`,
      problem: `${a}x + ${b} = ${c}`,
      steps: [
        { line: `${a}x + ${b} = ${c}`, hint: 'Subtract the constant from both sides.', why: 'Keep the equation balanced.' },
        { line: `${a}x = ${c - b}`, hint: 'Divide by the coefficient of x.', why: 'Isolate x by dividing both sides by a.' },
        { line: `x = ${x}`, hint: '', why: 'This is the solution.' },
      ],
    };
  }

  if (d === 2) {
    // 3x - 7 = 2x + 8
    const a = rng.int(3) + 2;
    const b = rng.int(4) + 2;
    const c = rng.int(3) + 1;
    const d_ = rng.int(15) + 5;
    const x = (d_ + b) / (a - c);

    return {
      kind: 'steps',
      id: uid('ex'),
      skill: opts.skill,
      prompt: `Solve for x step by step: ${a}x - ${b} = ${c}x + ${d_}`,
      problem: `${a}x - ${b} = ${c}x + ${d_}`,
      steps: [
        { line: `${a}x - ${b} = ${c}x + ${d_}`, hint: 'Move x terms to one side.', why: 'Subtract cx from both sides.' },
        { line: `${a - c}x - ${b} = ${d_}`, hint: 'Add the constant to both sides.', why: 'Add b to both sides to isolate the x term.' },
        { line: `${a - c}x = ${d_ + b}`, hint: 'Divide by the coefficient of x.', why: 'Divide both sides by (a-c).' },
        { line: `x = ${x}`, hint: '', why: 'This is the solution.' },
      ],
    };
  }

  // d === 3: with brackets and fractions
  const a = rng.int(3) + 2;
  const b = rng.int(5) + 1;
  const c = rng.int(8) + 2;
  const x = (c - b) / a;

  return {
    kind: 'steps',
    id: uid('ex'),
    skill: opts.skill,
    prompt: `Solve for x step by step: ${a}(x + ${b}) = ${a * x + a * b}`,
    problem: `${a}(x + ${b}) = ${a * x + a * b}`,
    steps: [
      { line: `${a}(x + ${b}) = ${a * x + a * b}`, hint: 'Expand the brackets.', why: 'Distribute a: a×x + a×b.' },
      { line: `${a}x + ${a * b} = ${a * x + a * b}`, hint: 'Subtract the constant.', why: 'Subtract a×b from both sides.' },
      { line: `${a}x = ${a * x}`, hint: 'Divide by a.', why: 'Divide both sides by a.' },
      { line: `x = ${x}`, hint: '', why: 'Solution.' },
    ],
  };
}

export function genStepsFraction(opts: GeneratorOpts): Exercise {
  const { rng } = opts;
  // x/3 + 2 = 5
  const den = rng.pick([2, 3, 4, 5]);
  const add = rng.int(5) + 1;
  const ans = rng.int(10) + 1;

  return {
    kind: 'steps',
    id: uid('ex'),
    skill: opts.skill,
    prompt: `Solve for x step by step: x/${den} + ${add} = ${add + ans}`,
    problem: `x/${den} + ${add} = ${add + ans}`,
    steps: [
      { line: `x/${den} + ${add} = ${add + ans}`, hint: 'Subtract the constant from both sides.', why: 'Keep balance: subtract add from each side.' },
      { line: `x/${den} = ${ans}`, hint: 'Multiply by the denominator.', why: 'Multiply both sides by the denominator to clear the fraction.' },
      { line: `x = ${ans * den}`, hint: '', why: 'This is the solution.' },
    ],
  };
}

export const STEPS_GENERATORS: Record<string, (opts: GeneratorOpts) => Exercise> = {
  'linear': genStepsLinear,
  'fraction': genStepsFraction,
};
