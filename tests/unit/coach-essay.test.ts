import { describe, expect, it } from 'vitest';
import {
  analyzeEssayHeuristic,
  applyRubric,
  buildEssayPrompt,
  makeEssayRecord,
  normalizeEssayRecords,
  parseEssayAI,
  pushEssayRecord,
  MAX_ESSAY_RECORDS,
} from '../../src/features/coach/essay';

const GOOD = `Social media has changed how teenagers communicate, and schools should teach digital literacy because the benefits depend on how it is used.

First, research shows that students who use social platforms for study groups perform better. According to a 2022 survey (Smith, 2022), 68% of students said online groups helped them revise. For example, one class shared notes and raised its average grade by 12 points.

However, the risks are real. Studies link late-night scrolling to poor sleep, and the data suggest a drop in concentration the next day. Therefore, schools must teach students to manage their time online.

In conclusion, social media is neither good nor bad by itself. Schools should teach digital literacy so that students gain the benefits and avoid the harm.`;

const WEAK = 'i think social media is very bad. it is really bad for things and stuff. lots of people use it a lot and it is just bad and basically everyone knows it is bad.';

describe('analyzeEssayHeuristic', () => {
  it('scores a structured, evidenced essay well and finds the thesis', () => {
    const f = analyzeEssayHeuristic(GOOD);
    expect(f.criteria.map(c => c.id)).toEqual(['thesis', 'structure', 'evidence', 'clarity']);
    const by = Object.fromEntries(f.criteria.map(c => [c.id, c]));
    expect(by.thesis.score).toBeGreaterThanOrEqual(7);
    expect(by.thesis.comment).toContain('digital literacy');
    expect(by.structure.score).toBeGreaterThanOrEqual(7);
    expect(by.evidence.score).toBeGreaterThanOrEqual(7);
    expect(f.overall).toBeGreaterThanOrEqual(70);
    expect(f.stats.paragraphs).toBe(4);
    expect(f.strengths.length).toBeGreaterThan(0);
  });

  it('scores a weak text lower on every axis and gives concrete advice', () => {
    const good = analyzeEssayHeuristic(GOOD);
    const weak = analyzeEssayHeuristic(WEAK);
    expect(weak.overall).toBeLessThan(good.overall - 20);
    const by = Object.fromEntries(weak.criteria.map(c => [c.id, c]));
    expect(by.thesis.score).toBeLessThanOrEqual(4);
    expect(by.evidence.score).toBeLessThanOrEqual(4);
    expect(by.clarity.comment).toMatch(/filler|Capitalise/);
    expect(weak.improvements.some(i => /thesis/i.test(i))).toBe(true);
  });

  it('flags very long sentences', () => {
    const long = `${'This sentence keeps going with many extra words '.repeat(9)}end. Another short one follows here today.`;
    const f = analyzeEssayHeuristic(long);
    expect(f.stats.longSentences).toBe(1);
    expect(f.criteria.find(c => c.id === 'clarity')!.comment).toMatch(/35 words|average/);
  });

  it('is deterministic and keeps scores within 0-10 / 0-100', () => {
    const a = analyzeEssayHeuristic(GOOD);
    expect(analyzeEssayHeuristic(GOOD)).toEqual(a);
    for (const c of a.criteria) expect(c.score >= 0 && c.score <= 10).toBe(true);
    expect(a.overall >= 0 && a.overall <= 100).toBe(true);
    expect(analyzeEssayHeuristic('').overall).toBeLessThanOrEqual(40);
  });
});

describe('applyRubric', () => {
  it('weights rows per assignment type and sums to the points possible', () => {
    const base = analyzeEssayHeuristic(GOOD, 'research');
    const r = applyRubric(base, 'research', 50);
    expect(r.rubric!.map(x => x.weight)).toEqual([20, 20, 40, 20]);
    expect(r.rubric!.reduce((s, x) => s + x.weight, 0)).toBe(100);
    expect(r.pointsPossible).toBe(50);
    expect(r.pointsEarned).toBeCloseTo((r.overall / 100) * 50, 0);
    expect(r.pointsEarned!).toBeLessThanOrEqual(50);
  });

  it('works without points and uses per-kind labels', () => {
    const r = applyRubric(analyzeEssayHeuristic(GOOD), 'presentation');
    expect(r.pointsPossible).toBeUndefined();
    expect(r.rubric![0].criterion).toBe('Main message');
  });
});

describe('parseEssayAI', () => {
  const baseline = analyzeEssayHeuristic(GOOD);
  const reply = (extra: Record<string, unknown> = {}) => ({
    overall: 72,
    summary: 'Good draft.',
    criteria: [
      { id: 'thesis', score: 8, comment: 'Clear.' },
      { id: 'structure', score: '7/10', comment: 'Fine.' },
      { id: 'evidence', score: 55, comment: 'Needs sources.' },
      { id: 'clarity', score: 99, comment: 'Crisp.' },
    ],
    strengths: ['Strong claim'],
    improvements: ['Add sources'],
    ...extra,
  });

  it('parses and clamps scores (percent-style values are scaled to 0-10)', () => {
    const f = parseEssayAI(reply(), baseline)!;
    expect(f.overall).toBe(72);
    expect(f.criteria.map(c => c.score)).toEqual([8, 7, 5.5, 9.9]);
    expect(f.stats).toEqual(baseline.stats);
    expect(f.strengths).toEqual(['Strong claim']);
  });

  it('accepts wrapped replies and criterion names in other words', () => {
    const f = parseEssayAI({ feedback: reply({ criteria: [{ criterion: 'Thesis statement', score: 6 }, { criterion: 'Organisation', score: 6 }, { criterion: 'Use of evidence', score: 6 }, { criterion: 'Language and clarity', score: 6 }] }) }, baseline)!;
    expect(f.criteria.map(c => c.id)).toEqual(['thesis', 'structure', 'evidence', 'clarity']);
  });

  it('fills one missing criterion from the baseline but rejects two missing', () => {
    const three = reply({ criteria: reply().criteria.slice(0, 3) });
    const f = parseEssayAI(three, baseline)!;
    expect(f.criteria[3].score).toBe(baseline.criteria[3].score);
    expect(parseEssayAI(reply({ criteria: reply().criteria.slice(0, 2) }), baseline)).toBeNull();
  });

  it('rejects junk', () => {
    expect(parseEssayAI(null, baseline)).toBeNull();
    expect(parseEssayAI('great essay!', baseline)).toBeNull();
    expect(parseEssayAI({ criteria: 'none' }, baseline)).toBeNull();
    expect(parseEssayAI({ criteria: [{ id: 'thesis', score: 'high' }] }, baseline)).toBeNull();
  });

  it('falls back to computed overall/summary when the model omits them', () => {
    const f = parseEssayAI(reply({ overall: undefined, summary: undefined }), baseline)!;
    expect(f.overall).toBeGreaterThan(0);
    expect(f.summary.length).toBeGreaterThan(10);
  });
});

describe('buildEssayPrompt', () => {
  it('truncates very long text', () => {
    const p = buildEssayPrompt('word '.repeat(10_000), 'essay');
    expect(p.length).toBeLessThan(14_000);
    expect(p).toContain('[truncated]');
  });
});

describe('essay records', () => {
  const fb = analyzeEssayHeuristic(GOOD);

  it('creates, orders and caps history', () => {
    let list: ReturnType<typeof pushEssayRecord> = [];
    for (let i = 0; i < MAX_ESSAY_RECORDS + 5; i++) {
      list = pushEssayRecord(list, makeEssayRecord({ text: GOOD, mode: 'offline', variant: 'essay', feedback: fb, now: 1000 + i }));
    }
    expect(list).toHaveLength(MAX_ESSAY_RECORDS);
    expect(list[0].createdAt).toBeGreaterThan(list[1].createdAt);
  });

  it('uses the title or an excerpt', () => {
    expect(makeEssayRecord({ text: GOOD, title: ' My essay ', mode: 'ai', variant: 'rubric', feedback: fb }).title).toBe('My essay');
    expect(makeEssayRecord({ text: GOOD, mode: 'ai', variant: 'rubric', feedback: fb }).title.length).toBeLessThanOrEqual(50);
  });

  it('normalises stored data and drops corrupt entries', () => {
    const good = makeEssayRecord({ text: GOOD, mode: 'offline', variant: 'rubric', feedback: applyRubric(fb, 'essay', 40), now: 5 });
    const round = normalizeEssayRecords(JSON.parse(JSON.stringify([good, { id: 7 }, null, { id: 'x', feedback: { criteria: [] } }, 'junk'])));
    expect(round).toHaveLength(1);
    expect(round[0].feedback.rubric).toHaveLength(4);
    expect(round[0].feedback.pointsPossible).toBe(40);
    expect(normalizeEssayRecords('nope')).toEqual([]);
  });
});
