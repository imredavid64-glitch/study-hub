/**
 * Turn outside content into StudyItems: pasted text (Quizlet/Anki/CSV/TSV/
 * "term - definition"/Q:A:), JSON, existing flashcard decks, image files, or
 * an AI-generated topic. Exporters go the other way.
 */
import { ai } from './ai.js';
import { media } from './media.js';
import { state } from './state.js';
import { newItem, type ContentType, type StudyItem, type StudySet } from './library.js';

export interface ParseResult {
  items: StudyItem[];
  /** How the text was interpreted, shown to the user ("Tab-separated", …). */
  format: string;
  skipped: number;
}

/** RFC-4180-ish CSV line splitter (quotes, escaped quotes). */
function splitCSVLine(line: string, sep = ','): string[] {
  const out: string[] = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') inQ = false;
      else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === sep) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map(s => s.trim());
}

function pair(prompt: string, answer: string, extra?: string): StudyItem | null {
  const p = prompt.trim();
  const a = answer.trim();
  if (!p || !a) return null;
  return newItem({ prompt: p, answer: a, ...(extra?.trim() ? { example: extra.trim() } : {}) });
}

/** Auto-detects the delimiter style. Third column (if any) becomes the example sentence. */
export function parseText(text: string): ParseResult {
  const raw = text.replace(/\r\n?/g, '\n').trim();
  if (!raw) return { items: [], format: 'empty', skipped: 0 };
  const lines = raw.split('\n').filter(l => l.trim());
  let skipped = 0;
  const items: StudyItem[] = [];
  const push = (it: StudyItem | null) => (it ? items.push(it) : skipped++);

  // Q:/A: blocks
  if (lines.some(l => /^\s*(q|question)\s*[:.]/i.test(l)) && lines.some(l => /^\s*(a|answer)\s*[:.]/i.test(l))) {
    let q: string | null = null;
    for (const l of lines) {
      const qm = l.match(/^\s*(?:q|question)\s*[:.]\s*(.*)$/i);
      const am = l.match(/^\s*(?:a|answer)\s*[:.]\s*(.*)$/i);
      if (qm) q = qm[1];
      else if (am && q !== null) {
        push(pair(q, am[1]));
        q = null;
      }
    }
    return { items, format: 'Q: / A: blocks', skipped };
  }

  const tabbed = lines.filter(l => l.includes('\t')).length > lines.length / 2;
  if (tabbed) {
    for (const l of lines) {
      const [p = '', a = '', e = ''] = l.split('\t');
      push(pair(p, a, e));
    }
    return { items, format: 'Tab-separated (Quizlet / Anki / spreadsheet)', skipped };
  }

  if (lines.filter(l => l.includes(' :: ')).length > lines.length / 2) {
    for (const l of lines) {
      const [p = '', a = '', e = ''] = l.split(' :: ');
      push(pair(p, a, e));
    }
    return { items, format: '"term :: definition"', skipped };
  }

  if (lines.filter(l => l.includes(',')).length > lines.length / 2) {
    const rows = lines.map(l => splitCSVLine(l));
    const headerish = /^(term|word|front|question|prompt)$/i.test(rows[0][0] ?? '') && rows.length > 1;
    for (const r of headerish ? rows.slice(1) : rows) push(pair(r[0] ?? '', r[1] ?? '', r[2]));
    return { items, format: 'CSV', skipped };
  }

  for (const l of lines) {
    const m = l.match(/^(.+?)\s+[-–—]\s+(.+)$/) ?? l.match(/^(.+?)\s*[:=]\s+(.+)$/);
    push(m ? pair(m[1], m[2]) : null);
  }
  return { items, format: items.length ? '"term - definition"' : 'unrecognized', skipped };
}

const PROMPT_KEYS = ['prompt', 'front', 'term', 'word', 'question', 'q'];
const ANSWER_KEYS = ['answer', 'back', 'definition', 'meaning', 'a'];

function pickKey(o: Record<string, unknown>, keys: string[]): string {
  for (const k of keys) if (typeof o[k] === 'string' && (o[k] as string).trim()) return o[k] as string;
  return '';
}

/** Accepts a Study Hub set export, `{items:[...]}`, a bare array, or `{flashcards:[...]}`. */
export function parseJSON(text: string): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { items: [], format: 'invalid JSON', skipped: 0 };
  }
  const list: unknown[] = Array.isArray(data)
    ? data
    : Array.isArray((data as { items?: unknown[] })?.items)
      ? (data as { items: unknown[] }).items
      : Array.isArray((data as { flashcards?: unknown[] })?.flashcards)
        ? (data as { flashcards: unknown[] }).flashcards
        : [];
  let skipped = 0;
  const items: StudyItem[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') {
      skipped++;
      continue;
    }
    const o = entry as Record<string, unknown>;
    const p = pickKey(o, PROMPT_KEYS);
    const a = pickKey(o, ANSWER_KEYS);
    if (!p || !a) {
      skipped++;
      continue;
    }
    items.push(
      newItem({
        prompt: p,
        answer: a,
        ...(typeof o.hint === 'string' ? { hint: o.hint } : {}),
        ...(typeof o.example === 'string' ? { example: o.example } : {}),
        ...(typeof o.explanation === 'string' ? { explanation: o.explanation } : {}),
        ...(Array.isArray(o.distractors) ? { distractors: o.distractors.filter((d): d is string => typeof d === 'string') } : {}),
      }),
    );
  }
  return { items, format: 'JSON', skipped };
}

/** Cloze `{{c1::answer}}` cards become fill-in-the-blank items. */
function clozeToItem(text: string): StudyItem | null {
  const answers: string[] = [];
  const prompt = text.replace(/\{\{c\d+::(.*?)(?:::.*?)?\}\}/g, (_, a: string) => {
    answers.push(a);
    return '_____';
  });
  return answers.length ? pair(prompt, answers.join(' / ')) : null;
}

/** Import an existing flashcard deck from the main app state. */
export function fromDeck(deckId: string): { title: string; items: StudyItem[] } | null {
  const s = state.getState();
  const deck = s.decks.find(d => d.id === deckId);
  if (!deck) return null;
  const items: StudyItem[] = [];
  for (const c of s.flashcards.filter(f => f.deckId === deckId)) {
    const it = c.type === 'cloze' ? (clozeToItem(c.question) ?? pair(c.question, c.answer)) : pair(c.question, c.answer);
    if (it) items.push({ ...it, tags: c.tags });
  }
  return { title: deck.name, items };
}

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;

/** "left-ventricle_2.png" → "Left ventricle 2" */
export function labelFromFilename(name: string): string {
  const base = name.replace(IMAGE_EXT, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return base ? base[0].toUpperCase() + base.slice(1) : '';
}

/**
 * Image import: each image becomes an item; the label defaults to the file
 * name (editable afterwards). Non-images are skipped.
 */
export async function fromImages(files: File[]): Promise<ParseResult> {
  const items: StudyItem[] = [];
  let skipped = 0;
  for (const f of files) {
    if (!f.type.startsWith('image/') && !IMAGE_EXT.test(f.name)) {
      skipped++;
      continue;
    }
    const imageId = await media.save(f, f.name);
    items.push(newItem({ prompt: '', answer: labelFromFilename(f.name) || 'Untitled', imageId }));
  }
  return { items, format: 'Images', skipped };
}

export interface AIGenerateOptions {
  topic: string;
  type: ContentType;
  count: number;
  /** e.g. "Spanish → English", grade level, exam board… */
  notes?: string;
}

const TYPE_GUIDE: Record<ContentType, string> = {
  vocab: 'vocabulary words: prompt = the word, answer = a concise definition, example = a natural example sentence using the word',
  language: 'foreign-language phrases: prompt = phrase in the target language, answer = the English translation, example = a short usage sentence',
  facts: 'question/answer pairs: prompt = a clear question, answer = a short answer',
  science: 'science concepts: prompt = the concept or question, answer = a clear short explanation',
  math: 'math problems or formulas: prompt = the problem or formula name, answer = the solution/formula, explanation = brief working',
  history: 'history items: prompt = event/person/question, answer = key detail with date',
  code: 'programming questions: prompt = a short code snippet or question, answer = the output or concise answer, explanation = why',
  images: 'visual-identification topics: prompt = what to identify, answer = the label',
  custom: 'flashcards: prompt = front, answer = back',
};

/** Generate items with AI. Throws AIUnavailableError when offline/unconfigured. */
export async function fromAI(opts: AIGenerateOptions): Promise<ParseResult> {
  const count = Math.min(Math.max(opts.count, 3), 40);
  const data = await ai.json<Array<Record<string, unknown>>>(
    `Create ${count} study items about "${opts.topic}". Content type: ${TYPE_GUIDE[opts.type]}.` +
      (opts.notes ? ` Extra instructions: ${opts.notes}.` : '') +
      ` Return a JSON array of objects with keys: prompt, answer, example (optional), hint (optional), explanation (optional), distractors (optional array of 3 plausible WRONG answers).`,
    { maxTokens: 4096 },
  );
  const parsed = parseJSON(JSON.stringify(data));
  return { ...parsed, format: 'AI generated' };
}

function csvCell(v: string): string {
  return /[",\n\t]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function toCSV(set: StudySet): string {
  return set.items.map(i => [i.prompt, i.answer, i.example ?? ''].map(csvCell).join(',')).join('\n');
}

export function toTSV(set: StudySet): string {
  return set.items.map(i => [i.prompt, i.answer, i.example ?? ''].map(v => v.replace(/[\t\n]/g, ' ')).join('\t')).join('\n');
}

/** Study Hub's own format (images are not embedded — they stay on this device). */
export function toJSON(set: StudySet): string {
  const { id: _id, createdAt: _c, updatedAt: _u, items, ...rest } = set;
  return JSON.stringify({ ...rest, items: items.map(({ id: _i, imageId: _img, ...it }) => it) }, null, 2);
}
