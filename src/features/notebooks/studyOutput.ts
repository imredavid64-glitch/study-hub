/** Turn a notebook (its sources and chat) into a StudySet. */
import { AIUnavailableError, ai } from '../../core/ai.js';
import { library, newItem, type StudySet, type StudyItem } from '../../core/library.js';
import type { ContentType } from '../../core/library.js';
import { linkItemsToNotebook } from './masteryLink.js';
import { activeChunks } from './store.js';
import type { Chunk } from './types.js';

const TYPE_GUIDE: Record<ContentType, string> = {
  vocab: 'vocabulary words: prompt = the word, answer = a concise definition, example = a natural example sentence',
  language: 'foreign-language phrases: prompt = phrase in the target language, answer = the English translation, example = a short usage sentence',
  facts: 'question/answer pairs: prompt = a clear question, answer = a short answer',
  science: 'science concepts: prompt = the concept or question, answer = a clear short explanation',
  math: 'math problems or formulas: prompt = the problem or formula name, answer = the solution/formula, explanation = brief working',
  history: 'history items: prompt = event/person/question, answer = key detail with date',
  code: 'programming questions: prompt = a short code snippet or question, answer = the output or concise answer, explanation = why',
  images: 'visual-identification topics: prompt = what to identify, answer = the label',
  custom: 'flashcards: prompt = front, answer = back',
};

export interface NotebookSource {
  title: string;
  text: string;
}

export interface BuildSetOptions {
  notebookId: string;
  title: string;
  subject: string;
  type: ContentType;
  count?: number;
  /** Optional notes to steer generation. */
  notes?: string;
  /** Optional existing set to append to. */
  appendToSetId?: string;
}

export interface BuildSetResult {
  setId: string;
  itemsAdded: number;
}

/** Extract up to ~12k chars from enabled sources, annotated with source titles. */
export async function gatherContext(notebookId: string): Promise<string> {
  const pool = await activeChunks(notebookId);
  if (!pool.length) return '';
  const bySrc = new Map<string, { title: string; chunks: Array<{ chunk: Chunk; sourceTitle: string }> }>();
  for (const p of pool) {
    const entry = bySrc.get(p.chunk.sourceId) ?? { title: p.sourceTitle, chunks: [] };
    entry.chunks.push(p);
    bySrc.set(p.chunk.sourceId, entry);
  }
  const parts: string[] = [];
  let total = 0;
  const LIMIT = 12000;
  for (const [, { title, chunks }] of bySrc) {
    const text = chunks.map(c => c.chunk.text).join('\n\n');
    const piece = `=== ${title} ===\n${text}`;
    if (total + piece.length > LIMIT) break;
    parts.push(piece);
    total += piece.length;
  }
  return parts.join('\n\n');
}

/** Generate study items from the notebook's sources. */
export async function buildStudySetFromNotebook(opts: BuildSetOptions): Promise<BuildSetResult> {
  const { notebookId, title, subject, type, count = 15, notes, appendToSetId } = opts;

  const sourceText = await gatherContext(notebookId);
  if (!sourceText.trim()) throw new Error('No source text to generate from.');

  const prompt = `Create ${Math.min(Math.max(count, 3), 40)} study items from the material below.

Content type: ${TYPE_GUIDE[type]}${notes ? `\nExtra instructions: ${notes}.` : ''}

Return a JSON array of objects with keys:
  prompt, answer, example (optional), hint (optional), explanation (optional), distractors (optional array of 3 plausible WRONG answers).

Material:
${sourceText}`;

  let data: Array<Record<string, unknown>>;
  try {
    data = await ai.json<Array<Record<string, unknown>>>(
      prompt,
      { maxTokens: 4096 },
    );
  } catch (e) {
    if (e instanceof AIUnavailableError) throw new Error('AI unavailable — cannot generate study items.');
    throw e;
  }

  const items: StudyItem[] = [];
  for (const row of data) {
    const prompt = String(row.prompt ?? '').trim();
    const answer = String(row.answer ?? '').trim();
    if (!prompt || !answer) continue;
    items.push(newItem({
      prompt,
      answer,
      example: row.example ? String(row.example).trim() : undefined,
      hint: row.hint ? String(row.hint).trim() : undefined,
      explanation: row.explanation ? String(row.explanation).trim() : undefined,
      distractors: Array.isArray(row.distractors) ? row.distractors.map(String) : undefined,
      tags: ['notebook'],
    }));
  }

  if (!items.length) throw new Error('The model returned no valid items.');
  const linked = await linkItemsToNotebook(notebookId, items);

  let set: StudySet | undefined;
  if (appendToSetId) {
    set = await library.get(appendToSetId);
    if (set) {
      await library.save({ ...set, items: [...set.items, ...linked] });
    }
  }
  if (!set) {
    set = await library.create({ title, subject, type, source: 'ai', items: linked });
  }
  return { setId: set.id, itemsAdded: linked.length };
}