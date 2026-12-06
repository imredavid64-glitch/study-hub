import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  selectQuestionType,
  buildQuestion,
  buildChoicesForItem,
  blankTheWord,
  gradeAnswer,
  isEasyAnswer,
  requeueItem,
  detectLeeches,
  buildForecast,
  getMemoryStrength,
  createSessionQueue,
  getCurrentItemId,
  advanceSession,
  canMultipleChoice,
  masteryStage,
  type SessionQuestion,
  type StudySet,
  type StudyItem,
  type MasteryRecord,
  type ContentType,
} from '../../src/features/mastery/logic.js';
import { newItem } from '../../src/core/library.js';

// Helper to create a test set
function makeSet(type: ContentType = 'vocab', n = 6): StudySet {
  return {
    id: 'test-set',
    title: 'Test',
    type,
    source: 'manual',
    createdAt: 0,
    updatedAt: 0,
    items: Array.from({ length: n }, (_, i) =>
      newItem({ prompt: `q${i}`, answer: `answer${i}`, example: `Example with answer${i}.` }),
    ),
  };
}

function makeRecord(overrides: Partial<MasteryRecord> = {}): MasteryRecord {
  return {
    setId: 'test-set',
    itemId: 'item1',
    box: 0,
    due: Date.now(),
    seen: 0,
    correct: 0,
    wrong: 0,
    streak: 0,
    lapses: 0,
    lastSeen: Date.now(),
    avgMs: 0,
    ...overrides,
  };
}

describe('canMultipleChoice', () => {
  it('returns true when enough distinct answers', () => {
    const set = makeSet('vocab', 5);
    expect(canMultipleChoice(set)).toBe(true);
  });

  it('returns false when not enough distinct answers', () => {
    const set: StudySet = {
      id: 's1',
      title: 'Test',
      type: 'vocab',
      source: 'manual',
      createdAt: 0,
      updatedAt: 0,
      items: [
        newItem({ prompt: 'a', answer: 'same' }),
        newItem({ prompt: 'b', answer: 'same' }),
      ],
    };
    expect(canMultipleChoice(set)).toBe(false);
  });
});

describe('masteryStage', () => {
  it('returns new for undefined record', () => {
    expect(masteryStage(undefined)).toBe('new');
  });

  it('returns new for seen=0', () => {
    expect(masteryStage(makeRecord({ seen: 0 }))).toBe('new');
  });

  it('returns learning for box 1', () => {
    expect(masteryStage(makeRecord({ box: 1, seen: 1 }))).toBe('learning');
  });

  it('returns reviewing for box 2', () => {
    expect(masteryStage(makeRecord({ box: 2, seen: 1 }))).toBe('reviewing');
  });

  it('returns reviewing for box 4', () => {
    expect(masteryStage(makeRecord({ box: 4, seen: 1 }))).toBe('reviewing');
  });

  it('returns mastered for box 5', () => {
    expect(masteryStage(makeRecord({ box: 5, seen: 1 }))).toBe('mastered');
  });

  it('returns mastered for box 6', () => {
    expect(masteryStage(makeRecord({ box: 6, seen: 1 }))).toBe('mastered');
  });
});

describe('selectQuestionType', () => {
  const rng = () => 0.5; // Deterministic

  it('returns intro for new items', () => {
    const set = makeSet('vocab');
    const item = set.items[0];
    expect(selectQuestionType(undefined, set, true, rng)).toBe('intro');
    expect(selectQuestionType(makeRecord({ seen: 0 }), set, true, rng)).toBe('intro');
  });

  it('selects from learning types for learning stage', () => {
    const set = makeSet('vocab');
    const item = set.items[0];
    const rec = makeRecord({ box: 1, seen: 1 });
    const type = selectQuestionType(rec, set, true, rng);
    expect(['multipleChoice', 'typedRecall', 'reverse']).toContain(type);
  });

  it('selects from reviewing types for reviewing stage', () => {
    const set = makeSet('vocab');
    const item = set.items[0];
    const rec = makeRecord({ box: 3, seen: 5 });
    const type = selectQuestionType(rec, set, true, rng);
    expect(['typedRecall', 'multipleChoice', 'reverse', 'fillBlank']).toContain(type);
  });

  it('selects from mastered types for mastered stage', () => {
    const set = makeSet('vocab');
    const item = set.items[0];
    const rec = makeRecord({ box: 5, seen: 10 });
    const type = selectQuestionType(rec, set, true, rng);
    expect(['typedRecall', 'reverse', 'fillBlank', 'multipleChoice']).toContain(type);
  });

  it('handles image sets', () => {
    const set = makeSet('images');
    const item = set.items[0];
    const rec = makeRecord({ box: 2, seen: 3 });
    const type = selectQuestionType(rec, set, true, rng);
    expect(['imageIdentify', 'trueFalse', 'typedRecall']).toContain(type);
  });

  it('handles code sets', () => {
    const set = makeSet('code');
    const item = set.items[0];
    const rec = makeRecord({ box: 2, seen: 3 });
    const type = selectQuestionType(rec, set, true, rng);
    expect(['codeOutput', 'multipleChoice', 'typedRecall']).toContain(type);
  });

  it('handles math sets', () => {
    const set = makeSet('math');
    const item = set.items[0];
    const rec = makeRecord({ box: 2, seen: 3 });
    const type = selectQuestionType(rec, set, true, rng);
    expect(['typedRecall', 'multipleChoice', 'fillBlank']).toContain(type);
  });

  it('handles language sets', () => {
    const set = makeSet('language');
    const item = set.items[0];
    const rec = makeRecord({ box: 2, seen: 3 });
    const type = selectQuestionType(rec, set, true, rng);
    expect(['reverse', 'typedRecall', 'multipleChoice', 'fillBlank']).toContain(type);
  });

  it('excludes multiple choice when canMC is false', () => {
    const set: StudySet = {
      id: 's1',
      title: 'Test',
      type: 'vocab',
      source: 'manual',
      createdAt: 0,
      updatedAt: 0,
      items: [
        newItem({ prompt: 'a', answer: 'same' }),
        newItem({ prompt: 'b', answer: 'same' }),
      ],
    };
    const item = set.items[0];
    const rec = makeRecord({ box: 2, seen: 3 });
    const type = selectQuestionType(rec, set, false, rng);
    expect(type).not.toBe('multipleChoice');
  });
});

describe('buildChoicesForItem', () => {
  it('uses authored distractors first', () => {
    const set = makeSet('vocab');
    const item = { ...set.items[0], distractors: ['wrong1', 'wrong2', 'wrong3'] };
    const { options, correctIndex } = buildChoicesForItem(set, item, 4);
    expect(options.length).toBe(4);
    expect(options[correctIndex]).toBe(item.answer);
    // Count distractors used (excluding the correct answer which is also in options)
    const distractorCount = options.filter(o => o !== item.answer && item.distractors?.includes(o)).length;
    expect(distractorCount).toBe(3);
  });

  it('fills from other items when not enough distractors', () => {
    const set = makeSet('vocab');
    const item = set.items[0];
    const { options, correctIndex } = buildChoicesForItem(set, item, 4);
    expect(options.length).toBe(4);
    expect(options[correctIndex]).toBe(item.answer);
  });
});

describe('blankTheWord', () => {
  it('blanks the target word when found as whole word', () => {
    const result = blankTheWord('The cat sat on the mat.', 'cat');
    expect(result.sentence).toBe('The _____ sat on the mat.');
    expect(result.answers).toEqual(['cat']);
  });

  it('blanks case-insensitively', () => {
    const result = blankTheWord('The CAT sat.', 'cat');
    expect(result.sentence).toBe('The _____ sat.');
  });

  it('falls back to substring match', () => {
    const result = blankTheWord('The catastrophic event.', 'cat');
    expect(result.sentence).toBe('The _____astrophic event.');
  });

  it('appends blank when not found', () => {
    const result = blankTheWord('No match here.', 'cat');
    expect(result.sentence).toBe('No match here. _____');
  });

  it('handles empty sentence', () => {
    const result = blankTheWord('', 'cat');
    expect(result.sentence).toBe('_____');
  });

  it('handles empty target', () => {
    const result = blankTheWord('Some sentence.', '');
    expect(result.sentence).toBe('Some sentence.');
  });
});

describe('gradeAnswer', () => {
  const baseQuestion: SessionQuestion = {
    itemId: 'item1',
    type: 'typedRecall',
    prompt: 'What is it?',
    answer: 'Canberra',
    contentType: 'facts',
  };

  it('grades multiple choice correctly', () => {
    const mcQuestion: SessionQuestion = {
      ...baseQuestion,
      type: 'multipleChoice',
      answer: ['Sydney', 'Canberra', 'Melbourne', 'Perth'],
      correctIndex: 1,
    };
    expect(gradeAnswer(mcQuestion, 1).correct).toBe(true);
    expect(gradeAnswer(mcQuestion, 0).correct).toBe(false);
  });

  it('grades typed recall as correct for exact match', () => {
    expect(gradeAnswer(baseQuestion, 'Canberra').correct).toBe(true);
    expect(gradeAnswer(baseQuestion, 'canberra').correct).toBe(true);
  });

  it('grades typed recall as close for small typo', () => {
    const result = gradeAnswer(baseQuestion, 'canbera');
    expect(result.correct).toBe(true);
    expect(result.wasClose).toBe(true);
    expect(result.showExact).toBe('Canberra');
  });

  it('grades typed recall as wrong for large typo', () => {
    expect(gradeAnswer(baseQuestion, 'Sydney').correct).toBe(false);
  });

  it('accepts alternatives with slash', () => {
    const q: SessionQuestion = { ...baseQuestion, answer: 'color / colour' };
    expect(gradeAnswer(q, 'colour').correct).toBe(true);
    expect(gradeAnswer(q, 'color').correct).toBe(true);
  });

  it('grades true/false correctly', () => {
    const tfQuestion: SessionQuestion = {
      ...baseQuestion,
      type: 'trueFalse',
      prompt: 'Canberra',
      answer: true,
    };
    expect(gradeAnswer(tfQuestion, true).correct).toBe(true);
    expect(gradeAnswer(tfQuestion, false).correct).toBe(false);
  });

  it('grades fill blank same as typed recall', () => {
    const fbQuestion: SessionQuestion = { ...baseQuestion, type: 'fillBlank', blankSentence: 'The capital is _____' };
    expect(gradeAnswer(fbQuestion, 'Canberra').correct).toBe(true);
  });

  it('grades code output same as typed recall', () => {
    const coQuestion: SessionQuestion = { ...baseQuestion, type: 'codeOutput', prompt: 'print(2+2)', answer: '4' };
    expect(gradeAnswer(coQuestion, '4').correct).toBe(true);
  });
});

describe('isEasyAnswer', () => {
  it('returns false for incorrect answers', () => {
    expect(isEasyAnswer(false, 100)).toBe(false);
  });

  it('returns true for high confidence', () => {
    expect(isEasyAnswer(true, 10000, 4)).toBe(true);
    expect(isEasyAnswer(true, 10000, 5)).toBe(true);
  });

  it('returns true for fast correct answers', () => {
    expect(isEasyAnswer(true, 2000)).toBe(true);
    expect(isEasyAnswer(true, 2999)).toBe(true);
  });

  it('returns false for slow correct answers', () => {
    expect(isEasyAnswer(true, 3000)).toBe(false);
    expect(isEasyAnswer(true, 5000)).toBe(false);
  });
});

describe('requeueItem', () => {
  it('moves item later in queue', () => {
    const queue = ['a', 'b', 'c', 'd', 'e'];
    const result = requeueItem(queue, 'b', 2);
    expect(result).toEqual(['a', 'c', 'd', 'b', 'e']);
  });

  it('handles requeue at end', () => {
    const queue = ['a', 'b', 'c'];
    const result = requeueItem(queue, 'c', 3);
    expect(result).toEqual(['a', 'b', 'c']);
  });

  it('returns original queue if item not found', () => {
    const queue = ['a', 'b', 'c'];
    expect(requeueItem(queue, 'x')).toEqual(queue);
  });
});

describe('detectLeeches', () => {
  it('detects items with many lapses', () => {
    const set = makeSet('vocab');
    const records = new Map<string, MasteryRecord>();
    records.set(set.items[0].id, makeRecord({ seen: 10, correct: 5, wrong: 5, lapses: 3, box: 2 }));
    records.set(set.items[1].id, makeRecord({ seen: 5, correct: 4, wrong: 1, lapses: 0, box: 3 }));

    const leeches = detectLeeches(set, records, 2, 0.6);
    expect(leeches.length).toBe(1);
    expect(leeches[0].itemId).toBe(set.items[0].id);
    expect(leeches[0].lapses).toBe(3);
  });

  it('detects items with low accuracy', () => {
    const set = makeSet('vocab');
    const records = new Map<string, MasteryRecord>();
    records.set(set.items[0].id, makeRecord({ seen: 10, correct: 4, wrong: 6, lapses: 1, box: 2 }));

    const leeches = detectLeeches(set, records, 2, 0.6);
    expect(leeches.length).toBe(1);
    expect(leeches[0].accuracy).toBe(0.4);
  });

  it('ignores items with too few attempts', () => {
    const set = makeSet('vocab');
    const records = new Map<string, MasteryRecord>();
    records.set(set.items[0].id, makeRecord({ seen: 2, correct: 0, wrong: 2, lapses: 2, box: 0 }));

    const leeches = detectLeeches(set, records, 2, 0.6);
    expect(leeches.length).toBe(0);
  });

  it('sorts by lapses desc then accuracy asc', () => {
    const set = makeSet('vocab');
    const records = new Map<string, MasteryRecord>();
    records.set(set.items[0].id, makeRecord({ seen: 10, correct: 5, wrong: 5, lapses: 2, box: 2 }));
    records.set(set.items[1].id, makeRecord({ seen: 10, correct: 3, wrong: 7, lapses: 2, box: 2 }));
    records.set(set.items[2].id, makeRecord({ seen: 10, correct: 6, wrong: 4, lapses: 3, box: 2 }));

    const leeches = detectLeeches(set, records, 2, 0.6);
    expect(leeches[0].itemId).toBe(set.items[2].id); // 3 lapses first
    expect(leeches[1].itemId).toBe(set.items[1].id); // 2 lapses, lower accuracy
    expect(leeches[2].itemId).toBe(set.items[0].id); // 2 lapses, higher accuracy
  });
});

describe('buildForecast', () => {
  it('creates 7-day buckets', () => {
    const set = makeSet('vocab');
    const records = new Map<string, MasteryRecord>();
    const now = Date.now();
    records.set(set.items[0].id, makeRecord({ seen: 1, due: now + 86_400_000, box: 2 }));
    records.set(set.items[1].id, makeRecord({ seen: 1, due: now + 2 * 86_400_000, box: 2 }));

    const forecast = buildForecast(set, records);
    expect(forecast.length).toBe(7);
    expect(forecast[0].count).toBe(0); // today
    expect(forecast[1].count).toBe(1); // tomorrow
    expect(forecast[2].count).toBe(1); // day after
  });

  it('ignores new items without due date', () => {
    const set = makeSet('vocab');
    const records = new Map<string, MasteryRecord>();
    records.set(set.items[0].id, makeRecord({ seen: 0, due: Date.now(), box: 0 }));

    const forecast = buildForecast(set, records);
    expect(forecast.every(b => b.count === 0)).toBe(true);
  });
});

describe('getMemoryStrength', () => {
  it('returns 0 for new items', () => {
    expect(getMemoryStrength(undefined)).toBe(0);
    expect(getMemoryStrength(makeRecord({ seen: 0 }))).toBe(0);
  });

  it('returns higher for mastered', () => {
    const mastered = makeRecord({ box: 5, seen: 10, correct: 9, wrong: 1, streak: 5 });
    const learning = makeRecord({ box: 1, seen: 3, correct: 2, wrong: 1, streak: 1 });
    expect(getMemoryStrength(mastered)).toBeGreaterThan(getMemoryStrength(learning));
  });
});

describe('session queue', () => {
  it('creates initial state', () => {
    const state = createSessionQueue(['a', 'b', 'c']);
    expect(state.queue).toEqual(['a', 'b', 'c']);
    expect(state.currentIndex).toBe(0);
    expect(state.correct).toBe(0);
    expect(state.wrong).toBe(0);
  });

  it('gets current item', () => {
    const state = createSessionQueue(['a', 'b', 'c']);
    expect(getCurrentItemId(state)).toBe('a');
    state.currentIndex = 1;
    expect(getCurrentItemId(state)).toBe('b');
    state.currentIndex = 3;
    expect(getCurrentItemId(state)).toBeNull();
  });

  it('advances on correct', () => {
    const state = createSessionQueue(['a', 'b', 'c']);
    const { itemId, requeued } = advanceSession(state, true);
    expect(itemId).toBe('b');
    expect(requeued).toBe(false);
    expect(state.currentIndex).toBe(1);
    expect(state.correct).toBe(0); // advanceSession doesn't update counters
  });

  it('requeues on wrong', () => {
    const state = createSessionQueue(['a', 'b', 'c', 'd', 'e']);
    const { itemId, requeued } = advanceSession(state, false);
    expect(itemId).toBe('a');
    expect(requeued).toBe(true);
    expect(state.currentIndex).toBe(0); // Stayed at 0 because item was requeued
    expect(state.queue[3]).toBe('a'); // Requeued at offset 3
  });
});
