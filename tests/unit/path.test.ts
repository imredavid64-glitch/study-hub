/**
 * Unit tests for Paths feature: grading, generators, builder, types.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  gradeExercise,
  gradeMcq,
  gradeNumeric,
  gradeTypedAns,
  gradeArrange,
  gradeMatch,
  gradeBlank,
  gradePredict,
  gradeSteps,
  buildMistakeReplay,
  getWorkedSolution,
} from '../../src/features/path/grading.js';
import {
  createRng,
  genLinearEquation,
  genFractionArithmetic,
  genPercentage,
  genRatio,
  genAreaPerimeter,
  genOrderOfOps,
  genMcqFromNumeric,
  GENERATORS,
  STEPS_GENERATORS,
  genPredictLinear,
  genPredictDots,
  genPredictDice,
  genPredictPie,
  genStepsLinear,
  genStepsFraction,
} from '../../src/features/path/generators.js';
import {
  buildPathFromSet,
  runPlacementCheck,
  getRecommendations,
} from '../../src/features/path/builder.js';
import type { Exercise, Response, Course, Lesson, StudySet, StudyItem } from '../../src/features/path/types.js';
import { library } from '../../src/core/library.js';
import { uid } from '../../src/core/util.js';

// Mock localStorage for builder tests
const mockLocalStorage = {
  store: new Map<string, string>(),
  getItem(key: string) { return this.store.get(key) ?? null; },
  setItem(key: string, value: string) { this.store.set(key, value); },
  removeItem(key: string) { this.store.delete(key); },
  clear() { this.store.clear(); },
};

Object.defineProperty(global, 'localStorage', { value: mockLocalStorage, writable: true });
Object.defineProperty(global, 'indexedDB', { value: undefined, writable: true });

// ---------- Grading Tests ----------
describe('grading', () => {
  const mcqEx: Exercise = {
    kind: 'mcq',
    id: 'ex1',
    skill: 'test',
    prompt: 'What is 2+2?',
    choices: ['3', '4', '5', '6'],
    answer: 1,
    explanation: '2+2=4',
  };

  it('grades MCQ correct', () => {
    const res: Response = { kind: 'mcq', index: 1 };
    const v = gradeMcq(mcqEx, res);
    expect(v.ok).toBe(true);
  });

  it('grades MCQ wrong', () => {
    const res: Response = { kind: 'mcq', index: 0 };
    const v = gradeMcq(mcqEx, res);
    expect(v.ok).toBe(false);
    expect(v.correctText).toBe('4');
  });

  const numEx: Exercise = {
    kind: 'numeric',
    id: 'ex2',
    skill: 'test',
    prompt: 'Solve: x = ?',
    answer: 42,
    tolerance: 0.5,
    unit: 'm',
    explanation: 'Answer is 42',
  };

  it('grades numeric exact', () => {
    const res: Response = { kind: 'numeric', text: '42' };
    const v = gradeNumeric(numEx, res);
    expect(v.ok).toBe(true);
  });

  it('grades numeric with tolerance', () => {
    const res: Response = { kind: 'numeric', text: '42.3' };
    const v = gradeNumeric(numEx, res);
    expect(v.ok).toBe(true);
  });

  it('grades numeric wrong', () => {
    const res: Response = { kind: 'numeric', text: '100' };
    const v = gradeNumeric(numEx, res);
    expect(v.ok).toBe(false);
  });

  it('grades numeric fraction simplification', () => {
    const fracEx: Exercise = {
      ...numEx,
      answer: 0.75,
      requireSimplest: true,
      answerText: '3/4',
    };
    const res: Response = { kind: 'numeric', text: '6/8' };
    const v = gradeNumeric(fracEx, res);
    expect(v.ok).toBe(false);
    expect(v.close).toBe(true);
  });

  const typedEx: Exercise = {
    kind: 'typed',
    id: 'ex3',
    skill: 'test',
    prompt: 'Capital of France?',
    answer: 'Paris / paris',
    explanation: 'Paris is the capital',
  };

  it('grades typed correct', () => {
    const res: Response = { kind: 'typed', text: 'Paris' };
    const v = gradeTypedAns(typedEx, res);
    expect(v.ok).toBe(true);
  });

  it('grades typed case-insensitive', () => {
    const res: Response = { kind: 'typed', text: 'paris' };
    const v = gradeTypedAns(typedEx, res);
    expect(v.ok).toBe(true);
  });

  it('grades typed typo tolerance', () => {
    // 'Pari' is 1 edit away from 'Paris' (missing 's')
    const res: Response = { kind: 'typed', text: 'Pari' };
    const v = gradeTypedAns(typedEx, res);
    expect(v.close).toBe(true);
  });

  it('grades typed alternatives', () => {
    const res: Response = { kind: 'typed', text: 'paris' };
    const v = gradeTypedAns(typedEx, res);
    expect(v.ok).toBe(true);
  });

  const arrangeEx: Exercise = {
    kind: 'arrange',
    id: 'ex4',
    skill: 'test',
    prompt: 'Order: first, second, third',
    answer: ['first', 'second', 'third'],
    joiner: ' ',
  };

  it('grades arrange correct', () => {
    const res: Response = { kind: 'arrange', tokens: ['first', 'second', 'third'] };
    const v = gradeArrange(arrangeEx, res);
    expect(v.ok).toBe(true);
  });

  it('grades arrange wrong', () => {
    const res: Response = { kind: 'arrange', tokens: ['third', 'second', 'first'] };
    const v = gradeArrange(arrangeEx, res);
    expect(v.ok).toBe(false);
  });

  const matchEx: Exercise = {
    kind: 'match',
    id: 'ex5',
    skill: 'test',
    prompt: 'Match',
    pairs: [
      { left: 'A', right: '1' },
      { left: 'B', right: '2' },
    ],
  };

  it('grades match correct', () => {
    const res: Response = { kind: 'match', mistakes: 0, matched: 2 };
    const v = gradeMatch(matchEx, res);
    expect(v.ok).toBe(true);
  });

  it('grades match wrong', () => {
    const res: Response = { kind: 'match', mistakes: 1, matched: 1 };
    const v = gradeMatch(matchEx, res);
    expect(v.ok).toBe(false);
  });

  const blankEx: Exercise = {
    kind: 'blank',
    id: 'ex6',
    skill: 'test',
    prompt: 'Fill',
    text: 'The sky is ___',
    answer: 'blue',
  };

  it('grades blank correct', () => {
    const res: Response = { kind: 'blank', text: 'blue' };
    const v = gradeBlank(blankEx, res);
    expect(v.ok).toBe(true);
  });

  const predictEx: Exercise = {
    kind: 'predict',
    id: 'ex7',
    skill: 'test',
    prompt: 'Predict',
    slider: { min: 0, max: 10, step: 1, start: 5 },
    answer: 7,
    tolerance: 0.5,
    visual: { kind: 'bar', max: 10 },
  };

  it('grades predict correct', () => {
    const res: Response = { kind: 'predict', value: 7 };
    const v = gradePredict(predictEx, res);
    expect(v.ok).toBe(true);
  });

  it('grades predict within tolerance', () => {
    const res: Response = { kind: 'predict', value: 7.3 };
    const v = gradePredict(predictEx, res);
    expect(v.ok).toBe(true);
  });

  const stepsEx: Exercise = {
    kind: 'steps',
    id: 'ex8',
    skill: 'test',
    prompt: 'Solve',
    problem: '2x = 10',
    steps: [
      { line: '2x = 10', hint: 'Divide by 2', why: 'Isolate x' },
      { line: 'x = 5', hint: '', why: 'Solution' },
    ],
  };

  it('grades steps correct', () => {
    const res: Response = { kind: 'steps', wrongLines: 0, revealed: false, hintsUsed: 0, done: true };
    const v = gradeSteps(stepsEx, res);
    expect(v.ok).toBe(true);
  });

  it('grades steps wrong', () => {
    const res: Response = { kind: 'steps', wrongLines: 1, revealed: false, hintsUsed: 0, done: true };
    const v = gradeSteps(stepsEx, res);
    expect(v.ok).toBe(false);
  });

  it('grades steps not done', () => {
    const res: Response = { kind: 'steps', wrongLines: 0, revealed: false, hintsUsed: 0, done: false };
    const v = gradeSteps(stepsEx, res);
    expect(v.ok).toBe(false);
    expect(v.message).toContain('Keep working');
  });

  // Dispatcher
  it('dispatcher routes to correct grader', () => {
    const res: Response = { kind: 'mcq', index: 1 };
    const v = gradeExercise(mcqEx, res);
    expect(v.ok).toBe(true);
  });
});

// ---------- Generator Tests ----------
describe('generators', () => {
  const rng = createRng(12345);
  const baseOpts = { difficulty: 1 as const, skill: 'test', rng, streak: 0 };

  it('createRng produces deterministic sequence', () => {
    const r1 = createRng(42);
    const r2 = createRng(42);
    for (let i = 0; i < 10; i++) {
      expect(r1.next()).toBe(r2.next());
    }
  });

  it('rng.int returns values in range', () => {
    for (let i = 0; i < 100; i++) {
      const v = rng.int(10);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(10);
    }
  });

  it('rng.pick returns element from array', () => {
    const arr = ['a', 'b', 'c'];
    for (let i = 0; i < 20; i++) {
      expect(arr).toContain(rng.pick(arr));
    }
  });

  it('rng.shuffle returns all elements', () => {
    const arr = [1, 2, 3, 4, 5];
    const shuffled = rng.shuffle(arr);
    expect(shuffled.sort()).toEqual(arr);
  });

  it('genLinearEquation produces valid exercise', () => {
    const ex = genLinearEquation(baseOpts);
    expect(ex.kind).toBe('numeric');
    expect(typeof ex.answer).toBe('number');
    expect(ex.explanation).toBeTruthy();
    expect(ex.hint).toBeTruthy();
  });

  it('genFractionArithmetic produces valid exercise', () => {
    const ex = genFractionArithmetic(baseOpts);
    expect(ex.kind).toBe('numeric');
    expect(typeof ex.answer).toBe('number');
    expect(ex.requireSimplest).toBe(true);
    expect(ex.answerText).toBeTruthy();
  });

  it('genPercentage produces valid exercise', () => {
    const ex = genPercentage(baseOpts);
    expect(ex.kind).toBe('numeric');
    expect(typeof ex.answer).toBe('number');
    expect(ex.answerText).toBeTruthy();
  });

  it('genRatio produces valid exercise', () => {
    const ex = genRatio(baseOpts);
    expect(['numeric', 'typed']).toContain(ex.kind);
  });

  it('genAreaPerimeter produces valid exercise', () => {
    const ex = genAreaPerimeter(baseOpts);
    expect(ex.kind).toBe('numeric');
    expect(typeof ex.answer).toBe('number');
    expect(ex.unit).toBeTruthy();
  });

  it('genOrderOfOps produces valid exercise', () => {
    const ex = genOrderOfOps(baseOpts);
    expect(ex.kind).toBe('numeric');
    expect(typeof ex.answer).toBe('number');
  });

  it('genMcqFromNumeric wraps numeric as MCQ', () => {
    const ex = genMcqFromNumeric(baseOpts, genLinearEquation);
    expect(ex.kind).toBe('mcq');
    expect(ex.choices.length).toBe(4);
    // The correct answer value should be in choices
    // ex.answer is the index of the correct answer in choices
    expect(ex.answer).toBeGreaterThanOrEqual(0);
    expect(ex.answer).toBeLessThan(4);
    // Check that the correct answer is one of the choices
    const correctChoice = ex.choices[ex.answer];
    expect(correctChoice).toBeTruthy();
    expect(typeof correctChoice).toBe('string');
  });

  it('genPredictLinear produces valid predict exercise', () => {
    const ex = genPredictLinear({ ...baseOpts, visual: { kind: 'line', vary: 'slope' } });
    expect(ex.kind).toBe('predict');
    expect(ex.visual.kind).toBe('line');
    expect(ex.slider).toBeTruthy();
    expect(ex.tolerance).toBeGreaterThan(0);
  });

  it('genPredictDots produces valid predict exercise', () => {
    const ex = genPredictDots({ ...baseOpts, visual: { kind: 'dots', total: 12 } });
    expect(ex.kind).toBe('predict');
    expect(ex.visual.kind).toBe('dots');
  });

  it('genPredictDice produces valid predict exercise', () => {
    const ex = genPredictDice({ ...baseOpts, visual: { kind: 'dice' } });
    expect(ex.kind).toBe('predict');
    expect(ex.visual.kind).toBe('dice');
  });

  it('genPredictPie produces valid predict exercise', () => {
    const ex = genPredictPie({ ...baseOpts, visual: { kind: 'pie', total: 8 } });
    expect(ex.kind).toBe('predict');
    expect(ex.visual.kind).toBe('pie');
  });

  it('genStepsLinear produces worked steps', () => {
    const ex = genStepsLinear(baseOpts);
    expect(ex.kind).toBe('steps');
    expect(ex.steps.length).toBeGreaterThan(2);
    expect(ex.steps[0].line).toBeTruthy();
    expect(ex.steps[0].hint).toBeTruthy();
    expect(ex.steps[0].why).toBeTruthy();
  });

  it('genStepsFraction produces worked steps', () => {
    const ex = genStepsFraction(baseOpts);
    expect(ex.kind).toBe('steps');
    expect(ex.steps.length).toBeGreaterThan(1);
  });

  it('GENERATORS registry has all skills', () => {
    expect(GENERATORS['linear-equations']).toBeTruthy();
    expect(GENERATORS['fractions']).toBeTruthy();
    expect(GENERATORS['percentages']).toBeTruthy();
    expect(GENERATORS['ratios']).toBeTruthy();
    expect(GENERATORS['area-perimeter']).toBeTruthy();
    expect(GENERATORS['order-of-ops']).toBeTruthy();
  });

  it('STEPS_GENERATORS registry has steps skills', () => {
    expect(STEPS_GENERATORS['linear']).toBeTruthy();
    expect(STEPS_GENERATORS['fraction']).toBeTruthy();
  });
});

// ---------- Builder Tests ----------
describe('builder', () => {
  beforeEach(() => {
    mockLocalStorage.store.clear();
    // Reset library cache if needed
  });

  it('buildPathFromSet throws for non-existent set', async () => {
    await expect(buildPathFromSet('nonexistent')).rejects.toThrow('StudySet not found');
  });

  it('buildPathFromSet throws for too few items', async () => {
    // Create a tiny set
    const tinySet: StudySet = {
      id: 'tiny',
      title: 'Tiny',
      type: 'facts',
      source: 'manual',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      items: [
        { id: uid('it'), prompt: 'Q1', answer: 'A1' },
        { id: uid('it'), prompt: 'Q2', answer: 'A2' },
      ],
    };
    await library.save(tinySet);
    await expect(buildPathFromSet('tiny')).rejects.toThrow('Need at least 5 items');
  });

  it('buildPathFromSet creates course with lessons', async () => {
    const set: StudySet = {
      id: 'test-set',
      title: 'Test Set',
      type: 'facts',
      source: 'manual',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      items: Array.from({ length: 10 }, (_, i) => ({
        id: uid('it'),
        prompt: `Q${i}`,
        answer: `A${i}`,
        explanation: `Explanation ${i}`,
        hint: `Hint ${i}`,
      })),
    };
    await library.save(set);

    const course = await buildPathFromSet('test-set', { title: 'My Path', subject: 'Test', icon: 'book' });
    expect(course.id).toBeTruthy();
    expect(course.title).toBe('My Path');
    expect(course.subject).toBe('Test');
    expect(course.icon).toBe('book');
    expect(course.sourceSetId).toBe('test-set');
    expect(course.custom).toBe(true);
    expect(course.units.length).toBe(1);
    expect(course.units[0].lessons.length).toBeGreaterThan(0);
    // Each lesson should have exercises
    for (const lesson of course.units[0].lessons) {
      expect(lesson.exercises.length).toBeGreaterThan(0);
      for (const ex of lesson.exercises) {
        expect(ex.id).toBeTruthy();
        expect(ex.kind).toBeTruthy();
        expect(ex.prompt).toBeTruthy();
      }
    }
  });

  it('runPlacementCheck returns structure', async () => {
    const course: Course = {
      id: 'test-course',
      title: 'Test',
      subtitle: 'Test',
      icon: 'book',
      subject: 'Test',
      units: [{
        id: 'u1',
        title: 'Unit 1',
        blurb: 'Blurb',
        lessons: [{
          id: 'l1',
          title: 'Lesson 1',
          blurb: 'Blurb',
          exercises: [
            { kind: 'mcq', id: 'e1', skill: 's', prompt: 'Q', choices: ['A','B','C','D'], answer: 1 },
          ],
        }],
      }],
    };
    const rng = createRng(999);
    const result = await runPlacementCheck(course, rng);
    expect(result.recommendedStartLesson).toBe(0);
    expect(result.score).toBe(0);
    expect(result.details.length).toBeGreaterThan(0);
  });
});

// ---------- Mistake Replay Tests ----------
describe('mistake replay', () => {
  it('buildMistakeReplay includes wrong exercises', () => {
    const wrong: Exercise[] = [
      { kind: 'mcq', id: 'w1', skill: 's1', prompt: 'W1', choices: ['a','b'], answer: 0 },
    ];
    const pool: Exercise[] = [
      { kind: 'mcq', id: 'p1', skill: 's1', prompt: 'P1', choices: ['a','b'], answer: 0 },
      { kind: 'mcq', id: 'p2', skill: 's2', prompt: 'P2', choices: ['a','b'], answer: 0 },
    ];
    const replay = buildMistakeReplay(wrong, pool, 2);
    expect(replay.exercises.length).toBeGreaterThanOrEqual(1);
    expect(replay.exercises[0].id).toBe('w1');
    expect(replay.skills).toContain('s1');
  });
});

// ---------- Worked Solution Tests ----------
describe('worked solution', () => {
  it('getWorkedSolution returns steps for steps exercise', () => {
    const ex: Exercise = {
      kind: 'steps',
      id: 'ex1',
      skill: 's',
      prompt: 'Solve',
      problem: '2x=10',
      steps: [
        { line: '2x=10', hint: 'Divide', why: 'Isolate' },
        { line: 'x=5', hint: '', why: 'Done' },
      ],
    };
    const solution = getWorkedSolution(ex);
    expect(solution.length).toBe(2);
    expect(solution[0].line).toBe('2x=10');
  });

  it('getWorkedSolution returns empty for non-steps', () => {
    const ex: Exercise = { kind: 'mcq', id: 'ex1', skill: 's', prompt: 'Q', choices: ['a','b'], answer: 0 };
    const solution = getWorkedSolution(ex);
    expect(solution.length).toBe(0);
  });
});
