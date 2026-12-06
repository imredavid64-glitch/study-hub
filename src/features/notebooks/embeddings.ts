/** Local embeddings using transformers.js (all-MiniLM-L6-v2 via ONNX). */
import { db } from '../../core/db.js';
import type { Chunk } from './types.js';

type Extractor = { extract: (texts: string[], opts?: { pooling?: 'mean' | 'cls' }) => Promise<Float32Array<ArrayBufferLike>[]> } | null;
let extractorPromise: Promise<Extractor> | null = null;
let initError: Error | null = null;

/** Load the extractor once (lazy). Returns null if unavailable. */
async function getExtractor(): Promise<Extractor> {
  if (extractorPromise) return extractorPromise;
  if (initError) return null;
  extractorPromise = (async (): Promise<Extractor> => {
    try {
      const { pipeline } = await import('@xenova/transformers');
      const extractor = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', {
        quantized: true,
        progress_callback: () => {},
      });
      return {
        extract: async (texts: string[]) => {
          const out: Float32Array[] = [];
          for (const t of texts) {
            const res = await extractor(t, { pooling: 'mean', normalize: true });
            out.push(res.data as Float32Array);
          }
          return out;
        },
      };
    } catch (e) {
      initError = e instanceof Error ? e : new Error(String(e));
      console.warn('[embeddings] failed to load:', initError.message);
      return null;
    }
  })();
  return extractorPromise;
}

/** Key: chunkId, value: Float32Array (384 dims) */
const EMBEDDINGS_STORE = 'chunkEmbeddings';

export async function ensureEmbeddings(chunks: Chunk[], _sourceId: string): Promise<void> {
  const extractor = await getExtractor();
  if (!extractor) return;
  const missing: { id: string; text: string }[] = [];
  for (const c of chunks) {
    const existing = await db.get<Float32Array>(EMBEDDINGS_STORE, c.id);
    if (!existing) missing.push({ id: c.id, text: c.text });
  }
  if (!missing.length) return;
  try {
    const vecs = await extractor.extract(missing.map(m => m.text));
    for (let i = 0; i < missing.length; i++) {
      await db.put(EMBEDDINGS_STORE, missing[i].id, vecs[i]);
    }
  } catch (e) {
    console.warn('[embeddings] failed to compute:', e instanceof Error ? e.message : e);
  }
}

export async function getEmbedding(chunkId: string): Promise<Float32Array | undefined> {
  return db.get<Float32Array>(EMBEDDINGS_STORE, chunkId);
}

export async function getEmbeddings(chunkIds: string[]): Promise<Map<string, Float32Array>> {
  const out = new Map<string, Float32Array>();
  for (const id of chunkIds) {
    const v = await db.get<Float32Array>(EMBEDDINGS_STORE, id);
    if (v) out.set(id, v);
  }
  return out;
}

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}

export interface VectorHit {
  chunk: Chunk;
  score: number;
  sourceTitle: string;
}

/** Hybrid search: BM25 + cosine, returns top `limit` */
export async function hybridSearch(
  chunks: Array<{ chunk: Chunk; sourceTitle: string }>,
  query: string,
  bm25Limit: number,
  vectorLimit: number,
): Promise<VectorHit[]> {
  const { search } = await import('./retrieval.js');
  const bm25Hits = search(chunks.map(c => c.chunk), query, bm25Limit);
  const extractor = await getExtractor();
  if (!extractor) {
    const sourceById = new Map(chunks.map(c => [c.chunk.id, c.sourceTitle]));
    return bm25Hits.map(h => ({ chunk: h.chunk, score: h.score, sourceTitle: sourceById.get(h.chunk.id) ?? '' }));
  }

  const qvec = (await extractor.extract([query]))[0];
  const chunkIds = [...new Set(chunks.map(c => c.chunk.id))];
  const vecMap = await getEmbeddings(chunkIds);

  const vectorHits: VectorHit[] = [];
  for (const c of chunks) {
    const v = vecMap.get(c.chunk.id);
    if (!v) continue;
    vectorHits.push({ chunk: c.chunk, score: cosineSimilarity(qvec, v), sourceTitle: c.sourceTitle });
  }
  vectorHits.sort((a, b) => b.score - a.score);
  vectorHits.length = Math.min(vectorHits.length, vectorLimit);

  // Merge: RRF (reciprocal rank fusion)
  const bm25Rank = new Map(bm25Hits.map((h, i) => [h.chunk.id, i + 1]));
  const vecRank = new Map(vectorHits.map((h, i) => [h.chunk.id, i + 1]));
  const allIds = new Set([...bm25Rank.keys(), ...vecRank.keys()]);
  const K = 60;
  const fused: VectorHit[] = [];
  for (const id of allIds) {
    const br = bm25Rank.get(id) ?? 1e9;
    const vr = vecRank.get(id) ?? 1e9;
    const score = 1 / (K + br) + 1 / (K + vr);
    const ch = chunks.find(c => c.chunk.id === id);
    if (ch) fused.push({ chunk: ch.chunk, score, sourceTitle: ch.sourceTitle });
  }
  fused.sort((a, b) => b.score - a.score);
  return fused.slice(0, Math.max(bm25Limit, vectorLimit));
}

export async function isAvailable(): Promise<boolean> {
  const ext = await getExtractor();
  return !!ext;
}