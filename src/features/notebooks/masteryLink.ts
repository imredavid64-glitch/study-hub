/**
 * Mastery → Notebook: items generated from a notebook remember where they came from, so a
 * missed flashcard can show the passage it was built from, or ask the notebook to explain it.
 *
 * The link is made by retrieval (BM25 over the notebook's chunks), not by asking the model which
 * passage it used — so it is "the closest passage in your sources", and the UI words it that way.
 */
import type { StudyItem } from '../../core/library.js';
import { askNotebook, type AskResult } from './engine.js';
import { search } from './retrieval.js';
import { activeChunks, notebooks, sources } from './store.js';
import type { Chunk } from './types.js';

export interface OriginPassage {
  notebookId: string;
  notebookTitle: string;
  sourceId: string;
  sourceTitle: string;
  chunk: Chunk;
}

function itemQuery(item: Pick<StudyItem, 'prompt' | 'answer'>): string {
  return `${item.prompt} ${item.answer}`;
}

/** Tag each item with the closest enabled passage in the notebook. Items with no match are left unlinked-but-notebook-tagged. */
export async function linkItemsToNotebook(notebookId: string, items: StudyItem[]): Promise<StudyItem[]> {
  const pool = await activeChunks(notebookId);
  const chunks = pool.map(p => p.chunk);
  return items.map(item => {
    const hit = search(chunks, itemQuery(item), 1)[0];
    return {
      ...item,
      origin: hit
        ? { notebookId, sourceId: hit.chunk.sourceId, chunkId: hit.chunk.id }
        : { notebookId },
    };
  });
}

/**
 * The passage behind a study item, or null if the notebook/source is gone. If the stored chunk no
 * longer exists (source re-added or re-chunked) it falls back to searching again.
 */
export async function getOriginPassage(item: StudyItem): Promise<OriginPassage | null> {
  const o = item.origin;
  if (!o) return null;
  const nb = await notebooks.get(o.notebookId);
  if (!nb) return null;

  if (o.sourceId && o.chunkId) {
    const src = await sources.get(o.sourceId);
    const chunk = src ? (await sources.chunks(src.id)).find(c => c.id === o.chunkId) : undefined;
    if (src && chunk) return { notebookId: nb.id, notebookTitle: nb.title, sourceId: src.id, sourceTitle: src.title, chunk };
  }

  const pool = await activeChunks(nb.id);
  const hit = search(pool.map(p => p.chunk), itemQuery(item), 1)[0];
  if (!hit) return null;
  const sourceTitle = pool.find(p => p.chunk.id === hit.chunk.id)?.sourceTitle ?? 'Source';
  return { notebookId: nb.id, notebookTitle: nb.title, sourceId: hit.chunk.sourceId, sourceTitle, chunk: hit.chunk };
}

/** Ask the item's notebook to explain a miss, grounded in its sources (retrieval-only when AI is unavailable). */
export function explainMiss(item: StudyItem, opts: { onToken?: (d: string) => void; signal?: AbortSignal } = {}): Promise<AskResult> {
  const o = item.origin;
  if (!o) return Promise.reject(new Error('This item is not linked to a notebook.'));
  const question =
    `Explain, using my sources, why the answer to "${item.prompt}" is "${item.answer}". ` +
    `Keep it short and cite where it comes from.`;
  return askNotebook(o.notebookId, question, { ...opts, limit: 4 });
}
