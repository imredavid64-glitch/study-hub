import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/core/ai', async () => {
  const actual = await vi.importActual<typeof import('../../src/core/ai')>('../../src/core/ai');
  return { ...actual, ai: { chat: vi.fn(), ask: vi.fn(), json: vi.fn() } };
});

vi.mock('../../src/features/notebooks/embeddings', () => ({
  hybridSearch: vi.fn(async (chunks, _q, _b, _v) => chunks.map(c => ({ chunk: c.chunk, score: 1, sourceTitle: c.sourceTitle }))),
  isAvailable: vi.fn(async () => false),
  ensureEmbeddings: vi.fn(async () => {}),
}));

import { ai, AIUnavailableError } from '../../src/core/ai';
import { askNotebook, NO_MATCH_TEXT, NoSourcesError } from '../../src/features/notebooks/engine';
import { chats, notebooks, sources } from '../../src/features/notebooks/store';

const chat = ai.chat as unknown as ReturnType<typeof vi.fn>;
const TEXT =
  'Mitochondria are organelles that produce ATP through cellular respiration.\n\nChloroplasts perform photosynthesis in plant cells, converting light into sugar.';

describe('notebook store', () => {
  it('creates, lists, renames and cascades deletes', async () => {
    const nb = await notebooks.create('  Bio  ');
    expect(nb.title).toBe('Bio');
    const s = await sources.add(nb.id, { title: 'Cells', kind: 'text', text: TEXT });
    expect(s.chunkCount).toBeGreaterThan(0);
    expect((await sources.chunks(s.id)).length).toBe(s.chunkCount);
    await chats.save({ notebookId: nb.id, turns: [{ id: 't', role: 'user', content: 'hi', createdAt: 1 }] });
    expect((await chats.get(nb.id)).turns).toHaveLength(1);

    await notebooks.rename(nb.id, 'Biology');
    expect((await notebooks.get(nb.id))?.title).toBe('Biology');

    await notebooks.remove(nb.id);
    expect(await notebooks.get(nb.id)).toBeUndefined();
    expect(await sources.get(s.id)).toBeUndefined();
    expect(await sources.chunks(s.id)).toEqual([]);
    expect((await chats.get(nb.id)).turns).toEqual([]);
  });
});

describe('askNotebook', () => {
  let nbId = '';
  beforeEach(async () => {
    chat.mockReset();
    nbId = (await notebooks.create('T')).id;
  });

  it('throws when there are no enabled sources', async () => {
    await expect(askNotebook(nbId, 'anything')).rejects.toBeInstanceOf(NoSourcesError);
    const s = await sources.add(nbId, { title: 'A', kind: 'text', text: TEXT });
    await sources.setEnabled(s.id, false);
    await expect(askNotebook(nbId, 'anything')).rejects.toBeInstanceOf(NoSourcesError);
  });

  it('answers with verified citations and streams tokens', async () => {
    await sources.add(nbId, { title: 'Cells', kind: 'text', text: TEXT });
    chat.mockImplementation(async (_m: unknown, o: { onToken?: (d: string) => void }) => {
      o.onToken?.('Mitochondria make ATP [1]');
      return 'Mitochondria make ATP [1] and a bogus claim [8].';
    });
    const tokens: string[] = [];
    const r = await askNotebook(nbId, 'What do mitochondria produce?', { onToken: d => tokens.push(d) });
    expect(tokens.length).toBeGreaterThan(0);
    expect(r.retrievalOnly).toBe(false);
    expect(r.text).toBe('Mitochondria make ATP [1] and a bogus claim.');
    expect(r.citations).toHaveLength(1);
    expect(r.citations[0].sourceTitle).toBe('Cells');
    expect(r.citations[0].quote).toContain('Mitochondria');
  });

  it("doesn't call the model when nothing matches", async () => {
    await sources.add(nbId, { title: 'Cells', kind: 'text', text: TEXT });
    const r = await askNotebook(nbId, 'quantum chromodynamics lagrangian');
    expect(r.text).toBe(NO_MATCH_TEXT);
    expect(chat).not.toHaveBeenCalled();
  });

  it('samples the sources for overview questions with no keyword overlap', async () => {
    await sources.add(nbId, { title: 'Cells', kind: 'text', text: TEXT });
    chat.mockResolvedValue('It covers cells [1].');
    const r = await askNotebook(nbId, 'Summarize this');
    expect(chat).toHaveBeenCalled();
    expect(r.citations).toHaveLength(1);
  });

  it('falls back to retrieved passages when AI is unavailable', async () => {
    await sources.add(nbId, { title: 'Cells', kind: 'text', text: TEXT });
    chat.mockRejectedValue(new AIUnavailableError('no ai'));
    const r = await askNotebook(nbId, 'What do mitochondria produce?');
    expect(r.retrievalOnly).toBe(true);
    expect(r.notice).toBe('no ai');
    expect(r.citations.length).toBeGreaterThan(0);
  });

  it('rethrows other errors', async () => {
    await sources.add(nbId, { title: 'Cells', kind: 'text', text: TEXT });
    chat.mockRejectedValue(new Error('boom'));
    await expect(askNotebook(nbId, 'What do mitochondria produce?')).rejects.toThrow('boom');
  });
});
