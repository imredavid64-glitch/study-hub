import { describe, expect, it } from 'vitest';
import { chunkText } from '../../src/features/notebooks/chunker';
import { search, tokenize } from '../../src/features/notebooks/retrieval';
import {
  buildMessages,
  renderAnswerHtml,
  resolveCitations,
  stripCitations,
  toPassages,
} from '../../src/features/notebooks/grounding';
import { joinPages, pageTextFromItems, fromPastedText, ExtractError } from '../../src/features/notebooks/extract';
import type { Chunk } from '../../src/features/notebooks/types';

const para = (s: string, n: number) => Array.from({ length: n }, (_, i) => `${s} sentence number ${i}.`).join(' ');

describe('chunker', () => {
  it('keeps exact offsets into the source text', () => {
    const text = [para('Mitochondria produce ATP', 30), para('Ribosomes build protein', 30), 'Short tail.'].join('\n\n');
    const chunks = chunkText(text, 's1');
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(text.slice(c.start, c.end)).toBe(c.text);
      expect(c.id).toBe(`s1:${c.index}`);
    }
  });

  it('assigns pages from pageStarts', () => {
    const p1 = para('Page one content', 8);
    const p2 = para('Page two content', 8);
    const text = p1 + '\n\n' + p2;
    const chunks = chunkText(text, 's2', { pageStarts: [0, p1.length + 2], target: 200, max: 300 });
    expect(chunks[0].page).toBe(1);
    expect(chunks[chunks.length - 1].page).toBe(2);
  });

  it('handles empty input', () => {
    expect(chunkText('', 's3')).toEqual([]);
  });
});

describe('retrieval', () => {
  const mk = (id: number, text: string): Chunk => ({ id: `s:${id}`, sourceId: 's', index: id, start: 0, end: text.length, text });
  const chunks = [
    mk(0, 'Photosynthesis converts light energy into chemical energy in chloroplasts.'),
    mk(1, 'The French Revolution began in 1789 and reshaped European politics.'),
    mk(2, 'Mitochondria are the powerhouse of the cell and produce ATP.'),
  ];

  it('ranks the relevant chunk first', () => {
    expect(search(chunks, 'what do mitochondria produce')[0].chunk.id).toBe('s:2');
    expect(search(chunks, 'when did the revolution begin')[0].chunk.id).toBe('s:1');
  });

  it('stems plurals', () => {
    expect(tokenize('chloroplast')).toEqual(tokenize('chloroplasts'));
  });

  it('returns nothing for stopword-only or unmatched queries', () => {
    expect(search(chunks, 'what is the')).toEqual([]);
    expect(search(chunks, 'quantum chromodynamics')).toEqual([]);
  });
});

describe('grounding', () => {
  const chunk = (n: number): Chunk => ({ id: `s:${n}`, sourceId: 's', index: n, start: n * 10, end: n * 10 + 5, text: `passage ${n}` });
  const passages = [1, 2, 3, 4].map(n => ({ n, chunk: chunk(n), sourceTitle: 'Doc' }));

  it('renumbers citations by first appearance and drops invalid ones', () => {
    const r = resolveCitations('Fact A [4]. Fact B [2][9]. Fact C [4]. Bogus [7].', passages);
    expect(r.text).toBe('Fact A [1]. Fact B [2]. Fact C [1]. Bogus.');
    expect(r.citations.map(c => c.chunkId)).toEqual(['s:4', 's:2']);
    expect(r.citations.map(c => c.n)).toEqual([1, 2]);
  });

  it('escapes HTML and only links valid citation numbers', () => {
    const out = renderAnswerHtml('<img src=x onerror=alert(1)> **bold** [1] [5]', new Set([1]));
    expect(out).not.toContain('<img');
    expect(out).toContain('&lt;img');
    expect(out).toContain('<strong>bold</strong>');
    expect(out).toContain('data-cite="1"');
    expect(out).not.toContain('data-cite="5"');
  });

  it('renders bullet lists', () => {
    expect(renderAnswerHtml('- a\n- b', new Set())).toContain('<ul');
  });

  it('strips markers', () => {
    expect(stripCitations('One [1] two [2][3].')).not.toMatch(/\[\d/);
  });

  it('builds numbered context and bounded history', () => {
    const history = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? ('assistant' as const) : ('user' as const), content: `h${i}` }));
    const msgs = buildMessages('Q?', passages, history);
    const last = msgs[msgs.length - 1];
    expect(last.role).toBe('user');
    expect(last.content).toContain('[1]');
    expect(last.content).toContain('Q?');
    expect(msgs.length).toBeLessThanOrEqual(9);
  });

  it('respects the passage budget', () => {
    const big = Array.from({ length: 10 }, (_, i) => ({
      chunk: { ...chunk(i), text: 'x'.repeat(5000) },
      sourceTitle: 'Doc',
    }));
    const p = toPassages(big, 12000);
    expect(p.length).toBeLessThan(10);
    expect(p.length).toBeGreaterThan(0);
    expect(p.map(x => x.n)).toEqual(p.map((_, i) => i + 1));
  });
});

describe('extract helpers', () => {
  it('joins pdf pages with start offsets', () => {
    const { text, pageStarts } = joinPages(['alpha', 'beta']);
    expect(pageStarts).toHaveLength(2);
    expect(text.slice(pageStarts[1]).startsWith('beta')).toBe(true);
  });

  it('keeps line breaks from pdf text items', () => {
    expect(pageTextFromItems([{ str: 'Hello', hasEOL: true }, { str: 'world' }])).toBe('Hello\nworld');
  });

  it('rejects text that is too short', () => {
    expect(() => fromPastedText('hi')).toThrow(ExtractError);
  });

  it('titles pasted text', () => {
    const ex = fromPastedText('A decent opening line\nthen plenty more words follow after it here.');
    expect(ex.kind).toBe('text');
    expect(ex.title.length).toBeGreaterThan(0);
  });
});
