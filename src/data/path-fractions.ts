/**
 * Course: Fractions & Percentages
 * Units: Fraction Basics, Fraction Arithmetic, Percentages & Applications
 * ~5 lessons, 45+ exercises
 */
import type { Course, Lesson, Exercise } from '../features/path/types.js';
import { uid } from '../core/util.js';

function ex(e: any): Exercise {
  return { ...e, id: e.id ?? uid('ex') };
}
function ls(partial: Omit<Lesson, 'id'> & { id?: string }): Lesson {
  return { ...partial, id: partial.id ?? uid('ls') };
}

// ---- Unit 1: Fraction Basics ----
const u1_l1 = ls({
  title: 'What Is a Fraction?',
  blurb: 'Numerators, denominators, proper/improper, and mixed numbers.',
  icon: 'pie-chart',
  exercises: [
    ex({ kind: 'mcq', skill: 'frac-basics', prompt: 'In ¾, the denominator is:', choices: ['3', '4', '7', '1'], answer: 1, explanation: 'The bottom number (4) is the denominator.' }),
    ex({ kind: 'mcq', skill: 'frac-basics', prompt: 'Which is a proper fraction?', choices: ['5/3', '7/4', '2/5', '9/9'], answer: 2, explanation: 'Proper fraction: numerator < denominator.' }),
    ex({ kind: 'numeric', skill: 'frac-basics', prompt: 'Write 7/3 as a mixed number (whole number first, then fraction):', answer: 2, answerText: '2 1/3', explanation: '7 ÷ 3 = 2 remainder 1 → 2 1/3' }),
    ex({ kind: 'predict', skill: 'frac-basics', prompt: 'A pie has 8 equal slices. Slide to shade 5 slices.', slider: { min: 0, max: 8, step: 1, start: 2 }, answer: 5, tolerance: 0, visual: { kind: 'pie', total: 8 } }),
    ex({ kind: 'arrange', skill: 'frac-basics', prompt: 'Order from smallest to largest: 1/2, 1/4, 3/4, 1/3', answer: ['1/4', '1/3', '1/2', '3/4'], explanation: 'Smaller denominator = larger pieces (when numerator is 1).' }),
    ex({ kind: 'blank', skill: 'frac-basics', prompt: 'A fraction with numerator ≥ denominator is called ____.', text: 'A fraction with numerator ≥ denominator is called ____.', answer: 'improper', options: ['improper', 'proper', 'mixed', 'whole'] }),
  ],
});

const u1_l2 = ls({
  title: 'Equivalent Fractions',
  blurb: 'Multiply or divide top and bottom by the same number.',
  icon: 'refresh-cw',
  exercises: [
    ex({ kind: 'mcq', skill: 'frac-equiv', prompt: 'Which is equivalent to 2/3?', choices: ['4/6', '3/5', '6/8', '2/5'], answer: 0, explanation: '2/3 = (2×2)/(3×2) = 4/6' }),
    ex({ kind: 'numeric', skill: 'frac-equiv', prompt: 'Find the missing numerator: 3/5 = ?/20', answer: 12, explanation: 'Multiply top and bottom by 4: 3/5 = 12/20' }),
    ex({ kind: 'typed', skill: 'frac-equiv', prompt: 'Simplify 18/24 to lowest terms', answer: '3/4', explanation: 'Divide by 6: 18/24 = 3/4' }),
    ex({ kind: 'predict', skill: 'frac-equiv', prompt: 'Shade 3/6 of the bar. Then slide to show the equivalent fraction with denominator 12.', slider: { min: 0, max: 12, step: 1, start: 3 }, answer: 6, tolerance: 0, visual: { kind: 'bar', max: 12, unit: '' } }),
    ex({ kind: 'steps', skill: 'frac-equiv', prompt: 'Simplify 45/60 step by step', problem: 'Simplify 45/60', steps: [
      { line: '45/60', hint: 'Find a common factor.', why: 'Both divisible by 5.' },
      { line: '9/12', hint: 'Can you simplify further?', why: 'Both divisible by 3.' },
      { line: '3/4', hint: '', why: '3 and 4 share no common factors.' },
    ]}),
  ],
});

// ---- Unit 2: Fraction Arithmetic ----
const u2_l1 = ls({
  title: 'Adding & Subtracting Fractions',
  blurb: 'Common denominators first, then add/subtract numerators.',
  icon: 'plus',
  exercises: [
    ex({ kind: 'mcq', skill: 'frac-add', prompt: '1/4 + 1/4 =', choices: ['2/8', '1/2', '2/4', '1/8'], answer: 1, explanation: '1/4 + 1/4 = 2/4 = 1/2' }),
    ex({ kind: 'numeric', skill: 'frac-add', prompt: '1/3 + 1/6 = (simplest form)', answer: 0.5, answerText: '1/2', requireSimplest: true, explanation: '2/6 + 1/6 = 3/6 = 1/2' }),
    ex({ kind: 'steps', skill: 'frac-add', prompt: 'Calculate 2/5 + 3/10 step by step', problem: '2/5 + 3/10', steps: [
      { line: '2/5 + 3/10', hint: 'Find a common denominator.', why: 'LCM of 5 and 10 is 10.' },
      { line: '4/10 + 3/10', hint: 'Add the numerators.', why: 'Same denominator, add tops.' },
      { line: '7/10', hint: '', why: 'Already in simplest form.' },
    ]}),
    ex({ kind: 'steps', skill: 'frac-add', prompt: 'Calculate 5/6 - 1/4 step by step', problem: '5/6 - 1/4', steps: [
      { line: '5/6 - 1/4', hint: 'Find a common denominator.', why: 'LCM of 6 and 4 is 12.' },
      { line: '10/12 - 3/12', hint: 'Subtract the numerators.', why: 'Same denominator, subtract tops.' },
      { line: '7/12', hint: '', why: 'Already in simplest form.' },
    ]}),
    ex({ kind: 'blank', skill: 'frac-add', prompt: 'To add fractions with different denominators, first find a common ____.', text: 'To add fractions with different denominators, first find a common ____.', answer: 'denominator', options: ['denominator', 'numerator', 'fraction', 'multiple'] }),
  ],
});

const u2_l2 = ls({
  title: 'Multiplying & Dividing Fractions',
  blurb: 'Multiply across; divide by flipping the second fraction.',
  icon: 'multiply',
  exercises: [
    ex({ kind: 'mcq', skill: 'frac-mul', prompt: '2/3 × 3/4 =', choices: ['5/7', '6/12', '1/2', '6/7'], answer: 2, explanation: '2/3 × 3/4 = 6/12 = 1/2' }),
    ex({ kind: 'mcq', skill: 'frac-mul', prompt: '3/5 ÷ 2/3 =', choices: ['6/15', '9/10', '10/9', '5/6'], answer: 2, explanation: '3/5 ÷ 2/3 = 3/5 × 3/2 = 9/10' }),
    ex({ kind: 'numeric', skill: 'frac-mul', prompt: '4/7 × 7/8 = (simplest form)', answer: 0.5, answerText: '1/2', requireSimplest: true, explanation: '4/7 × 7/8 = 28/56 = 1/2 (cancel 7s and 4s)' }),
    ex({ kind: 'steps', skill: 'frac-mul', prompt: 'Calculate 5/6 ÷ 2/3 step by step', problem: '5/6 ÷ 2/3', steps: [
      { line: '5/6 ÷ 2/3', hint: 'Flip the second fraction and multiply.', why: 'Dividing by a fraction = multiplying by its reciprocal.' },
      { line: '5/6 × 3/2', hint: 'Cancel common factors.', why: '6 and 3 share 3; 5 and 2 share nothing.' },
      { line: '5/2 × 1/2', hint: 'Multiply across.', why: '5×1 / 2×2.' },
      { line: '5/4', hint: '', why: 'Improper fraction; can write as 1 1/4.' },
    ]}),
    ex({ kind: 'predict', skill: 'frac-mul', prompt: 'A rectangle is 1 unit wide. Slide to show 2/3 of it shaded. Then find 1/2 of that shaded part.', slider: { min: 0, max: 6, step: 1, start: 2 }, answer: 1, tolerance: 0, visual: { kind: 'rect', height: 1, maxWidth: 1 } }),
  ],
});

// ---- Unit 3: Percentages ----
const u3_l1 = ls({
  title: 'Percentages as Fractions & Decimals',
  blurb: 'Convert freely between %, fractions, and decimals.',
  icon: 'percent',
  exercises: [
    ex({ kind: 'mcq', skill: 'pct-convert', prompt: '25% as a fraction in simplest form:', choices: ['25/100', '1/4', '1/25', '4/100'], answer: 1, explanation: '25/100 = 1/4' }),
    ex({ kind: 'mcq', skill: 'pct-convert', prompt: '0.75 as a percentage:', choices: ['7.5%', '75%', '750%', '0.75%'], answer: 1, explanation: 'Multiply by 100: 0.75 × 100 = 75%' }),
    ex({ kind: 'typed', skill: 'pct-convert', prompt: 'Write 40% as a simplified fraction', answer: '2/5', explanation: '40/100 = 2/5' }),
    ex({ kind: 'numeric', skill: 'pct-convert', prompt: '3/8 as a percentage:', answer: 37.5, explanation: '3/8 = 0.375 = 37.5%' }),
    ex({ kind: 'arrange', skill: 'pct-convert', prompt: 'Order from smallest to largest: 0.2, 25%, 1/5, 0.3', answer: ['0.2', '1/5', '25%', '0.3'], explanation: '0.2 = 20%, 1/5 = 20%, 25% = 0.25, 0.3 = 30%' }),
  ],
});

const u3_l2 = ls({
  title: 'Finding Percentages of Amounts',
  blurb: '"Of" means multiply. Build from 10%, 1%, 5%.',
  icon: 'calculator',
  exercises: [
    ex({ kind: 'mcq', skill: 'pct-of', prompt: '10% of 80 =', choices: ['8', '80', '0.8', '18'], answer: 0, explanation: '10% = 1/10. 80 ÷ 10 = 8' }),
    ex({ kind: 'numeric', skill: 'pct-of', prompt: '25% of 120 =', answer: 30, explanation: '25% = 1/4. 120 ÷ 4 = 30' }),
    ex({ kind: 'numeric', skill: 'pct-of', prompt: '15% of 200 =', answer: 30, explanation: '10% = 20, 5% = 10. Total = 30' }),
    ex({ kind: 'steps', skill: 'pct-of', prompt: 'Find 35% of 240 step by step', problem: 'Find 35% of 240', steps: [
      { line: '10% of 240 = 24', hint: 'Divide by 10.', why: '10% = 1/10.' },
      { line: '30% of 240 = 72', hint: 'Multiply 10% by 3.', why: '30% = 3 × 10%.' },
      { line: '5% of 240 = 12', hint: 'Half of 10%.', why: '5% = ½ × 10%.' },
      { line: '35% of 240 = 72 + 12 = 84', hint: '', why: 'Add the parts.' },
    ]}),
    ex({ kind: 'blank', skill: 'pct-of', prompt: 'To find 1% of a number, divide by ____.', text: 'To find 1% of a number, divide by ____.', answer: '100', options: ['100', '10', '1', '50'] }),
  ],
});

const u3_l3 = ls({
  title: 'Percentage Increase & Decrease',
  blurb: 'New = Original × (1 ± percentage/100). Reverse percentages too.',
  icon: 'trending-up',
  exercises: [
    ex({ kind: 'mcq', skill: 'pct-change', prompt: 'Increase 50 by 20% =', choices: ['60', '70', '55', '10'], answer: 0, explanation: '50 × 1.20 = 60' }),
    ex({ kind: 'mcq', skill: 'pct-change', prompt: 'Decrease 80 by 25% =', choices: ['60', '55', '65', '20'], answer: 0, explanation: '80 × 0.75 = 60' }),
    ex({ kind: 'numeric', skill: 'pct-change', prompt: 'A £40 item increased by 15%. New price?', answer: 46, unit: '£', explanation: '40 × 1.15 = 46' }),
    ex({ kind: 'steps', skill: 'pct-change', prompt: 'A coat was £80, now £60. What is the percentage decrease?', problem: 'Percentage decrease from £80 to £60', steps: [
      { line: 'Decrease = 80 - 60 = 20', hint: 'Find the amount of decrease.', why: 'Original - new = decrease.' },
      { line: 'Percentage = 20/80 × 100 = 25%', hint: 'Decrease ÷ original × 100.', why: 'Express decrease as fraction of original.' },
      { line: 'Answer: 25% decrease', hint: '', why: 'Complete.' },
    ]}),
    ex({ kind: 'predict', skill: 'pct-change', prompt: 'Original = 100. Slide to increase by 30% and see the new value.', slider: { min: 0, max: 100, step: 1, start: 50 }, answer: 130, tolerance: 1, visual: { kind: 'bar', max: 200, unit: '' } }),
  ],
});

const u3_l4 = ls({
  title: 'Reverse Percentages',
  blurb: 'Original = New ÷ (1 ± percentage/100).',
  icon: 'rotate-ccw',
  exercises: [
    ex({ kind: 'mcq', skill: 'pct-reverse', prompt: 'After a 20% increase, price is £72. Original?', choices: ['£60', '£57.60', '£90', '£50'], answer: 0, explanation: 'Original = 72 ÷ 1.20 = 60' }),
    ex({ kind: 'numeric', skill: 'pct-reverse', prompt: 'After a 30% decrease, value is 56. Original?', answer: 80, explanation: 'Original = 56 ÷ 0.70 = 80' }),
    ex({ kind: 'steps', skill: 'pct-reverse', prompt: 'A laptop costs £630 after a 10% discount. Find the original price.', problem: 'Original price before 10% discount to £630', steps: [
      { line: 'New = Original × 0.90', hint: '10% discount means pay 90%.', why: '100% - 10% = 90% = 0.90.' },
      { line: '630 = Original × 0.90', hint: 'Divide by 0.90.', why: 'Reverse the multiplication.' },
      { line: 'Original = 630 ÷ 0.90 = 700', hint: '', why: 'Original price was £700.' },
    ]}),
    ex({ kind: 'typed', skill: 'pct-reverse', prompt: 'A population grew by 12% to 5600. What was the original population?', answer: '5000', explanation: 'Original = 5600 ÷ 1.12 = 5000' }),
  ],
});

const course: Course = {
  id: 'fractions-percentages',
  title: 'Fractions & Percentages',
  subtitle: 'From fraction basics to reverse percentages',
  icon: 'pie-chart',
  subject: 'Math',
  units: [
    {
      id: 'fraction-basics',
      title: 'Fraction Basics',
      blurb: 'What fractions mean, equivalents, mixed numbers',
      lessons: [u1_l1, u1_l2],
    },
    {
      id: 'fraction-arithmetic',
      title: 'Fraction Arithmetic',
      blurb: 'Add, subtract, multiply, divide with confidence',
      lessons: [u2_l1, u2_l2],
    },
    {
      id: 'percentages',
      title: 'Percentages',
      blurb: 'Convert, find amounts, increase/decrease, reverse',
      lessons: [u3_l1, u3_l2, u3_l3, u3_l4],
    },
  ],
};

export default course;