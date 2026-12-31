import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/core/ai', async () => {
  const actual = await vi.importActual<typeof import('../../src/core/ai')>('../../src/core/ai');
  return { ...actual, ai: { json: vi.fn(), chat: vi.fn(), ask: vi.fn() } };
});

import { ai, AIUnavailableError } from '../../src/core/ai';
import { generateStructured, generateText, aiLikelyAvailable, num, str, strList } from '../../src/features/coach/generate';
import {
  MAX_PDF_PROMPT_CHARS,
  answerFromPdfHeuristic,
  buildPdfAskPrompt,
  buildPdfSummaryPrompt,
  isUsablePdfText,
  parsePdfQuestionsAI,
  parsePdfSummaryAI,
  pdfContext,
  pdfQuestionsHeuristic,
  summarizePdfHeuristic,
} from '../../src/features/coach/pdf';
import { extractKeyTerms, pickSummary, relevantPassages, splitSentences, topKeywords } from '../../src/features/coach/text';

const DOC = `Inflation is a sustained rise in the general price level of goods and services. When inflation is high, each unit of currency buys fewer goods.
Central banks raise interest rates to slow inflation. Higher interest rates make borrowing more expensive, which reduces spending and cools demand.
Unemployment: the share of the labour force that is jobless and actively seeking work. Economists track unemployment alongside inflation.
Deflation refers to a fall in prices. Deflation can cause consumers to delay purchases, which weakens the economy further.
The Phillips curve describes a historical trade-off between inflation and unemployment, although the relationship is unstable in the long run.`;

const mockedAi = ai as unknown as { json: ReturnType<typeof vi.fn>; ask: ReturnType<typeof vi.fn> };

beforeEach(() => {
  mockedAi.json.mockReset();
  mockedAi.ask.mockReset();
});

describe('text helpers', () => {
  it('splits sentences without breaking on abbreviations or decimals', () => {
    const s = splitSentences('Dr. Smith measured 3.5 mm, e.g. in the lab. It was small! Was it? Yes.');
    expect(s).toHaveLength(4);
    expect(s[0]).toContain('Dr. Smith measured 3.5 mm');
  });

  it('extracts defined terms and keywords', () => {
    const terms = extractKeyTerms(DOC, 8).map(t => t.term.toLowerCase());
    expect(terms).toEqual(expect.arrayContaining(['inflation', 'unemployment', 'deflation']));
    expect(topKeywords(DOC, 3)).toContain('inflation');
  });

  it('picks summary sentences in original order', () => {
    const s = pickSummary(DOC, 2);
    expect(s).toHaveLength(2);
    expect(DOC.indexOf(s[0])).toBeLessThan(DOC.indexOf(s[1]));
  });

  it('retrieves passages relevant to a query only', () => {
    const p = relevantPassages(DOC, 'interest rates borrowing', 600);
    expect(p.join(' ')).toMatch(/interest rates/i);
    expect(p.join(' ')).not.toMatch(/Phillips/);
    expect(relevantPassages(DOC, 'zebra', 600)).toEqual([]);
  });
});

describe('PDF coach heuristics', () => {
  it('summarises, quizzes and answers without AI', () => {
    const s = summarizePdfHeuristic(DOC);
    expect(s.summary.length).toBeGreaterThan(0);
    expect(s.keyTerms.length).toBeGreaterThan(0);
    const qs = pdfQuestionsHeuristic(DOC, 4);
    expect(qs).toHaveLength(4);
    expect(new Set(qs.map(q => q.question)).size).toBe(4);
    const a = answerFromPdfHeuristic(DOC, 'What do central banks do about inflation?');
    expect(a.found).toBe(true);
    expect(a.answer).toMatch(/Central banks raise interest rates/);
    const none = answerFromPdfHeuristic(DOC, 'photosynthesis chlorophyll');
    expect(none.found).toBe(false);
    expect(none.answer).toMatch(/could not find/);
  });

  it('keeps prompts bounded and question-focused', () => {
    const big = (DOC + ' ').repeat(200);
    expect(pdfContext(big).length).toBeLessThanOrEqual(MAX_PDF_PROMPT_CHARS + 20);
    expect(buildPdfSummaryPrompt(big, 'Econ').length).toBeLessThan(MAX_PDF_PROMPT_CHARS + 600);
    const ask = buildPdfAskPrompt(DOC, 'What is deflation?');
    expect(ask).toContain('Deflation refers to a fall in prices');
    expect(ask).not.toContain('Phillips');
  });

  it('checks that extracted text is usable', () => {
    expect(isUsablePdfText(DOC)).toBe(true);
    expect(isUsablePdfText('too short')).toBe(false);
  });

  it('parses AI summaries and questions defensively', () => {
    expect(parsePdfSummaryAI({ summary: '- one\n- two', keyTerms: [{ term: 'A', definition: 'b' }, { term: 'x' }], topics: ['t'] })).toEqual({
      summary: ['one', 'two'],
      keyTerms: [{ term: 'A', definition: 'b' }],
      topics: ['t'],
    });
    expect(parsePdfSummaryAI({ summary: [] })).toBeNull();
    expect(parsePdfSummaryAI(null)).toBeNull();
    expect(parsePdfQuestionsAI([{ q: 'Why?', a: 'Because' }, { q: 'No answer' }])).toEqual([{ question: 'Why?', answer: 'Because' }]);
    expect(parsePdfQuestionsAI({ questions: 'nope' })).toBeNull();
  });
});

describe('generateStructured', () => {
  const opts = (over = {}) => ({
    useAI: true,
    prompt: 'p',
    parse: (raw: unknown) => (raw && typeof raw === 'object' && 'ok' in raw ? 'from-ai' : null),
    fallback: () => 'from-heuristic',
    ...over,
  });

  it('uses AI output when it validates and labels it', async () => {
    mockedAi.json.mockResolvedValue({ ok: true });
    expect(await generateStructured(opts())).toEqual({ mode: 'ai', value: 'from-ai' });
  });

  it('falls back (with a note) when the reply does not validate', async () => {
    mockedAi.json.mockResolvedValue({ nope: 1 });
    const r = await generateStructured(opts());
    expect(r.mode).toBe('offline');
    expect(r.value).toBe('from-heuristic');
    expect(r.note).toMatch(/could not be understood/);
  });

  it('falls back when AI is unavailable or throws', async () => {
    mockedAi.json.mockRejectedValue(new AIUnavailableError('no network'));
    const r = await generateStructured(opts());
    expect(r).toMatchObject({ mode: 'offline', value: 'from-heuristic' });
    expect(r.note).toContain('no network');
    mockedAi.json.mockRejectedValue(new Error('boom'));
    expect((await generateStructured(opts())).mode).toBe('offline');
  });

  it('never calls AI when disabled', async () => {
    const r = await generateStructured(opts({ useAI: false }));
    expect(r.mode).toBe('offline');
    expect(mockedAi.json).not.toHaveBeenCalled();
  });

  it('rethrows aborts instead of hiding them as a fallback', async () => {
    mockedAi.json.mockRejectedValue(new DOMException('aborted', 'AbortError'));
    await expect(generateStructured(opts())).rejects.toThrow('aborted');
  });
});

describe('generateText', () => {
  const base = { system: 's', prompt: 'p', fallback: () => 'local answer' };
  it('returns trimmed AI text, or falls back on empty/failed replies', async () => {
    mockedAi.ask.mockResolvedValue('  hello  ');
    expect(await generateText({ ...base, useAI: true })).toEqual({ mode: 'ai', value: 'hello' });
    mockedAi.ask.mockResolvedValue('   ');
    expect((await generateText({ ...base, useAI: true })).mode).toBe('offline');
    mockedAi.ask.mockRejectedValue(new AIUnavailableError());
    expect((await generateText({ ...base, useAI: true })).value).toBe('local answer');
    expect((await generateText({ ...base, useAI: false })).mode).toBe('offline');
  });
});

describe('defensive parsing helpers', () => {
  it('coerces types safely', () => {
    expect(str('  a   b  ', 10)).toBe('a b');
    expect(str(12)).toBe('12');
    expect(str({})).toBe('');
    expect(strList('- a\n2) b\n\n')).toEqual(['a', 'b']);
    expect(strList([{ text: 'x' }, null, 5])).toEqual(['x']);
    expect(num('85%', 0, 100)).toBe(85);
    expect(num(500, 0, 10)).toBe(10);
    expect(num('abc', 0, 10)).toBeNull();
    expect(num(NaN, 0, 10)).toBeNull();
  });

  it('skips AI when offline for the cloud provider only', () => {
    expect(aiLikelyAvailable('gemini', false)).toBe(false);
    expect(aiLikelyAvailable('gemini', true)).toBe(true);
    expect(aiLikelyAvailable('local', false)).toBe(true);
  });
});
