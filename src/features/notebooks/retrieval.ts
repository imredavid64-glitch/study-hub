/**
 * Keyword retrieval (BM25) over a notebook's chunks. No embeddings: it runs
 * offline, instantly, and is good enough for a few documents. A vector index
 * can later be blended in behind the same `search` signature.
 */
import type { Chunk } from './types.js';

const STOP = new Set(
  ('a an and are as at be but by for from has have he her his how i if in into is it its me my no not of on or our she so ' +
    'than that the their them then there these they this to up us was we were what when where which who why will with you your ' +
    'about can could do does did should would tell explain describe please give').split(' '),
);

/** Very light suffix stripping so "cells"/"cell" and "running"/"run" match. */
export function stem(word: string): string {
  let w = word;
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  else if (w.length > 4 && w.endsWith('es')) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  return w;
}

export function tokenize(text: string): string[] {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.filter(w => w.length > 1 && !STOP.has(w)).map(stem);
}

export interface Hit {
  chunk: Chunk;
  score: number;
}

const K1 = 1.4;
const B = 0.75;

export function search(chunks: Chunk[], query: string, limit = 6): Hit[] {
  const q = [...new Set(tokenize(query))];
  if (!q.length || !chunks.length) return [];

  const docs = chunks.map(c => {
    const tf = new Map<string, number>();
    const tokens = tokenize(c.text);
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    return { c, tf, len: tokens.length };
  });
  const avgLen = docs.reduce((n, d) => n + d.len, 0) / docs.length || 1;
  const N = docs.length;

  const idf = new Map<string, number>();
  for (const t of q) {
    const df = docs.reduce((n, d) => n + (d.tf.has(t) ? 1 : 0), 0);
    idf.set(t, Math.log(1 + (N - df + 0.5) / (df + 0.5)));
  }

  const hits: Hit[] = [];
  for (const d of docs) {
    let score = 0;
    for (const t of q) {
      const f = d.tf.get(t);
      if (!f) continue;
      score += idf.get(t)! * ((f * (K1 + 1)) / (f + K1 * (1 - B + (B * d.len) / avgLen)));
    }
    if (score > 0) hits.push({ chunk: d.c, score });
  }
  return hits.sort((a, b) => b.score - a.score || a.chunk.index - b.chunk.index).slice(0, limit);
}
