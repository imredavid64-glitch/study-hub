import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/features/notebooks/embeddings', () => ({
  hybridSearch: vi.fn(async (chunks: any[]) => chunks.map(c => ({ chunk: c.chunk, score: 1, sourceTitle: c.sourceTitle }))),
  isAvailable: vi.fn(async () => false),
  ensureEmbeddings: vi.fn(async () => {}),
}));

import { AIUnavailableError } from '../../src/core/ai';
import { library } from '../../src/core/library';
import { chunkText } from '../../src/features/notebooks/chunker';
import {
  CardsFormatError,
  MAX_CARDS,
  addDistractors,
  buildCardsPrompt,
  clampCount,
  dedupeCards,
  fitPassages,
  generateCards,
  generateOffline,
  locateSelection,
  parseAiCards,
  saveCardsAsSet,
  sliceChunks,
  splitSentences,
  toStudyItems,
  type DraftCard,
} from '../../src/features/notebooks/cards';
import { getOriginPassage } from '../../src/features/notebooks/masteryLink';
import { notebooks, sources } from '../../src/features/notebooks/store';
import type { Chunk } from '../../src/features/notebooks/types';

const TEXT = `Cell Biology

The cell is the basic structural unit of life. Mitochondria are organelles that produce ATP through cellular respiration. Dr. Smith discovered in 1953 that the nucleus stores DNA, which carries genetic information in all living organisms.

Photosynthesis

Photosynthesis is the process by which plants convert light energy into chemical energy stored in glucose. It takes place in the chloroplasts and requires carbon dioxide and water. The overall reaction releases oxygen as a by-product.

Key terms:
- Osmosis: the movement of water across a semipermeable membrane
- Diffusion - movement of particles from high to low concentration
- Ribosome: small structure that builds proteins

The Krebs cycle (citric acid cycle) is a series of reactions that releases stored energy from acetyl-CoA. This happens in the mitochondrial matrix. It produces 2 ATP molecules per glucose molecule in the cycle.

Interesting Applications

Enzymes refer to proteins that speed up chemical reactions. The enzyme amylase breaks down starch in saliva, and the enzyme lipase breaks down fats in the small intestine.`;

const chunks = (text = TEXT, sourceId = 's1', opts = {}) => chunkText(text, sourceId, opts);
const stable = (cards: DraftCard[]) => cards.map(({ id: _id, ...rest }) => rest);

describe('offline generator', () => {
  it('produces well-formed cards that each point at a real chunk', () => {
    const cs = chunks(TEXT, 's1', { target: 200, max: 300 });
    expect(cs.length).toBeGreaterThan(2);
    const cards = generateOffline(cs, { count: 20 });
    expect(cards.length).toBeGreaterThan(5);
    const ids = new Set(cs.map(c => c.id));
    for (const c of cards) {
      expect(c.prompt.trim().length).toBeGreaterThan(2);
      expect(c.answer.trim().length).toBeGreaterThan(0);
      expect(['definition', 'heading', 'cloze']).toContain(c.kind);
      expect(c.sourceId).toBe('s1');
      expect(ids.has(c.chunkId!)).toBe(true);
      expect(c.prompt).not.toBe(c.answer);
    }
    expect(new Set(cards.map(c => c.id)).size).toBe(cards.length);
  });

  it('detects definitions in sentences, glossary lines and plurals', () => {
    const cards = generateOffline(chunks(), { count: 20 });
    const byPrompt = new Map(cards.map(c => [c.prompt, c]));
    expect(byPrompt.get('What is the cell?')?.answer).toBe('The basic structural unit of life');
    expect(byPrompt.get('What is Photosynthesis?')?.answer).toMatch(/^The process by which plants convert light energy/);
    expect(byPrompt.get('Define Osmosis')?.answer).toBe('The movement of water across a semipermeable membrane');
    expect(byPrompt.get('Define Diffusion')?.answer).toMatch(/^Movement of particles/);
    expect(byPrompt.get('What are Enzymes?')?.answer).toBe('Proteins that speed up chemical reactions');
  });

  it('turns headings into content cards and skips headings that only introduce a glossary', () => {
    const cards = generateOffline(chunks(), { count: 20 });
    expect(cards.some(c => c.kind === 'heading')).toBe(true);
    expect(cards.some(c => /Key terms/.test(c.prompt))).toBe(false);
  });

  it('makes cloze cards whose blank hides the answer but keeps the sentence as explanation', () => {
    const cards = generateOffline(chunks(), { count: 20 }).filter(c => c.kind === 'cloze');
    expect(cards.length).toBeGreaterThan(0);
    for (const c of cards) {
      expect(c.prompt).toContain('_____');
      expect(c.prompt.toLowerCase()).not.toContain(c.answer.toLowerCase());
      expect(c.explanation).toContain(c.answer);
      expect(c.hint).toBeTruthy();
    }
  });

  it('is deterministic apart from ids', () => {
    expect(stable(generateOffline(chunks(), { count: 12, quiz: true }))).toEqual(stable(generateOffline(chunks(), { count: 12, quiz: true })));
  });

  it('caps the count at 20 and respects smaller counts, in reading order', () => {
    const big = Array.from({ length: 40 }, (_, i) => `Concept${i} is a topic number ${i} that students study during week ${i} of the course.`).join('\n\n');
    const cs = chunks(big, 's9', { target: 120, max: 200 });
    expect(generateOffline(cs, { count: 500 }).length).toBe(MAX_CARDS);
    expect(generateOffline(cs, { count: 5 }).length).toBe(5);
    const picked = generateOffline(cs, { count: 8 });
    const order = picked.map(c => cs.findIndex(ch => ch.id === c.chunkId));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(clampCount(500)).toBe(20);
    expect(clampCount(0)).toBe(1);
    expect(clampCount('abc')).toBe(10);
    expect(clampCount(7.9)).toBe(7);
  });

  it('returns nothing (not an error) for empty or structureless text', () => {
    expect(generateOffline([])).toEqual([]);
    expect(generateOffline(chunks('   \n\n  ', 'x'))).toEqual([]);
    expect(generateOffline(chunks('ok then', 'x'))).toEqual([]);
  });

  it('does not repeat itself when the source repeats itself', () => {
    const cards = generateOffline(chunks(`${TEXT}\n\n${TEXT}`), { count: 20 });
    const prompts = cards.map(c => c.prompt.toLowerCase());
    expect(new Set(prompts).size).toBe(prompts.length);
    expect(cards.filter(c => c.prompt === 'Define Osmosis')).toHaveLength(1);
  });

  it('keeps abbreviations and decimals inside one sentence', () => {
    expect(splitSentences('Dr. Smith measured 3.14 units, e.g. the width. Then he left. It was done!')).toEqual([
      'Dr. Smith measured 3.14 units, e.g. the width.',
      'Then he left.',
      'It was done!',
    ]);
  });
});

describe('dedupe', () => {
  it('drops empty, exact, normalised and near-duplicate prompts, keeping the first', () => {
    const cards = [
      { prompt: 'What is ATP?', answer: 'Energy currency' },
      { prompt: '  what is  atp ', answer: 'Same again' },
      { prompt: 'What is ATP??', answer: 'Punctuation only differs' },
      { prompt: 'Why do cells need oxygen?', answer: 'Respiration' },
      { prompt: '', answer: 'no prompt' },
      { prompt: 'No answer', answer: '   ' },
    ];
    expect(dedupeCards(cards).map(c => c.answer)).toEqual(['Energy currency', 'Respiration']);
  });

  it('drops near-duplicates by token overlap', () => {
    const out = dedupeCards([
      { prompt: 'What is the role of mitochondria in the cell energy process today', answer: 'a' },
      { prompt: 'What is the role of mitochondria in the cell energy process', answer: 'b' },
    ]);
    expect(out.map(c => c.answer)).toEqual(['a']);
  });
});

describe('multiple-choice options', () => {
  it('adds 2-3 wrong answers that differ from the answer, only when asked', () => {
    const cards = generateOffline(chunks(), { count: 20 });
    expect(cards.every(c => !c.distractors)).toBe(true);
    const withD = addDistractors(cards).filter(c => c.distractors);
    expect(withD.length).toBeGreaterThan(2);
    for (const c of withD) {
      expect(c.distractors!.length).toBeGreaterThanOrEqual(2);
      expect(c.distractors!.length).toBeLessThanOrEqual(3);
      expect(c.distractors).not.toContain(c.answer);
      expect(new Set(c.distractors).size).toBe(c.distractors!.length);
      expect(c.kind).not.toBe('heading');
    }
    expect(generateOffline(chunks(), { count: 20, quiz: true }).some(c => c.distractors)).toBe(true);
  });

  it('leaves a card plain when there are too few other answers', () => {
    const two = generateOffline(chunks('Osmosis: the movement of water across a membrane\nDiffusion: movement of particles to even out'), { count: 5, quiz: true });
    expect(two.length).toBeGreaterThan(0);
    expect(two.every(c => !c.distractors)).toBe(true);
  });
});

describe('AI output: validation and cleaning', () => {
  const cs = chunks(TEXT, 's1', { target: 200, max: 300 });
  const passages = fitPassages(cs);
  const good = { front: 'What produces ATP?', back: 'Mitochondria', passage: 1 };

  it('accepts {cards:[...]} and a bare array', () => {
    expect(parseAiCards({ cards: [good] }, passages)).toHaveLength(1);
    expect(parseAiCards([good], passages)).toHaveLength(1);
  });

  it('throws on a payload that is not a list of cards', () => {
    for (const bad of [null, 'text', 42, {}, { cards: 'nope' }, { card: [good] }]) {
      expect(() => parseAiCards(bad, passages)).toThrow(CardsFormatError);
    }
  });

  it('skips invalid cards instead of failing the batch', () => {
    const out = parseAiCards(
      { cards: [good, { front: 'No back' }, { back: 'No front' }, 'junk', null, { front: 'Same', back: 'Same' }, { front: 5, back: 6 }] },
      passages,
    );
    expect(out.map(c => c.prompt)).toEqual(['What produces ATP?']);
  });

  it('cleans markup, control characters and whitespace, and caps field length', () => {
    const bell = String.fromCharCode(7);
    const out = parseAiCards(
      { cards: [{ front: `  <b>What</b>\n is${bell}   ATP? `, back: `<script>x()</script>Energy ${'word '.repeat(300)}`, hint: '  ', explanation: 'Because <i>reasons</i>' }] },
      passages,
    );
    expect(out[0].prompt).toBe('What is ATP?');
    expect(out[0].answer).not.toMatch(/[<>]/);
    expect(out[0].answer.length).toBeLessThanOrEqual(600);
    expect(out[0].answer.endsWith('…')).toBe(true);
    expect(out[0].hint).toBeUndefined();
    expect(out[0].explanation).toBe('Because reasons');
  });

  it('dedupes and caps to the requested count (never above 20)', () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ front: `Question number ${i} about topic ${i * 7}`, back: `Answer ${i}`, passage: 1 }));
    expect(parseAiCards({ cards: [...many, ...many] }, passages, { count: 5 })).toHaveLength(5);
    expect(parseAiCards({ cards: many }, passages, { count: 999 }).length).toBeLessThanOrEqual(MAX_CARDS);
    expect(parseAiCards({ cards: [good, good, { ...good, front: 'what produces atp' }] }, passages)).toHaveLength(1);
  });

  it('links each card to the passage the model named, else the closest one, never an invented chunk', () => {
    expect(passages.length).toBeGreaterThan(2);
    const second = passages[1];
    const [named, unknownN, missing] = parseAiCards(
      {
        cards: [
          { front: 'Q about the named one', back: 'A', passage: second.n },
          { front: 'What does the Krebs cycle release?', back: 'Stored energy from acetyl-CoA', passage: 99 },
          { front: 'What do enzymes like amylase break down?', back: 'Starch in saliva' },
        ],
      },
      passages,
    );
    expect(named.chunkId).toBe(second.chunk.id);
    expect(unknownN.chunkId).toBe(cs.find(c => c.text.includes('Krebs'))!.id);
    expect(missing.chunkId).toBe(cs.find(c => c.text.includes('amylase'))!.id);
    expect(parseAiCards({ cards: [{ ...good, passage: '2' }] }, passages)[0].chunkId).toBe(second.chunk.id);
  });

  it('keeps wrong answers only for quizzes, cleaned and without the answer', () => {
    const card = { ...good, wrong: ['Nucleus', 'nucleus', 'Mitochondria', '  Golgi  ', 'Ribosome', 'Vacuole', ''] };
    expect(parseAiCards([card], passages)[0].distractors).toBeUndefined();
    expect(parseAiCards([card], passages, { quiz: true })[0].distractors).toEqual(['Nucleus', 'Golgi', 'Ribosome']);
  });

  it('builds a prompt that numbers passages and warns about untrusted text', () => {
    const p = buildCardsPrompt(passages, { count: 7, quiz: true });
    expect(p).toContain('[1]');
    expect(p).toContain('at most 7');
    expect(p).toMatch(/untrusted/i);
    expect(p).toContain('"wrong"');
    expect(buildCardsPrompt(passages, { count: 7, quiz: false })).not.toContain('"wrong":[');
  });

  it('samples evenly instead of overflowing the character budget', () => {
    const big = Array.from({ length: 60 }, (_, i) => ({ id: `s:${i}`, sourceId: 's', index: i, start: i * 1000, end: i * 1000 + 900, text: 'x'.repeat(900) }) as Chunk);
    const fit = fitPassages(big, 12000);
    expect(fit.reduce((n, p) => n + p.chunk.text.length, 0)).toBeLessThanOrEqual(12000);
    expect(fit.map(p => p.n)).toEqual(fit.map((_, i) => i + 1));
    expect(fit[0].chunk.index).toBe(0);
    expect(fit[fit.length - 1].chunk.index).toBeGreaterThan(40);
  });
});

describe('generateCards: AI with offline fallback', () => {
  const cs = chunks(TEXT, 's1', { target: 200, max: 300 });
  const aiGood = { cards: [{ front: 'What do mitochondria produce?', back: 'ATP', passage: 1 }] };

  it('uses the AI result when it is valid', async () => {
    const aiJson = vi.fn().mockResolvedValue(aiGood);
    const res = await generateCards(cs, { count: 5 }, { aiJson });
    expect(res.mode).toBe('ai');
    expect(res.notice).toBeUndefined();
    expect(res.cards.map(c => c.kind)).toEqual(['ai']);
    expect(aiJson.mock.calls[0][0]).toContain('Mitochondria');
  });

  it.each([
    ['AI unavailable', () => Promise.reject(new AIUnavailableError('offline')), /not available/],
    ['network blow-up', () => Promise.reject(new Error('boom')), /could not be used/],
    ['abort/timeout', () => Promise.reject(new DOMException('aborted', 'AbortError')), /too long/],
    ['not JSON-shaped', () => Promise.resolve('Sure! Here are your cards'), /could not be used/],
    ['wrong shape', () => Promise.resolve({ flashcards: [] }), /could not be used/],
    ['no valid cards', () => Promise.resolve({ cards: [{ front: 'x' }, { nope: true }] }), /could not be used/],
    ['empty list', () => Promise.resolve([]), /could not be used/],
  ])('falls back to offline cards when %s', async (_name, impl, notice) => {
    const res = await generateCards(cs, { count: 6 }, { aiJson: vi.fn(impl) });
    expect(res.mode).toBe('offline');
    expect(res.notice).toMatch(notice);
    expect(res.cards.length).toBeGreaterThan(0);
    expect(res.cards.length).toBeLessThanOrEqual(6);
    expect(res.cards.every(c => c.kind !== 'ai')).toBe(true);
  });

  it('does not call the AI when useAi is false, and then has no notice', async () => {
    const aiJson = vi.fn();
    const res = await generateCards(cs, { useAi: false }, { aiJson });
    expect(aiJson).not.toHaveBeenCalled();
    expect(res.mode).toBe('offline');
    expect(res.notice).toBeUndefined();
  });

  it('passes the abort signal through and asks for quiz wrong answers', async () => {
    const aiJson = vi.fn().mockResolvedValue(aiGood);
    const ctl = new AbortController();
    await generateCards(cs, { signal: ctl.signal, quiz: true, count: 3 }, { aiJson });
    expect(aiJson.mock.calls[0][1].signal).toBe(ctl.signal);
    expect(aiJson.mock.calls[0][0]).toContain('"wrong"');
  });
});

describe('selections', () => {
  const src = 'First paragraph about cells.\n\nSecond paragraph about\nmitochondria and ATP.\n\nThird paragraph about plants.';
  const cs = chunkText(src, 'src', { target: 20, max: 40 });

  it('finds a selection even when whitespace differs', () => {
    expect(locateSelection(src, 'mitochondria and ATP')).toEqual({ start: src.indexOf('mitochondria'), end: src.indexOf('ATP.') + 3 });
    const loose = locateSelection(src, 'Second paragraph about mitochondria');
    expect(loose && src.slice(loose.start, loose.end)).toBe('Second paragraph about\nmitochondria');
    expect(locateSelection(src, 'not in there at all')).toBeNull();
    expect(locateSelection(src, ' a ')).toBeNull();
  });

  it('slices only the overlapping parts of chunks and keeps their ids', () => {
    const range = locateSelection(src, 'paragraph about\nmitochondria and ATP.')!;
    const parts = sliceChunks(cs, src, range.start, range.end);
    expect(parts.length).toBeGreaterThan(0);
    for (const p of parts) {
      expect(cs.map(c => c.id)).toContain(p.id);
      expect(src.slice(p.start, p.end).trim()).toBe(p.text);
    }
    expect(parts.map(p => p.text).join(' ')).not.toContain('Third');
  });
});

describe('saving: source link and the Mastery to Notebook round trip', () => {
  let nbId = '';
  let srcId = '';
  beforeEach(async () => {
    nbId = (await notebooks.create('Cells')).id;
    srcId = (await sources.add(nbId, { title: 'Cells notes', kind: 'text', text: TEXT })).id;
  });

  it('copies the origin link onto each item in the shape Mastery reads', () => {
    const cards: DraftCard[] = [
      { id: 'a', prompt: 'Q1', answer: 'A1', kind: 'definition', sourceId: 'sX', chunkId: 'sX:3', distractors: ['w1', 'A1', 'w2'], hint: 'h' },
      { id: 'b', prompt: ' Q2 ', answer: ' A2 ', kind: 'ai', sourceId: 'sX' },
      { id: 'c', prompt: '', answer: 'dropped', kind: 'ai', sourceId: 'sX' },
    ];
    const items = toStudyItems(cards, 'nb1');
    expect(items).toHaveLength(2);
    expect(items[0].origin).toEqual({ notebookId: 'nb1', sourceId: 'sX', chunkId: 'sX:3' });
    expect(items[1].origin).toEqual({ notebookId: 'nb1', sourceId: 'sX' });
    expect(items[0].distractors).toEqual(['w1', 'w2']);
    expect(items[0].hint).toBe('h');
    expect(items[1].prompt).toBe('Q2');
    expect(items[0].tags).toContain('notebook');
    expect(items[0].id).not.toBe('a');
  });

  it('saves a normal set that Mastery can resolve back to the passage', async () => {
    const cs = await sources.chunks(srcId);
    const { cards, mode } = await generateCards(cs, { count: 8, quiz: true, useAi: false });
    expect(cards.length).toBeGreaterThan(0);
    const { set, count } = await saveCardsAsSet({ notebookId: nbId, notebookTitle: 'Cells', title: 'Cell cards', cards, mode });
    expect(count).toBe(cards.length);

    const saved = (await library.get(set.id))!;
    expect(saved.title).toBe('Cell cards');
    expect(saved.type).toBe('facts');
    expect(saved.source).toBe('manual');
    expect(saved.subject).toBe('Cells');
    expect(saved.items).toHaveLength(count);
    expect((await library.list()).some(s => s.id === set.id)).toBe(true);

    for (const item of saved.items) {
      expect(item.origin?.notebookId).toBe(nbId);
      expect(item.origin?.sourceId).toBe(srcId);
      const found = await getOriginPassage(item);
      expect(found?.sourceTitle).toBe('Cells notes');
      expect(found?.chunk.id).toBe(item.origin?.chunkId);
    }
  });

  it('marks AI sets as source "ai", defaults the title, and refuses to save nothing', async () => {
    const card: DraftCard = { id: 'a', prompt: 'Q', answer: 'A', kind: 'ai', sourceId: srcId };
    const { set } = await saveCardsAsSet({ notebookId: nbId, notebookTitle: 'Cells', title: '   ', cards: [card], mode: 'ai' });
    expect(set.source).toBe('ai');
    expect(set.title).toBe('Cells flashcards');
    await expect(saveCardsAsSet({ notebookId: nbId, notebookTitle: 'Cells', title: 'x', cards: [{ ...card, answer: ' ' }], mode: 'ai' })).rejects.toThrow(/at least one card/);
  });
});
