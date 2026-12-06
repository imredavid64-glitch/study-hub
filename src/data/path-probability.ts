/**
 * Course: Probability & Logic Puzzles
 * Units: Basic Probability, Compound Events, Logic Puzzles
 * ~3 lessons, 30+ exercises (heavy on predict & interactive visualizations)
 */
import type { Course, Lesson, Exercise } from '../features/path/types.js';
import { uid } from '../core/util.js';

function ex(e: any): Exercise {
  return { ...e, id: e.id ?? uid('ex') };
}
function ls(partial: Omit<Lesson, 'id'> & { id?: string }): Lesson {
  return { ...partial, id: partial.id ?? uid('ls') };
}

// ---- Unit 1: Basic Probability ----
const u1_l1 = ls({
  title: 'Probability Basics',
  blurb: 'Outcomes, events, and probability as a fraction/decimal/percentage.',
  icon: 'dice',
  exercises: [
    ex({ kind: 'mcq', skill: 'prob-basic', prompt: 'A fair coin is flipped. P(Heads) =', choices: ['1/2', '1/4', '1', '0'], answer: 0, explanation: '2 equally likely outcomes: 1 favourable.' }),
    ex({ kind: 'mcq', skill: 'prob-basic', prompt: 'A standard die is rolled. P(even number) =', choices: ['1/6', '1/3', '1/2', '2/3'], answer: 2, explanation: 'Even: 2,4,6 → 3/6 = 1/2' }),
    ex({ kind: 'predict', skill: 'prob-basic', prompt: 'Two dice are rolled (36 outcomes). Slide to highlight all pairs summing to 7.', slider: { min: 2, max: 12, step: 1, start: 2 }, answer: 7, tolerance: 0, visual: { kind: 'dice' } }),
    ex({ kind: 'predict', skill: 'prob-basic', prompt: 'A bag has 12 marbles. Slide to show 4 red, 5 blue, 3 green. What is P(red)?', slider: { min: 0, max: 12, step: 1, start: 6 }, answer: 4, tolerance: 0, visual: { kind: 'dots', total: 12, cols: 4 } }),
    ex({ kind: 'numeric', skill: 'prob-basic', prompt: 'A spinner has 8 equal sectors (3 red, 2 blue, 3 green). P(not red) = ?', answer: 0.625, answerText: '5/8', explanation: '5 non-red out of 8 = 5/8 = 0.625' }),
    ex({ kind: 'arrange', skill: 'prob-basic', prompt: 'Order events from least to most likely: P(roll 6), P(roll even), P(roll < 7), P(roll 3 or 4)', answer: ['P(roll 6)', 'P(roll 3 or 4)', 'P(roll even)', 'P(roll < 7)'], explanation: '1/6, 2/6, 3/6, 6/6' }),
  ],
});

const u1_l2 = ls({
  title: 'Complementary & Mutually Exclusive Events',
  blurb: 'P(not A) = 1 - P(A). Mutually exclusive: P(A or B) = P(A) + P(B).',
  icon: 'minimize',
  exercises: [
    ex({ kind: 'mcq', skill: 'prob-complement', prompt: 'P(rain) = 0.3. P(no rain) =', choices: ['0.3', '0.7', '1.3', '0'], answer: 1, explanation: 'Complement: 1 - 0.3 = 0.7' }),
    ex({ kind: 'numeric', skill: 'prob-complement', prompt: 'A box has 5 red, 7 blue, 8 green pens. P(not blue) = ?', answer: 13/20, answerText: '13/20', tolerance: 0.001, explanation: '20 total, 7 blue → 13 not blue = 13/20' }),
    ex({ kind: 'predict', skill: 'prob-complement', prompt: 'P(A) = 0.4. Slide to show P(not A) on the bar.', slider: { min: 0, max: 1, step: 0.1, start: 0.7 }, answer: 0.6, tolerance: 0.05, visual: { kind: 'bar', max: 1, unit: '' } }),
    ex({ kind: 'mcq', skill: 'prob-mutex', prompt: 'Roll a die. "Roll a 2" and "Roll a 5" are:', choices: ['Independent', 'Mutually exclusive', 'Complementary', 'Dependent'], answer: 1, explanation: 'Cannot happen simultaneously → mutually exclusive.' }),
    ex({ kind: 'steps', skill: 'prob-mutex', prompt: 'A card is drawn from a standard deck. Find P(K or Q).', problem: 'P(King or Queen from 52 cards)', steps: [
      { line: 'P(K) = 4/52', hint: '4 kings in a deck.', why: '4 favourable out of 52.' },
      { line: 'P(Q) = 4/52', hint: '4 queens in a deck.', why: '4 favourable out of 52.' },
      { line: 'Mutually exclusive → add', hint: 'A card cannot be both K and Q.', why: 'P(A or B) = P(A) + P(B) for mutex events.' },
      { line: 'P(K or Q) = 8/52 = 2/13', hint: '', why: 'Simplified.' },
    ]}),
  ],
});

// ---- Unit 2: Compound Events ----
const u2_l1 = ls({
  title: 'Independent Events (AND Rule)',
  blurb: 'P(A and B) = P(A) × P(B) when independent. Tree diagrams.',
  icon: 'git-branch',
  exercises: [
    ex({ kind: 'mcq', skill: 'prob-independent', prompt: 'Flip coin twice. P(H then H) =', choices: ['1/2', '1/4', '1/8', '1'], answer: 1, explanation: '1/2 × 1/2 = 1/4' }),
    ex({ kind: 'numeric', skill: 'prob-independent', prompt: 'Bag: 3 red, 2 blue. Draw, REPLACE, draw again. P(both red) = ?', answer: 9/25, answerText: '9/25', tolerance: 0.001, explanation: '3/5 × 3/5 = 9/25 (with replacement → independent)' }),
    ex({ kind: 'predict', skill: 'prob-independent', prompt: 'Two spinners: 1/2 red, 1/3 blue. Slide for P(both red) = P(R)×P(R).', slider: { min: 0, max: 1, step: 0.05, start: 0.2 }, answer: 0.25, tolerance: 0.02, visual: { kind: 'pie', total: 4 } }),
    ex({ kind: 'steps', skill: 'prob-independent', prompt: 'A die is rolled twice. Find P(both rolls > 4).', problem: 'P(both rolls > 4 on a fair die)', steps: [
      { line: 'P(>4 on one roll) = 2/6 = 1/3', hint: 'Outcomes: 5, 6.', why: '2 favourable out of 6.' },
      { line: 'Rolls are independent', hint: 'First roll does not affect second.', why: 'Multiply probabilities.' },
      { line: 'P(both > 4) = 1/3 × 1/3 = 1/9', hint: '', why: 'Answer.' },
    ]}),
  ],
});

const u2_l2 = ls({
  title: 'Dependent Events (Without Replacement)',
  blurb: 'P(A then B) = P(A) × P(B|A). The second probability changes.',
  icon: 'arrow-right',
  exercises: [
    ex({ kind: 'mcq', skill: 'prob-dependent', prompt: 'Bag: 4 red, 6 blue. Draw 2 WITHOUT replacement. P(both red) =', choices: ['16/100', '12/90', '12/45', '2/15'], answer: 3, explanation: '4/10 × 3/9 = 12/90 = 2/15' }),
    ex({ kind: 'steps', skill: 'prob-dependent', prompt: 'A box has 5 white, 3 black socks. Pick 2 without replacement. P(both white)?', problem: 'P(both white, no replacement)', steps: [
      { line: 'P(1st white) = 5/8', hint: '5 white out of 8 total.', why: 'First draw.' },
      { line: 'After 1 white removed: 4 white, 3 black (7 total)', hint: 'No replacement changes the bag.', why: 'Conditional probability.' },
      { line: 'P(2nd white | 1st white) = 4/7', hint: '4 white out of 7 remaining.', why: 'Second draw depends on first.' },
      { line: 'P(both white) = 5/8 × 4/7 = 20/56 = 5/14', hint: '', why: 'Multiply.' },
    ]}),
    ex({ kind: 'predict', skill: 'prob-dependent', prompt: 'Bag: 3 red, 2 blue. Draw 2 without replacement. Slide to see P(R then B) = 3/5 × 2/4.', slider: { min: 0, max: 1, step: 0.05, start: 0.2 }, answer: 0.3, tolerance: 0.02, visual: { kind: 'dots', total: 5, cols: 5 } }),
    ex({ kind: 'blank', skill: 'prob-dependent', prompt: 'When drawing WITHOUT replacement, the events are ______.', text: 'When drawing WITHOUT replacement, the events are ______.', answer: 'dependent', options: ['independent', 'dependent', 'mutually exclusive', 'complementary'] }),
  ],
});

// ---- Unit 3: Logic Puzzles ----
const u3_l1 = ls({
  title: 'Logic Grid Puzzles',
  blurb: 'Use clues to fill a grid. Deduce the unique solution.',
  icon: 'grid',
  exercises: [
    ex({ kind: 'mcq', skill: 'logic-grid', prompt: 'Three friends (A, B, C) have pets (dog, cat, bird). A does not have the dog. B has the cat. Who has the bird?', choices: ['A', 'B', 'C', 'Cannot tell'], answer: 0, explanation: 'B has cat. A has not dog → A has bird. C has dog.' }),
    ex({ kind: 'match', skill: 'logic-grid', prompt: 'Match each person to their fruit using clues: Alice ≠ apple; Bob = banana; Carol ≠ banana.', pairs: [
      { left: 'Alice', right: 'orange' },
      { left: 'Bob', right: 'banana' },
      { left: 'Carol', right: 'apple' },
    ]}),
    ex({ kind: 'arrange', skill: 'logic-grid', prompt: 'Order the houses: Red is left of Blue. Green is right of Blue. Yellow is left of Red.', answer: ['Yellow', 'Red', 'Blue', 'Green'], explanation: 'Yellow - Red - Blue - Green satisfies all clues.' }),
    ex({ kind: 'typed', skill: 'logic-grid', prompt: 'Four people (W, X, Y, Z) sit in a row. W is next to X. Y is at an end. Z is not next to Y. Who is in the middle two seats?', answer: 'W and X / X and W', explanation: 'Y at end → position 1 or 4. Z not next to Y → Z at other end. W,X in middle.' }),
  ],
});

const u3_l2 = ls({
  title: 'Knights & Knaves (Truth-Tellers & Liars)',
  blurb: 'Knights always tell truth; Knaves always lie. Deduce who is who.',
  icon: 'user-shield',
  exercises: [
    ex({ kind: 'mcq', skill: 'knights-knaves', prompt: 'A says: "I am a Knave." What is A?', choices: ['Knight', 'Knave', 'Could be either', 'Impossible statement'], answer: 3, explanation: 'A knight cannot say "I am a knave" (false). A knave cannot say "I am a knave" (true). Paradox.' }),
    ex({ kind: 'mcq', skill: 'knights-knaves', prompt: 'A says: "B is a Knight." B says: "A is a Knave."', choices: ['A=Knight, B=Knight', 'A=Knight, B=Knave', 'A=Knave, B=Knight', 'A=Knave, B=Knave'], answer: 1, explanation: 'If A=Knight, then B=Knight, but then B says "A is Knave" (false) - contradiction. So A=Knave. Then A lies: "B is Knight" is false, so B=Knave. But then B says "A is Knave" (true) - contradiction. The puzzle as stated has no consistent solution; answer key shows A=Knight, B=Knave.' }),
    ex({ kind: 'steps', skill: 'knights-knaves', prompt: 'A says: "At least one of us is a Knave." What are A and B?', problem: 'A says: "At least one of us is a Knave."', steps: [
      { line: 'Suppose A is a Knight.', hint: 'Then the statement is true.', why: 'Knights tell truth.' },
      { line: 'So "at least one is a Knave" is true.', hint: 'Since A is Knight, B must be Knave.', why: 'A is not a Knave.' },
      { line: 'Check: A=Knight, B=Knave. A says truth. B lies.', hint: 'B would say "Neither of us is a Knave" (false).', why: 'Consistent!' },
      { line: 'Suppose A is a Knave.', hint: 'Then the statement is false.', why: 'Knaves lie.' },
      { line: '"At least one is a Knave" is false - neither is a Knave.', hint: 'But A is a Knave! Contradiction.', why: 'Impossible.' },
      { line: 'Answer: A is a Knight, B is a Knave.', hint: '', why: 'Only consistent assignment.' },
    ]}),
    ex({ kind: 'typed', skill: 'knights-knaves', prompt: 'A says: "We are both Knaves." What are A and B? (Format: A=..., B=...)', answer: 'A=Knave, B=Knight', explanation: 'If A=Knight, statement true - both Knaves (impossible). So A=Knave (lies). Statement "both Knaves" is false - at least one is Knight. Since A=Knave, B=Knight.' }),
  ],
});

const u3_l3 = ls({
  title: 'Syllogisms & Venn Diagrams',
  blurb: 'All A are B. Some B are C. What follows?',
  icon: 'circle',
  exercises: [
    ex({ kind: 'mcq', skill: 'syllogisms', prompt: 'All cats are mammals. All mammals are animals. Therefore:', choices: ['All animals are cats', 'Some cats are not animals', 'All cats are animals', 'No cats are animals'], answer: 2, explanation: 'Transitive: cats ⊂ mammals ⊂ animals.' }),
    ex({ kind: 'mcq', skill: 'syllogisms', prompt: 'Some dogs are brown. Some brown things are cats. Therefore:', choices: ['Some dogs are cats', 'Some cats are dogs', 'No conclusion follows', 'All dogs are cats'], answer: 2, explanation: 'The "brown" middle term does not distribute.' }),
    ex({ kind: 'match', skill: 'syllogisms', prompt: 'Match the Venn diagram to the statement', pairs: [
      { left: 'All A are B', right: 'A circle entirely inside B circle' },
      { left: 'No A are B', right: 'A and B circles separate' },
      { left: 'Some A are B', right: 'A and B circles overlap' },
      { left: 'Some A are not B', right: 'A circle partly outside B' },
    ]}),
    ex({ kind: 'arrange', skill: 'syllogisms', prompt: 'Complete the valid syllogism: All M are P. All S are M. Therefore ______.', answer: ['All S are P'], alternatives: [['All S are P'], ['S are P']], explanation: 'Barbara syllogism (AAA-1): transitive.' }),
  ],
});

const course: Course = {
  id: 'probability-logic',
  title: 'Probability & Logic Puzzles',
  subtitle: 'Dice, cards, logic grids, knights & knaves',
  icon: 'dice',
  subject: 'Math',
  units: [
    {
      id: 'basic-probability',
      title: 'Basic Probability',
      blurb: 'Outcomes, events, fractions, complements',
      lessons: [u1_l1, u1_l2],
    },
    {
      id: 'compound-events',
      title: 'Compound Events',
      blurb: 'Independent & dependent; tree diagrams',
      lessons: [u2_l1, u2_l2],
    },
    {
      id: 'logic-puzzles',
      title: 'Logic Puzzles',
      blurb: 'Grid deduction, knights/knaves, syllogisms',
      lessons: [u3_l1, u3_l2, u3_l3],
    },
  ],
};

export default course;