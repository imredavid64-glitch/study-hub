import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/core/ai', async () => {
  const actual = await vi.importActual<typeof import('../../src/core/ai')>('../../src/core/ai');
  return { ...actual, ai: { json: vi.fn(), chat: vi.fn(), ask: vi.fn() } };
});

vi.mock('../../src/features/notebooks/embeddings', () => ({
  hybridSearch: vi.fn(async (chunks: any[]) => chunks.map(c => ({ chunk: c.chunk, score: 1, sourceTitle: c.sourceTitle }))),
  isAvailable: vi.fn(async () => false),
  ensureEmbeddings: vi.fn(async () => {}),
}));

import { ai, AIUnavailableError } from '../../src/core/ai';
import { library } from '../../src/core/library';
import { explainMiss, getOriginPassage } from '../../src/features/notebooks/masteryLink';
import { notebooks, sources } from '../../src/features/notebooks/store';
import { buildStudySetFromNotebook } from '../../src/features/notebooks/studyOutput';

const TEXT =
  'Mitochondria are organelles that produce ATP through cellular respiration.\n\n' +
  'Chloroplasts perform photosynthesis in plant cells, converting light into sugar.';

describe('mastery → notebook link', () => {
  let nbId = '';
  beforeEach(async () => {
    (ai.json as any).mockReset();
    (ai.chat as any).mockReset();
    nbId = (await notebooks.create('Cells')).id;
    await sources.add(nbId, { title: 'Cells', kind: 'text', text: TEXT });
    (ai.json as any).mockResolvedValue([
      { prompt: 'What do mitochondria produce?', answer: 'ATP' },
      { prompt: 'Where does photosynthesis happen?', answer: 'Chloroplasts' },
    ]);
  });

  async function build() {
    const res = await buildStudySetFromNotebook({ notebookId: nbId, title: 'Cells', subject: 'Bio', type: 'facts', count: 3 });
    return (await library.get(res.setId))!;
  }

  it('tags generated items with the closest passage', async () => {
    const set = await build();
    const mito = set.items.find(i => i.answer === 'ATP')!;
    const chloro = set.items.find(i => i.answer === 'Chloroplasts')!;
    expect(mito.origin?.notebookId).toBe(nbId);
    const m = await getOriginPassage(mito);
    const c = await getOriginPassage(chloro);
    expect(m?.chunk.text).toContain('Mitochondria');
    expect(c?.chunk.text).toContain('Chloroplasts');
    expect(m?.sourceTitle).toBe('Cells');
  });

  it('falls back to a fresh search when the stored chunk is gone', async () => {
    const set = await build();
    const item = { ...set.items.find(i => i.answer === 'ATP')!, origin: { notebookId: nbId, sourceId: 'gone', chunkId: 'gone' } };
    expect((await getOriginPassage(item))?.chunk.text).toContain('Mitochondria');
  });

  it('returns null for unlinked items or deleted notebooks', async () => {
    const set = await build();
    expect(await getOriginPassage({ ...set.items[0], origin: undefined })).toBeNull();
    expect(await getOriginPassage({ ...set.items[0], origin: { notebookId: 'nope' } })).toBeNull();
  });

  it('explainMiss degrades to retrieval-only when AI is unavailable', async () => {
    const set = await build();
    (ai.chat as any).mockRejectedValue(new AIUnavailableError('offline'));
    const res = await explainMiss(set.items.find(i => i.answer === 'ATP')!);
    expect(res.retrievalOnly).toBe(true);
    expect(res.passages.length).toBeGreaterThan(0);
  });

  it('explainMiss rejects for items with no notebook', async () => {
    await expect(explainMiss({ id: 'x', prompt: 'q', answer: 'a' })).rejects.toThrow(/not linked/);
  });
});
