/**
 * Course: Algebra Foundations
 * Units: Equations, Inequalities, Linear Graphs
 * ~6 lessons, 50+ exercises
 */
import type { Course, Lesson, Exercise } from '../features/path/types.js';
import { uid } from '../core/util.js';

function ex(e: any): Exercise {
  return { ...e, id: e.id ?? uid('ex') };
}

function ls(partial: Omit<Lesson, 'id'> & { id?: string }): Lesson {
  return { ...partial, id: partial.id ?? uid('ls') };
}

// ---- Unit 1: Equations ----
const u1_l1 = ls({
  title: 'One-Step Equations',
  blurb: 'Solve x + a = b and x - a = b in one move.',
  icon: 'plus',
  exercises: [
    ex({ kind: 'mcq', skill: 'one-step', prompt: 'Solve: x + 7 = 15', choices: ['6', '8', '22', '2'], answer: 1, explanation: 'Subtract 7 from both sides: x = 15 - 7 = 8.' }),
    ex({ kind: 'mcq', skill: 'one-step', prompt: 'Solve: x - 4 = 9', choices: ['5', '13', '12', '6'], answer: 1, explanation: 'Add 4 to both sides: x = 9 + 4 = 13.' }),
    ex({ kind: 'numeric', skill: 'one-step', prompt: 'Solve: x + 12 = 20', answer: 8, explanation: 'x = 20 - 12 = 8' }),
    ex({ kind: 'numeric', skill: 'one-step', prompt: 'Solve: x - 15 = 3', answer: 18, explanation: 'x = 3 + 15 = 18' }),
    ex({ kind: 'typed', skill: 'one-step', prompt: 'What operation undoes "+ 5"?', answer: 'subtract 5 / minus 5', explanation: 'To isolate x, do the inverse: subtract 5 from both sides.' }),
    ex({ kind: 'predict', skill: 'one-step', prompt: 'The balance scale shows x + 5 = 12. Slide to remove 5 from both sides.', slider: { min: 0, max: 15, step: 1, start: 12 }, answer: 7, tolerance: 0, visual: { kind: 'bar', max: 15, unit: '' } }),
  ],
});

const u1_l2 = ls({
  title: 'Two-Step Equations',
  blurb: 'ax + b = c: undo addition first, then division.',
  icon: 'calculator',
  exercises: [
    ex({ kind: 'mcq', skill: 'two-step', prompt: 'First step to solve 3x + 4 = 19?', choices: ['Divide by 3', 'Subtract 4', 'Add 4', 'Multiply by 3'], answer: 1, explanation: 'Reverse order of operations: undo +4 first.' }),
    ex({ kind: 'numeric', skill: 'two-step', prompt: 'Solve: 2x + 6 = 18', answer: 6, explanation: '2x = 12 → x = 6' }),
    ex({ kind: 'numeric', skill: 'two-step', prompt: 'Solve: 5x - 10 = 15', answer: 5, explanation: '5x = 25 → x = 5' }),
    ex({ kind: 'steps', skill: 'two-step', prompt: 'Solve step by step: 4x + 8 = 24', problem: '4x + 8 = 24', steps: [
      { line: '4x + 8 = 24', hint: 'Subtract 8 from both sides.', why: 'Undo the addition first.' },
      { line: '4x = 16', hint: 'Divide by 4.', why: 'Undo the multiplication.' },
      { line: 'x = 4', hint: '', why: 'Solution.' },
    ]}),
    ex({ kind: 'steps', skill: 'two-step', prompt: 'Solve step by step: 3x - 7 = 14', problem: '3x - 7 = 14', steps: [
      { line: '3x - 7 = 14', hint: 'Add 7 to both sides.', why: 'Undo the subtraction.' },
      { line: '3x = 21', hint: 'Divide by 3.', why: 'Undo the multiplication.' },
      { line: 'x = 7', hint: '', why: 'Solution.' },
    ]}),
  ],
});

const u1_l3 = ls({
  title: 'Variables on Both Sides',
  blurb: 'Collect x-terms on one side, constants on the other.',
  icon: 'arrow-left-right',
  exercises: [
    ex({ kind: 'mcq', skill: 'both-sides', prompt: 'Solve: 3x + 5 = 2x + 12', choices: ['5', '7', '17', '1'], answer: 1, explanation: '3x - 2x = 12 - 5 → x = 7' }),
    ex({ kind: 'numeric', skill: 'both-sides', prompt: 'Solve: 4x - 3 = 2x + 9', answer: 6, explanation: '2x = 12 → x = 6' }),
    ex({ kind: 'steps', skill: 'both-sides', prompt: 'Solve step by step: 5x + 3 = 2x + 18', problem: '5x + 3 = 2x + 18', steps: [
      { line: '5x + 3 = 2x + 18', hint: 'Subtract 2x from both sides.', why: 'Move x-terms left.' },
      { line: '3x + 3 = 18', hint: 'Subtract 3 from both sides.', why: 'Move constants right.' },
      { line: '3x = 15', hint: 'Divide by 3.', why: 'Isolate x.' },
      { line: 'x = 5', hint: '', why: 'Solution.' },
    ]}),
    ex({ kind: 'blank', skill: 'both-sides', prompt: 'To solve 6x - 4 = 4x + 8, first ____ 4x from both sides.', text: 'To solve 6x - 4 = 4x + 8, first ___ 4x from both sides.', answer: 'subtract', options: ['subtract', 'add', 'multiply', 'divide'] }),
    ex({ kind: 'arrange', skill: 'both-sides', prompt: 'Order the steps to solve 2x + 10 = x + 15', answer: ['Subtract x from both sides', 'Subtract 10 from both sides', 'x = 5'], explanation: 'First move x terms, then constants, then divide if needed.' }),
  ],
});

const u1_l4 = ls({
  title: 'Equations with Brackets',
  blurb: 'Expand first, then solve like a two-step equation.',
  icon: 'parentheses',
  exercises: [
    ex({ kind: 'mcq', skill: 'brackets', prompt: 'Expand: 3(x + 4)', choices: ['3x + 4', '3x + 12', 'x + 12', '3x + 7'], answer: 1, explanation: 'Distribute: 3×x + 3×4 = 3x + 12' }),
    ex({ kind: 'steps', skill: 'brackets', prompt: 'Solve step by step: 2(x + 5) = 18', problem: '2(x + 5) = 18', steps: [
      { line: '2(x + 5) = 18', hint: 'Expand the brackets.', why: 'Distribute the 2.' },
      { line: '2x + 10 = 18', hint: 'Subtract 10.', why: 'Undo the addition.' },
      { line: '2x = 8', hint: 'Divide by 2.', why: 'Undo the multiplication.' },
      { line: 'x = 4', hint: '', why: 'Solution.' },
    ]}),
    ex({ kind: 'steps', skill: 'brackets', prompt: 'Solve step by step: 3(x - 2) = 15', problem: '3(x - 2) = 15', steps: [
      { line: '3(x - 2) = 15', hint: 'Expand the brackets.', why: 'Distribute the 3.' },
      { line: '3x - 6 = 15', hint: 'Add 6 to both sides.', why: 'Undo the subtraction.' },
      { line: '3x = 21', hint: 'Divide by 3.', why: 'Undo the multiplication.' },
      { line: 'x = 7', hint: '', why: 'Solution.' },
    ]}),
    ex({ kind: 'numeric', skill: 'brackets', prompt: 'Solve: 4(x + 3) = 28', answer: 4, explanation: '4x + 12 = 28 → 4x = 16 → x = 4' }),
    ex({ kind: 'typed', skill: 'brackets', prompt: 'What is the first step to solve 5(x - 3) = 20?', answer: 'expand the brackets / distribute the 5', explanation: 'Always expand brackets before solving.' }),
  ],
});

// ---- Unit 2: Inequalities ----
const u2_l1 = ls({
  title: 'Introduction to Inequalities',
  blurb: 'Understand <, >, ≤, ≥ and number line representation.',
  icon: 'chevron-right',
  exercises: [
    ex({ kind: 'mcq', skill: 'ineq-intro', prompt: 'Which number satisfies x > 3?', choices: ['2', '3', '4', '0'], answer: 2, explanation: 'x > 3 means x is strictly greater than 3.' }),
    ex({ kind: 'mcq', skill: 'ineq-intro', prompt: 'x ≤ -2 includes:', choices: ['-3, -2, -1', '-3, -2', '-2, -1, 0', '-1, 0, 1'], answer: 1, explanation: '≤ means "less than or equal to".' }),
    ex({ kind: 'arrange', skill: 'ineq-intro', prompt: 'Order these from least to greatest: -5, -2, 0, 3', answer: ['-5', '-2', '0', '3'], explanation: 'On a number line, numbers increase left to right.' }),
    ex({ kind: 'match', skill: 'ineq-intro', prompt: 'Match each inequality to its meaning', pairs: [
      { left: 'x < 5', right: 'x is less than 5' },
      { left: 'x ≥ 5', right: 'x is greater than or equal to 5' },
      { left: 'x > 5', right: 'x is greater than 5' },
      { left: 'x ≤ 5', right: 'x is less than or equal to 5' },
    ]}),
    ex({ kind: 'blank', skill: 'ineq-intro', prompt: 'The symbol ≤ means ___ or ___.', text: 'The symbol ≤ means ___ or ___.', answer: 'less than or equal to', options: ['less than or equal to', 'greater than or equal to', 'less than', 'greater than'] }),
  ],
});

const u2_l2 = ls({
  title: 'Solving One-Step Inequalities',
  blurb: 'Same as equations, but flip the sign when multiplying/dividing by a negative.',
  icon: 'rotate-ccw',
  exercises: [
    ex({ kind: 'mcq', skill: 'ineq-one-step', prompt: 'Solve: x + 4 < 10', choices: ['x < 6', 'x > 6', 'x < 14', 'x > 14'], answer: 0, explanation: 'Subtract 4: x < 6' }),
    ex({ kind: 'mcq', skill: 'ineq-one-step', prompt: 'Solve: -2x > 8', choices: ['x < -4', 'x > -4', 'x < 4', 'x > 4'], answer: 0, explanation: 'Divide by -2 and flip: x < -4' }),
    ex({ kind: 'numeric', skill: 'ineq-one-step', prompt: 'Solve: x - 7 ≥ 3', answer: 10, answerText: 'x ≥ 10', explanation: 'x ≥ 10' }),
    ex({ kind: 'steps', skill: 'ineq-one-step', prompt: 'Solve step by step: -3x ≤ 12', problem: '-3x ≤ 12', steps: [
      { line: '-3x ≤ 12', hint: 'Divide by -3 and flip the sign.', why: 'Multiplying/dividing by negative flips ≤ to ≥.' },
      { line: 'x ≥ -4', hint: '', why: 'Solution.' },
    ]}),
    ex({ kind: 'typed', skill: 'ineq-one-step', prompt: 'When do you flip the inequality sign?', answer: 'when multiplying or dividing by a negative number', explanation: 'This is the critical rule for inequalities.' }),
  ],
});

const u2_l3 = ls({
  title: 'Two-Step Inequalities',
  blurb: 'Undo addition/subtraction, then multiplication/division (watch for sign flips).',
  icon: 'layers',
  exercises: [
    ex({ kind: 'mcq', skill: 'ineq-two-step', prompt: 'Solve: 2x + 3 < 11', choices: ['x < 4', 'x > 4', 'x < 7', 'x > 7'], answer: 0, explanation: '2x < 8 → x < 4' }),
    ex({ kind: 'steps', skill: 'ineq-two-step', prompt: 'Solve step by step: 3x - 5 ≥ 7', problem: '3x - 5 ≥ 7', steps: [
      { line: '3x - 5 ≥ 7', hint: 'Add 5 to both sides.', why: 'Undo the subtraction.' },
      { line: '3x ≥ 12', hint: 'Divide by 3 (positive, no flip).', why: 'Undo the multiplication.' },
      { line: 'x ≥ 4', hint: '', why: 'Solution.' },
    ]}),
    ex({ kind: 'steps', skill: 'ineq-two-step', prompt: 'Solve step by step: -2x + 4 > 10', problem: '-2x + 4 > 10', steps: [
      { line: '-2x + 4 > 10', hint: 'Subtract 4 from both sides.', why: 'Undo the addition.' },
      { line: '-2x > 6', hint: 'Divide by -2 and flip > to <.', why: 'Negative divisor flips the sign.' },
      { line: 'x < -3', hint: '', why: 'Solution.' },
    ]}),
    ex({ kind: 'arrange', skill: 'ineq-two-step', prompt: 'Order steps to solve 4x - 8 ≤ 8', answer: ['Add 8 to both sides', '4x ≤ 16', 'Divide by 4', 'x ≤ 4'], explanation: 'Undo -8, then undo ×4.' }),
  ],
});

// ---- Unit 3: Linear Graphs ----
const u3_l1 = ls({
  title: 'Plotting Points & Gradient',
  blurb: 'Read coordinates, calculate rise over run.',
  icon: 'navigation',
  exercises: [
    ex({ kind: 'mcq', skill: 'graphs', prompt: 'Gradient of line through (0,0) and (2,4)?', choices: ['2', '1/2', '4', '-2'], answer: 0, explanation: 'Gradient = rise/run = 4/2 = 2' }),
    ex({ kind: 'numeric', skill: 'graphs', prompt: 'Gradient of line through (1,2) and (4,8)?', answer: 2, explanation: '(8-2)/(4-1) = 6/3 = 2' }),
    ex({ kind: 'predict', skill: 'graphs', prompt: 'Line through (0,1) with gradient 2. Slide to set y when x = 3.', slider: { min: -5, max: 10, step: 1, start: 0 }, answer: 7, tolerance: 0, visual: { kind: 'line', vary: 'intercept', slope: 2, intercept: 1, target: { x: 3, y: 7 } } }),
    ex({ kind: 'typed', skill: 'graphs', prompt: 'Equation of line with gradient 3 through (0, -2)?', answer: 'y = 3x - 2', explanation: 'y = mx + c, m=3, c=-2' }),
    ex({ kind: 'blank', skill: 'graphs', prompt: 'The gradient is the change in y divided by the change in ___.', text: 'The gradient is the change in y divided by the change in ___.', answer: 'x', options: ['x', 'y', '0', '1'] }),
  ],
});

const u3_l2 = ls({
  title: 'Equation of a Line: y = mx + c',
  blurb: 'Identify gradient and y-intercept; sketch from equation.',
  icon: 'chart-line',
  exercises: [
    ex({ kind: 'mcq', skill: 'y-mx-c', prompt: 'In y = 4x - 3, the y-intercept is:', choices: ['4', '-3', '3', '-4'], answer: 1, explanation: 'y = mx + c, so c = -3' }),
    ex({ kind: 'mcq', skill: 'y-mx-c', prompt: 'Gradient of y = -2x + 5?', choices: ['5', '-2', '2', '-5'], answer: 1, explanation: 'm = -2' }),
    ex({ kind: 'typed', skill: 'y-mx-c', prompt: 'Equation of line: gradient 1/2, crosses y-axis at 4', answer: 'y = 0.5x + 4 / y = 1/2 x + 4', explanation: 'm = 1/2, c = 4' }),
    ex({ kind: 'predict', skill: 'y-mx-c', prompt: 'Line y = 2x + 1. Slide to change gradient until line passes through (2, 6).', slider: { min: -1, max: 4, step: 0.1, start: 0 }, answer: 2.5, tolerance: 0.15, visual: { kind: 'line', vary: 'slope', slope: 2, intercept: 1, target: { x: 2, y: 6 } } }),
    ex({ kind: 'steps', skill: 'y-mx-c', prompt: 'Find the equation through (1,3) with gradient 2', problem: 'Find equation: point (1,3), gradient 2', steps: [
      { line: 'y = 2x + c', hint: 'Substitute the point.', why: 'Use y = mx + c with known m.' },
      { line: '3 = 2(1) + c', hint: 'Solve for c.', why: 'Substitute x=1, y=3.' },
      { line: '3 = 2 + c', hint: 'Subtract 2.', why: 'Isolate c.' },
      { line: 'c = 1', hint: '', why: 'y-intercept found.' },
      { line: 'y = 2x + 1', hint: '', why: 'Final equation.' },
    ]}),
  ],
});

const u3_l3 = ls({
  title: 'Parallel & Perpendicular Lines',
  blurb: 'Parallel = same gradient; perpendicular = negative reciprocal.',
  icon: 'git-branch',
  exercises: [
    ex({ kind: 'mcq', skill: 'parallel-perp', prompt: 'Line parallel to y = 3x + 1 has gradient:', choices: ['3', '-3', '1/3', '-1/3'], answer: 0, explanation: 'Parallel lines share the same gradient.' }),
    ex({ kind: 'mcq', skill: 'parallel-perp', prompt: 'Line perpendicular to y = 2x + 4 has gradient:', choices: ['2', '-2', '-1/2', '1/2'], answer: 2, explanation: 'Perpendicular gradient = -1/m = -1/2' }),
    ex({ kind: 'typed', skill: 'parallel-perp', prompt: 'Equation of line parallel to y = -x + 2 through (0, 5)?', answer: 'y = -x + 5', explanation: 'Parallel → same gradient (-1). Through (0,5) → c = 5.' }),
    ex({ kind: 'typed', skill: 'parallel-perp', prompt: 'Equation of line perpendicular to y = 4x - 1 through (0, 3)?', answer: 'y = -0.25x + 3 / y = -1/4 x + 3', explanation: 'Perpendicular gradient = -1/4. Through (0,3) → c = 3.' }),
  ],
});

const course: Course = {
  id: 'algebra-foundations',
  title: 'Algebra Foundations',
  subtitle: 'Equations, inequalities, and linear graphs',
  icon: 'calculator',
  subject: 'Math',
  units: [
    {
      id: 'equations',
      title: 'Equations',
      blurb: 'From one-step to brackets on both sides',
      lessons: [u1_l1, u1_l2, u1_l3, u1_l4],
    },
    {
      id: 'inequalities',
      title: 'Inequalities',
      blurb: 'Solve and graph inequalities; flip the sign!',
      lessons: [u2_l1, u2_l2, u2_l3],
    },
    {
      id: 'linear-graphs',
      title: 'Linear Graphs',
      blurb: 'Gradients, y = mx + c, parallel and perpendicular',
      lessons: [u3_l1, u3_l2, u3_l3],
    },
  ],
};

export default course;