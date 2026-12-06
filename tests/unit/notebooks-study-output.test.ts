import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/core/ai', async () => {
  const actual = await vi.importActual<typeof import('../../src/core/ai')>('../../src/core/ai');
  return { ...actual, ai: { json: vi.fn(), chat: vi.fn(), ask: vi.fn() } };
});

import { ai, AIUnavailableError } from '../../src/core/ai';
import { buildStudySetFromNotebook } from '../../src/features/notebooks/studyOutput';
import { notebooks, sources } from '../../src/features/notebooks/store';

const json = ai.json as unknown as ReturnType<typeof vi.fn>;
const TEXT =
  'Mitochondria are organelles that produce ATP through cellular respiration.\n\n' +
  'Chloroplasts perform photosynthesis in plant cells, converting light into sugar.\n\n' +
  'The Krebs cycle (citric acid cycle) is a series of reactions that releases energy from acetyl-CoA.';

describe('buildStudySetFromNotebook', () => {
  let nbId = '';
  beforeEach(async () => {
    json.mockReset();
    nbId = (await notebooks.create('Cells')).id;
  });

  it('generates a set with the requested number of items', async () => {
    await sources.add(nbId, { title: 'Cells', kind: 'text', text: TEXT });
    json.mockResolvedValue([
      { prompt: 'What do mitochondria produce?', answer: 'ATP' },
      { prompt: 'What do chloroplasts do?', answer: 'Photosynthesis' },
      { prompt: 'What is the Krebs cycle?', answer: 'Energy-releasing reactions from acetyl-CoA' },
    ]);
    const res = await buildStudySetFromNotebook({ notebookId: nbId, title: 'Cell Bio', subject: 'Biology', type: 'facts', count: 3 });
    expect(res.itemsAdded).toBe(3);
    expect(json).toHaveBeenCalled();
    const set = await import('../../src/core/library.js').then(m => m.library.get(res.setId));
    expect(set?.items.length).toBe(3);
    expect(set?.source).toBe('ai');
  });

  it('filters out items with missing prompt or answer', async () => {
    await sources.add(nbId, { title: 'Cells', kind: 'text', text: TEXT });
    json.mockResolvedValue([
      { prompt: 'Q?', answer: 'A' },
      { prompt: '', answer: 'missing prompt' },
      { prompt: 'missing answer', answer: '' },
    ]);
    const res = await buildStudySetFromNotebook({ notebookId: nbId, title: 'Test', subject: 'X', type: 'custom', count: 3 });
    expect(res.itemsAdded).toBe(1);
  });

  it('throws when there is no source text', async () => {
    await expect(buildStudySetFromNotebook({ notebookId: nbId, title: 'T', subject: 'S', type: 'facts' })).rejects.toThrow(/No source text/);
  });

  it('throws when AI is unavailable', async () => {
    await sources.add(nbId, { title: 'Cells', kind: 'text', text: TEXT });
    json.mockRejectedValue(new AIUnavailableError('offline'));
    await expect(buildStudySetFromNotebook({ notebookId: nbId, title: 'T', subject: 'S', type: 'facts' })).rejects.toThrow(/AI unavailable/);
  });

  it('appends to an existing set when appendToSetId is given', async () => {
    await sources.add(nbId, { title: 'Cells', kind: 'text', text: TEXT });
    const existing = await import('../../src/core/library.js').then(m => m.library.create({ title: 'Existing', subject: 'S', type: 'facts', source: 'manual', items: [{ id: 'it1', prompt: 'old', answer: 'old' }] }));
    json.mockResolvedValue([{ prompt: 'new q', answer: 'new a' }]);
    const res = await buildStudySetFromNotebook({ notebookId: nbId, title: 'Ignored', subject: 'S', type: 'facts', count: 1, appendToSetId: existing.id });
    const set = await import('../../src/core/library.js').then(m => m.library.get(res.setId));
    expect(set?.items.length).toBe(2);
    expect(set?.id).toBe(existing.id);
  });

  it('includes distractors and extras when the model provides them', async () => {
    await sources.add(nbId, { title: 'Cells', kind: 'text', text: TEXT });
    json.mockResolvedValue([
      {
        prompt: 'ATP producer',
        answer: 'Mitochondria',
        distractors: ['Nucleus', 'Ribosome', 'Golgi'],
        example: 'Mitochondria in muscle cells',
        explanation: 'They have their own DNA',
      },
    ]);
    const res = await buildStudySetFromNotebook({ notebookId: nbId, title: 'T', subject: 'S', type: 'science', count: 1 });
    const set = await import('../../src/core/library.js').then(m => m.library.get(res.setId));
    const item = set?.items[0];
    expect(item?.distractors).toEqual(['Nucleus', 'Ribosome', 'Golgi']);
    expect(item?.example).toBe('Mitochondria in muscle cells');
    expect(item?.explanation).toBe('They have their own DNA');
    expect(item?.tags).toContain('notebook');
  });
});
