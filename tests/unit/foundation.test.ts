import { describe, it, expect, beforeEach } from 'vitest';
import { gradeTyped, levenshtein, esc, shuffle } from '../../src/core/util';
import { parseText, parseJSON, labelFromFilename, toTSV } from '../../src/core/importers';
import { buildChoices, newItem, type StudySet } from '../../src/core/library';
import { mastery } from '../../src/core/mastery';
import { db } from '../../src/core/db';

const set = (n = 6): StudySet => ({
  id: 's1',
  title: 't',
  type: 'facts',
  source: 'manual',
  createdAt: 0,
  updatedAt: 0,
  items: Array.from({ length: n }, (_, i) => newItem({ prompt: `q${i}`, answer: `a${i}` })),
});

describe('util', () => {
  it('levenshtein', () => {
    expect(levenshtein('kitten', 'sitting')).toBe(3);
    expect(levenshtein('', 'abc')).toBe(3);
  });
  it('gradeTyped tolerates small typos but not on short words', () => {
    expect(gradeTyped('Canberra', 'canberra')).toBe('correct');
    expect(gradeTyped('Canberra', 'canbera')).toBe('close');
    expect(gradeTyped('cat', 'cut')).toBe('wrong');
    expect(gradeTyped('color / colour', 'colour')).toBe('correct');
    expect(gradeTyped('café', 'cafe')).toBe('correct');
    expect(gradeTyped('x', '')).toBe('wrong');
  });
  it('esc escapes html', () => {
    expect(esc('<a href="x">&</a>')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
  });
  it('shuffle keeps elements', () => {
    expect(shuffle([1, 2, 3, 4]).sort()).toEqual([1, 2, 3, 4]);
  });
});

describe('importers', () => {
  it('parses tab separated with example column', () => {
    const r = parseText('cat\tgato\tEl gato duerme\ndog\tperro');
    expect(r.items).toHaveLength(2);
    expect(r.items[0].example).toBe('El gato duerme');
  });
  it('parses CSV with quotes and header', () => {
    const r = parseText('term,definition\n"a, b",c\nx,y');
    expect(r.items.map(i => i.prompt)).toEqual(['a, b', 'x']);
  });
  it('parses Q/A blocks', () => {
    const r = parseText('Q: 2+2?\nA: 4\nQ: capital of France\nA: Paris');
    expect(r.items).toHaveLength(2);
    expect(r.items[1].answer).toBe('Paris');
  });
  it('parses "term - definition" and counts skipped lines', () => {
    const r = parseText('big - large\nnonsense');
    expect(r.items).toHaveLength(1);
    expect(r.skipped).toBe(1);
  });
  it('parses JSON in several shapes', () => {
    expect(parseJSON('[{"front":"a","back":"b"}]').items).toHaveLength(1);
    expect(parseJSON('{"items":[{"term":"a","definition":"b"},{"x":1}]}').skipped).toBe(1);
    expect(parseJSON('not json').format).toBe('invalid JSON');
  });
  it('labels from filenames', () => {
    expect(labelFromFilename('left-ventricle_2.png')).toBe('Left ventricle 2');
  });
  it('exports TSV', () => {
    expect(toTSV(set(2))).toBe('q0\ta0\t\nq1\ta1\t');
  });
});

describe('buildChoices', () => {
  it('includes the right answer once, with distinct options', () => {
    const s = set(8);
    const c = buildChoices(s, s.items[3]);
    expect(c.options).toHaveLength(4);
    expect(c.options[c.correctIndex]).toBe('a3');
    expect(new Set(c.options).size).toBe(4);
  });
  it('degrades gracefully for tiny sets', () => {
    const s = set(2);
    expect(buildChoices(s, s.items[0]).options).toHaveLength(2);
  });
});

describe('mastery', () => {
  beforeEach(async () => {
    await db.clear('mastery');
    mastery.invalidate();
  });
  it('promotes on correct, demotes on wrong, and builds a queue', async () => {
    const s = set(4);
    const id = s.items[0].id;
    let r = await mastery.record(s.id, id, { correct: true });
    expect(r.box).toBe(1);
    r = await mastery.record(s.id, id, { correct: true });
    expect(r.box).toBe(2);
    r = await mastery.record(s.id, id, { correct: false });
    expect(r.box).toBe(0);
    expect(r.lapses).toBe(1);

    const recs = await mastery.load(s.id);
    const sum = mastery.summary(s, recs);
    expect(sum.new).toBe(3);
    expect(sum.learning).toBe(1);
    const q = mastery.queue(s, recs, 10);
    expect(q[0]).toBe(id); // due learning item comes first
    expect(q).toHaveLength(4);
  });
  it('limits brand-new items per queue', async () => {
    const s = set(20);
    const q = mastery.queue(s, await mastery.load(s.id), 50, { maxNew: 5, includeFuture: false });
    expect(q).toHaveLength(5);
  });
});
