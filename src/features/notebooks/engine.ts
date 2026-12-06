/**
 * One question → retrieve passages → grounded prompt → streamed answer →
 * verified citations. Without AI it degrades to showing the retrieved
 * passages, which is still a useful search over the user's sources.
 */
import { AIUnavailableError } from '../../core/ai.js';
import { buildMessages, generate, resolveCitations, toCitation, toPassages, type HistoryTurn } from './grounding.js';
import { search, tokenize } from './retrieval.js';
import { activeChunks } from './store.js';
import { hybridSearch, isAvailable as embeddingsAvailable } from './embeddings.js';
import type { Chunk, Citation, Passage } from './types.js';

export const NO_MATCH_TEXT =
  "I couldn't find anything about that in your enabled sources. Try rephrasing, or add a source that covers it.";
export const OFFLINE_TEXT = 'The AI assistant is not available right now, so here are the most relevant passages from your sources:';

export class NoSourcesError extends Error {
  constructor() {
    super('Add at least one source (and keep it switched on) before asking questions.');
  }
}

export interface AskResult {
  text: string;
  citations: Citation[];
  retrievalOnly: boolean;
  /** Why the model was skipped (retrieval-only answers). */
  notice?: string;
  /** Passages given to the model, numbered as the model saw them. */
  passages: Passage[];
}

export interface AskOptions {
  history?: HistoryTurn[];
  onToken?: (delta: string) => void;
  /** Fired once retrieval is done, before the model starts, with provisional [n] numbering. */
  onPassages?: (passages: Passage[]) => void;
  signal?: AbortSignal;
  limit?: number;
}

const OVERVIEW_RE = /\b(summar(y|ize|ise)|overview|main (points|ideas)|key (points|takeaways|ideas)|outline|tl;?dr|what is (this|it) about)\b/i;

/** Evenly spaced chunks across everything, for "summarize this"-style questions that share no keywords with the text. */
export function overviewSample<T extends { chunk: Chunk }>(pool: T[], n: number): T[] {
  if (pool.length <= n) return pool;
  const picked: T[] = [];
  for (let i = 0; i < n; i++) picked.push(pool[Math.floor((i * pool.length) / n)]);
  return picked;
}

export function retrievalQuery(question: string, history: HistoryTurn[]): string {
  if (tokenize(question).length >= 3) return question;
  // Short follow-ups ("what about the second one?") borrow the previous question's terms.
  const prev = [...history].reverse().find(h => h.role === 'user');
  return prev ? `${prev.content} ${question}` : question;
}

export async function askNotebook(notebookId: string, question: string, opts: AskOptions = {}): Promise<AskResult> {
  const pool = await activeChunks(notebookId);
  if (!pool.length) throw new NoSourcesError();
  const history = opts.history ?? [];
  const titleOf = new Map(pool.map(p => [p.chunk.id, p.sourceTitle]));

  const limit = opts.limit ?? 6;
  let selected: Array<{ chunk: Chunk; sourceTitle: string }>;

  // Try hybrid search (BM25 + embeddings) if available; fall back to BM25.
  const useEmbeddings = await embeddingsAvailable();
  if (useEmbeddings) {
    const fused = await hybridSearch(pool, retrievalQuery(question, history), limit, limit);
    if (fused.length) selected = fused.map(h => ({ chunk: h.chunk, sourceTitle: h.sourceTitle }));
    else selected = [];
  } else {
    const hits = search(
      pool.map(p => p.chunk),
      retrievalQuery(question, history),
      limit,
    );
    selected = hits.length ? hits.map(h => ({ chunk: h.chunk, sourceTitle: titleOf.get(h.chunk.id) ?? '' })) : [];
  }

  if (!selected.length) {
    if (OVERVIEW_RE.test(question)) selected = overviewSample(pool, limit);
    else return { text: NO_MATCH_TEXT, citations: [], retrievalOnly: false, passages: [] };
  }

  const passages = toPassages(selected);
  opts.onPassages?.(passages);

  try {
    const raw = await generate(buildMessages(question, passages, history), { onToken: opts.onToken, signal: opts.signal });
    const { text, citations } = resolveCitations(raw, passages);
    return { text, citations, retrievalOnly: false, passages };
  } catch (e) {
    if (!(e instanceof AIUnavailableError)) throw e;
    return {
      text: OFFLINE_TEXT,
      citations: passages.map(p => toCitation(p, p.n)),
      retrievalOnly: true,
      notice: e.message,
      passages,
    };
  }
}
