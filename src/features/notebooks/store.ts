/** Persistence for Notebooks (IndexedDB via core/db). Everything stays on this device. */
import { db } from '../../core/db.js';
import { uid } from '../../core/util.js';
import { chunkText } from './chunker.js';
import type { Extracted } from './extract.js';
import type { Chunk, Notebook, NotebookChat, Source } from './types.js';
import { ensureEmbeddings } from './embeddings.js';

export const MAX_SOURCES_PER_NOTEBOOK = 50;

export const notebooks = {
  async list(): Promise<Notebook[]> {
    return (await db.all<Notebook>('notebooks')).sort((a, b) => b.updatedAt - a.updatedAt);
  },

  get(id: string): Promise<Notebook | undefined> {
    return db.get<Notebook>('notebooks', id);
  },

  async create(title: string): Promise<Notebook> {
    const now = Date.now();
    const nb: Notebook = { id: uid('nb'), title: title.trim() || 'Untitled notebook', createdAt: now, updatedAt: now };
    await db.put('notebooks', nb.id, nb);
    return nb;
  },

  async rename(id: string, title: string): Promise<void> {
    const nb = await notebooks.get(id);
    if (nb && title.trim()) await db.put('notebooks', id, { ...nb, title: title.trim(), updatedAt: Date.now() });
  },

  async setRemoteId(id: string, remoteId: string | undefined): Promise<void> {
    const nb = await notebooks.get(id);
    if (nb) await db.put('notebooks', id, { ...nb, remoteId });
  },

  async touch(id: string): Promise<void> {
    const nb = await notebooks.get(id);
    if (nb) await db.put('notebooks', id, { ...nb, updatedAt: Date.now() });
  },

  /** Deletes the notebook and everything inside it. */
  async remove(id: string): Promise<void> {
    for (const s of await sources.list(id)) await sources.remove(s.id, { touch: false });
    await db.delete('chats', id);
    await db.delete('notebooks', id);
  },
};

export const sources = {
  async list(notebookId: string): Promise<Source[]> {
    return (await db.all<Source>('sources')).filter(s => s.notebookId === notebookId).sort((a, b) => a.createdAt - b.createdAt);
  },

  get(id: string): Promise<Source | undefined> {
    return db.get<Source>('sources', id);
  },

  async add(notebookId: string, ex: Extracted): Promise<Source> {
    if ((await sources.list(notebookId)).length >= MAX_SOURCES_PER_NOTEBOOK) {
      throw new Error(`A notebook can hold up to ${MAX_SOURCES_PER_NOTEBOOK} sources.`);
    }
    const id = uid('src');
    const chunks = chunkText(ex.text, id, { pageStarts: ex.pageStarts });
    const source: Source = {
      id,
      notebookId,
      title: ex.title,
      kind: ex.kind,
      origin: ex.origin,
      text: ex.text,
      pageStarts: ex.pageStarts,
      enabled: true,
      chunkCount: chunks.length,
      createdAt: Date.now(),
    };
    // Chunks first: a source without chunks would silently never be retrieved.
    await db.put('chunks', id, chunks);
    await db.put('sources', id, source);
    await notebooks.touch(notebookId);
    // Compute embeddings in background (non-blocking).
    ensureEmbeddings(chunks, id).catch(() => {});
    return source;
  },

  async setEnabled(id: string, enabled: boolean): Promise<void> {
    const s = await sources.get(id);
    if (s) await db.put('sources', id, { ...s, enabled });
  },

  async rename(id: string, title: string): Promise<void> {
    const s = await sources.get(id);
    if (s && title.trim()) await db.put('sources', id, { ...s, title: title.trim() });
  },

  async remove(id: string, opts: { touch?: boolean } = {}): Promise<void> {
    const s = await sources.get(id);
    await db.delete('chunks', id);
    await db.delete('sources', id);
    if (s && opts.touch !== false) await notebooks.touch(s.notebookId);
  },

  async chunks(id: string): Promise<Chunk[]> {
    return (await db.get<Chunk[]>('chunks', id)) ?? [];
  },
};

/** Chunks of every enabled source in a notebook, tagged with their source title. */
export async function activeChunks(notebookId: string): Promise<Array<{ chunk: Chunk; sourceTitle: string }>> {
  const out: Array<{ chunk: Chunk; sourceTitle: string }> = [];
  for (const s of (await sources.list(notebookId)).filter(s => s.enabled)) {
    for (const chunk of await sources.chunks(s.id)) out.push({ chunk, sourceTitle: s.title });
  }
  return out;
}

export const chats = {
  async get(notebookId: string): Promise<NotebookChat> {
    return (await db.get<NotebookChat>('chats', notebookId)) ?? { notebookId, turns: [] };
  },

  async save(chat: NotebookChat): Promise<void> {
    await db.put('chats', chat.notebookId, chat);
  },

  async clear(notebookId: string): Promise<void> {
    await db.delete('chats', notebookId);
  },
};
