import { describe, it, expect } from 'vitest';
import {
  bankStats,
  bankToCSV,
  bankToJSON,
  buildSession,
  emptyProgress,
  filterBanks,
  fromQuizQuestions,
  isWeak,
  makeCustomBank,
  normalizeQuestion,
  parseCSV,
  parseImport,
  questionsFromCSV,
  questionsFromJSON,
  recordSession,
  searchQuestions,
  weakQuestions,
  type Question,
} from '../../src/features/qbank/banks.js';
import { sanitizeBanks, sanitizeProgress, sanitizeTicks } from '../../src/features/qbank/store.js';
import type { QuizQuestion } from '../../src/core/types.js';

const mc = (q: string, o: string[], a: string): Question => ({ q, type: 'choice', o, a });
const seq = (...v: number[]) => {
  let i = 0;
  return () => v[i++ % v.length];
};

describe('normalizeQuestion', () => {
  it('accepts old {q,o,a} and alias keys', () => {
    expect(normalizeQuestion({ q: '2+2', o: ['3', '4'], a: '4' }).question).toMatchObject({ type: 'choice', a: '4' });
    expect(normalizeQuestion({ question: '2+2', options: ['3', '4'], answer: '4' }).question?.type).toBe('choice');
  });

  it('rejects an answer that is not among the options', () => {
    const r = normalizeQuestion({ q: 'x', o: ['a', 'b'], a: 'c' });
    expect(r.question).toBeUndefined();
    expect(r.error).toMatch(/not one of the options/);
  });

  it('repairs case/whitespace mismatches and letter answers', () => {
    expect(normalizeQuestion({ q: 'x', o: ['Paris', 'Rome'], a: '  paris ' }).question?.a).toBe('Paris');
    expect(normalizeQuestion({ q: 'x', o: ['Paris', 'Rome'], a: 'B' }).question?.a).toBe('Rome');
  });

  it('dedupes options and falls back to written/fill without them', () => {
    expect(normalizeQuestion({ q: 'x', o: ['a', 'a', 'b'], a: 'a' }).question?.o).toEqual(['a', 'b']);
    expect(normalizeQuestion({ q: 'x', o: ['a', 'a'], a: 'a' }).question?.type).toBe('written');
    expect(normalizeQuestion({ q: 'Capital is ____', a: 'Paris' }).question?.type).toBe('fill');
    expect(normalizeQuestion({ q: 'Explain', a: 'because' }).question?.type).toBe('written');
  });

  it('rejects missing text or answer', () => {
    expect(normalizeQuestion({ a: 'x' }).error).toMatch(/question/);
    expect(normalizeQuestion({ q: 'x' }).error).toMatch(/answer/);
    expect(normalizeQuestion(null).error).toBeDefined();
  });
});

describe('CSV', () => {
  it('parses quoted fields, escaped quotes, CRLF and embedded newlines', () => {
    const rows = parseCSV('a,"b,c","say ""hi"""\r\n"line\nbreak",x,y\n');
    expect(rows).toEqual([
      ['a', 'b,c', 'say "hi"'],
      ['line\nbreak', 'x', 'y'],
    ]);
  });

  it('imports with header aliases', () => {
    const csv = 'prompt,optA,optB,optC,correct\nCapital of France?,Paris,Rome,Madrid,Paris\n"Say ""hi"", then?",x,y,z,y';
    const r = questionsFromCSV(csv);
    expect(r.errors).toEqual([]);
    expect(r.questions).toHaveLength(2);
    expect(r.questions[0]).toMatchObject({ q: 'Capital of France?', o: ['Paris', 'Rome', 'Madrid'], a: 'Paris' });
    expect(r.questions[1].q).toBe('Say "hi", then?');
  });

  it('reports bad rows and a missing header', () => {
    const r = questionsFromCSV('question,optionA,optionB,answer\nq1,a,b,z\nq2,a,b,a');
    expect(r.questions).toHaveLength(1);
    expect(r.errors).toHaveLength(1);
    expect(questionsFromCSV('foo,bar\n1,2').errors[0]).toMatch(/header/);
    expect(questionsFromCSV('').errors).toHaveLength(1);
  });

  it('supports a pipe-separated options column and no-option rows', () => {
    const r = questionsFromCSV('question,options,answer,type\nPick,a|b|c,b,\nFill ____,,x,fill');
    expect(r.questions[0].o).toEqual(['a', 'b', 'c']);
    expect(r.questions[1].type).toBe('fill');
  });

  it('round-trips through bankToCSV', () => {
    const qs: Question[] = [
      mc('Has, comma "quote"', ['a,1', 'b"2'], 'b"2'),
      { q: 'Fill ____', type: 'fill', o: null, a: 'x' },
    ];
    const back = questionsFromCSV(bankToCSV({ questions: qs }));
    expect(back.errors).toEqual([]);
    expect(back.questions).toEqual(qs);
  });
});

describe('JSON', () => {
  it('imports arrays, wrapped banks and single objects', () => {
    expect(questionsFromJSON('[{"q":"x","o":["a","b"],"a":"a"}]').questions).toHaveLength(1);
    const wrapped = questionsFromJSON('{"name":"N","subject":"S","questions":[{"q":"x","a":"y"}]}');
    expect(wrapped).toMatchObject({ name: 'N', subject: 'S' });
    expect(wrapped.questions).toHaveLength(1);
    expect(questionsFromJSON('{"q":"x","a":"y"}').questions).toHaveLength(1);
  });

  it('reports invalid JSON and duplicates', () => {
    expect(questionsFromJSON('{oops').errors[0]).toMatch(/valid JSON/);
    const r = questionsFromJSON('[{"q":"x","a":"1"},{"q":"x","a":"2"}]');
    expect(r.questions).toHaveLength(1);
    expect(r.errors[0]).toMatch(/duplicate/);
  });

  it('parseImport detects the format and round-trips bankToJSON', () => {
    expect(parseImport('   ').errors).toHaveLength(1);
    expect(parseImport('question,answer\nq,a').questions).toHaveLength(1);
    const qs = [mc('x', ['a', 'b'], 'a')];
    const back = parseImport(bankToJSON({ name: 'n', subject: 's', exam: 'e', questions: qs }));
    expect(back.questions).toEqual(qs);
    expect(back.name).toBe('n');
  });
});

describe('search + filter', () => {
  const banks = [
    makeCustomBank('a', { name: 'Algebra', subject: 'Math', exam: 'SAT', desc: 'equations', questions: [mc('Solve x+1=2', ['1', '2'], '1')] }),
    makeCustomBank('b', { name: 'Biology', subject: 'Science', exam: 'IB', questions: [mc('Powerhouse of the cell?', ['Nucleus', 'Mitochondria'], 'Mitochondria')] }),
  ];

  it('filters banks by words, exam and subject', () => {
    expect(filterBanks(banks, { query: 'alg' }).map(b => b.id)).toEqual(['a']);
    expect(filterBanks(banks, { query: 'sat math' }).map(b => b.id)).toEqual(['a']);
    expect(filterBanks(banks, { exam: 'IB' }).map(b => b.id)).toEqual(['b']);
    expect(filterBanks(banks, { subject: 'Nope' })).toEqual([]);
    expect(filterBanks(banks, {})).toHaveLength(2);
  });

  it('searches questions and answers', () => {
    expect(searchQuestions(banks, 'mitochondria')).toHaveLength(1);
    expect(searchQuestions(banks, 'x+1')[0].bank.id).toBe('a');
    expect(searchQuestions(banks, '')).toEqual([]);
    expect(searchQuestions(banks, 'e', 1)).toHaveLength(1);
  });
});

describe('sessions', () => {
  const qs = [1, 2, 3, 4, 5].map(i => mc(`q${i}`, ['a', 'b', 'c'], 'a'));

  it('limits count and keeps each question intact', () => {
    const s = buildSession(qs, { count: 3 });
    expect(s).toHaveLength(3);
    for (const x of s) expect([...x.options!].sort()).toEqual(['a', 'b', 'c']);
  });

  it('is deterministic with an injected rng and can skip shuffling', () => {
    const a = buildSession(qs, { rng: seq(0.1, 0.9, 0.5) });
    const b = buildSession(qs, { rng: seq(0.1, 0.9, 0.5) });
    expect(a.map(x => x.question.q)).toEqual(b.map(x => x.question.q));
    const plain = buildSession(qs, { shuffleQuestions: false, shuffleOptions: false });
    expect(plain.map(x => x.question.q)).toEqual(['q1', 'q2', 'q3', 'q4', 'q5']);
    expect(plain[0].options).toEqual(['a', 'b', 'c']);
  });

  it('gives null options for non-choice questions', () => {
    expect(buildSession([{ q: 'x', type: 'written', o: null, a: 'y' }])[0].options).toBeNull();
  });
});

describe('progress', () => {
  const bank = { questions: [mc('q1', ['a', 'b'], 'a'), mc('q2', ['a', 'b'], 'a'), mc('q3', ['a', 'b'], 'a')] };

  it('records a session and accumulates without mutating the input', () => {
    const p1 = recordSession(undefined, [{ key: 'q1', correct: true }, { key: 'q2', correct: false }], 2, 50, 1000);
    expect(p1).toMatchObject({ attempts: 1, correct: 1, total: 2, lastPct: 50, bestPct: 50, lastAt: 1000 });
    const p2 = recordSession(p1, [{ key: 'q1', correct: true }, { key: 'q2', correct: false }], 2, 50, 2000);
    expect(p2).toMatchObject({ attempts: 2, correct: 2, total: 4 });
    expect(p2.byQuestion.q2).toEqual({ correct: 0, tried: 2 });
    expect(p1.byQuestion.q2).toEqual({ correct: 0, tried: 1 });
  });

  it('tracks best percent and counts unanswered in the total', () => {
    const p1 = recordSession(undefined, [{ key: 'q1', correct: true }], 3, 90);
    const p2 = recordSession(p1, [], 3, 20);
    expect(p2.bestPct).toBe(90);
    expect(p2.lastPct).toBe(20);
    expect(p2.total).toBe(6);
  });

  it('flags weak questions: tried >= 2 and under 50% right', () => {
    expect(isWeak({ correct: 0, tried: 1 })).toBe(false);
    expect(isWeak({ correct: 1, tried: 2 })).toBe(false);
    expect(isWeak({ correct: 0, tried: 2 })).toBe(true);
    expect(isWeak({ correct: 1, tried: 3 })).toBe(true);
    expect(isWeak(undefined)).toBe(false);
  });

  it('computes weak questions and bank stats', () => {
    const p = {
      ...emptyProgress(),
      attempts: 3,
      correct: 5,
      total: 8,
      byQuestion: { q1: { correct: 3, tried: 3 }, q2: { correct: 0, tried: 3 }, q3: { correct: 1, tried: 1 } },
    };
    expect(weakQuestions(bank, p).map(q => q.q)).toEqual(['q2']);
    expect(weakQuestions(bank, undefined)).toEqual([]);
    expect(bankStats(bank, p)).toEqual({ questions: 3, seen: 3, mastered: 1, weak: 1, accuracy: 63, coverage: 100 });
    expect(bankStats(bank, undefined)).toMatchObject({ seen: 0, accuracy: null, coverage: 0 });
  });
});

describe('online adapter', () => {
  const base = { subject: 'S', topic: 'T', difficulty: 'easy' as const };

  it('handles the Open Trivia shape (index answer)', () => {
    const q: QuizQuestion = { ...base, id: '1', question: 'Q?', type: 'multiple', options: ['x', 'y', 'z'], correctAnswer: 1 };
    expect(fromQuizQuestions([q])[0]).toMatchObject({ type: 'choice', a: 'y', o: ['x', 'y', 'z'] });
  });

  it('handles the starter shape (options exclude the answer)', () => {
    const q: QuizQuestion = { ...base, id: '2', question: 'Q?', type: 'multiple', options: ['a', 'b', 'c'], correctAnswer: 'd' };
    const out = fromQuizQuestions([q])[0];
    expect(out.a).toBe('d');
    expect([...out.o!].sort()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('maps true/false and written, and skips unusable items', () => {
    const tf: QuizQuestion = { ...base, id: '3', question: 'T?', type: 'truefalse', options: ['True', 'False'], correctAnswer: 'True' };
    const w: QuizQuestion = { ...base, id: '4', question: 'W?', type: 'written', correctAnswer: ['one', 'two'] };
    const bad: QuizQuestion = { ...base, id: '5', question: 'B?', type: 'multiple', options: ['a'], correctAnswer: 9 };
    const out = fromQuizQuestions([tf, w, bad]);
    expect(out).toHaveLength(2);
    expect(out[0].type).toBe('choice');
    expect(out[1]).toMatchObject({ type: 'written', a: 'one / two' });
  });
});

describe('store sanitisers (corrupt data never throws)', () => {
  it('sanitizeProgress clamps and drops junk', () => {
    const out = sanitizeProgress({
      good: { attempts: 2, correct: 3, total: 4, lastPct: 50, byQuestion: { q: { correct: 9, tried: 2 }, bad: 'x' } },
      junk: 5,
    });
    expect(Object.keys(out)).toEqual(['good']);
    expect(out.good.byQuestion).toEqual({ q: { correct: 2, tried: 2 } });
    expect(sanitizeProgress(null)).toEqual({});
    expect(sanitizeProgress('x')).toEqual({});
  });

  it('sanitizeBanks re-validates questions and ids', () => {
    const out = sanitizeBanks([
      { id: 'c1', name: 'N', questions: [{ q: 'x', o: ['a', 'b'], a: 'a' }, { q: 'bad', o: ['a', 'b'], a: 'z' }] },
      { id: 'c1', name: 'dup' },
      { name: 'no id' },
      null,
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].questions).toHaveLength(1);
    expect(out[0].custom).toBe(true);
    expect(sanitizeBanks({})).toEqual([]);
  });

  it('sanitizeTicks keeps unique strings', () => {
    expect(sanitizeTicks(['a', 'a', 3, 'b'])).toEqual(['a', 'b']);
    expect(sanitizeTicks(undefined)).toEqual([]);
  });
});
