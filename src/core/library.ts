/**
 * Content Library — the shared "what am I studying" model.
 *
 * A StudySet is a titled list of StudyItems of any content type (vocabulary,
 * language phrases, facts, science, math/formulas, code snippets, images…).
 * Mastery, Arcade, Speak, Paths and the Library UI all read the same sets, so
 * content is authored/imported once and usable in every mode.
 */
import { db } from './db.js';
import { uid, shuffle } from './util.js';

export type ContentType = 'vocab' | 'language' | 'facts' | 'science' | 'math' | 'history' | 'code' | 'images' | 'custom';

export interface ContentTypeInfo {
  id: ContentType;
  label: string;
  icon: string;
  promptLabel: string;
  answerLabel: string;
  blurb: string;
  /** Render prompt/answer in a monospace font. */
  mono?: boolean;
}

export const CONTENT_TYPES: readonly ContentTypeInfo[] = [
  { id: 'vocab', label: 'Vocabulary', icon: 'spell-check', promptLabel: 'Word', answerLabel: 'Meaning', blurb: 'Words with meanings and example sentences' },
  { id: 'language', label: 'Language', icon: 'languages', promptLabel: 'Phrase', answerLabel: 'Translation', blurb: 'Phrases and translations, with speech' },
  { id: 'facts', label: 'Facts & Q/A', icon: 'lightbulb', promptLabel: 'Question', answerLabel: 'Answer', blurb: 'Any question/answer pairs' },
  { id: 'science', label: 'Science', icon: 'atom', promptLabel: 'Concept', answerLabel: 'Explanation', blurb: 'Concepts, definitions, processes' },
  { id: 'math', label: 'Math & Formulas', icon: 'sigma', promptLabel: 'Problem / Formula', answerLabel: 'Solution', blurb: 'Formulas, problems, worked answers', mono: true },
  { id: 'history', label: 'History', icon: 'landmark', promptLabel: 'Event / Person', answerLabel: 'Detail', blurb: 'Events, people, dates' },
  { id: 'code', label: 'Code', icon: 'code-2', promptLabel: 'Snippet / Question', answerLabel: 'Output / Answer', blurb: 'Predict the output, name the concept', mono: true },
  { id: 'images', label: 'Images', icon: 'image', promptLabel: 'Image', answerLabel: 'Label', blurb: 'Identify pictures: anatomy, maps, art, diagrams' },
  { id: 'custom', label: 'Custom', icon: 'shapes', promptLabel: 'Front', answerLabel: 'Back', blurb: 'Whatever you want' },
] as const;

export function contentInfo(type: ContentType): ContentTypeInfo {
  return CONTENT_TYPES.find(c => c.id === type) ?? CONTENT_TYPES[CONTENT_TYPES.length - 1];
}

export interface StudyItem {
  id: string;
  /** The term / question / snippet shown first. May be empty when imageId is set. */
  prompt: string;
  /** The definition / answer. */
  answer: string;
  hint?: string;
  /** Example sentence or usage (shown in context, Membean-style). */
  example?: string;
  /** Shown after the learner answers. */
  explanation?: string;
  /** Blob id (core/media) of an image shown with the prompt. */
  imageId?: string;
  /** Authored wrong answers for multiple choice; others are borrowed from the set. */
  distractors?: string[];
  tags?: string[];
  /** Set when the item was generated from a notebook: lets Mastery show the source passage. */
  origin?: { notebookId: string; sourceId?: string; chunkId?: string };
}

export type SetSource = 'manual' | 'import' | 'ai' | 'deck' | 'starter';

export interface StudySet {
  id: string;
  title: string;
  description?: string;
  subject?: string;
  type: ContentType;
  items: StudyItem[];
  /** BCP-47 tags used by speech (e.g. 'es-ES' for the answer side). */
  promptLang?: string;
  answerLang?: string;
  source: SetSource;
  createdAt: number;
  updatedAt: number;
}

export function newItem(partial: Partial<StudyItem> & Pick<StudyItem, 'prompt' | 'answer'>): StudyItem {
  return { id: uid('it'), ...partial };
}

type Listener = () => void;
const listeners = new Set<Listener>();
db.onChange(c => {
  if (c === 'sets') listeners.forEach(l => l());
});

export const library = {
  async list(): Promise<StudySet[]> {
    const sets = await db.all<StudySet>('sets');
    return sets.sort((a, b) => b.updatedAt - a.updatedAt);
  },

  async get(id: string): Promise<StudySet | undefined> {
    return db.get<StudySet>('sets', id);
  },

  async save(set: StudySet): Promise<StudySet> {
    const next = { ...set, updatedAt: Date.now() };
    await db.put('sets', next.id, next);
    return next;
  },

  async create(partial: Partial<StudySet> & Pick<StudySet, 'title'>): Promise<StudySet> {
    const now = Date.now();
    const set: StudySet = {
      id: uid('set'),
      type: 'custom',
      items: [],
      source: 'manual',
      createdAt: now,
      updatedAt: now,
      ...partial,
    };
    await db.put('sets', set.id, set);
    return set;
  },

  async remove(id: string): Promise<void> {
    const set = await library.get(id);
    await db.delete('sets', id);
    // Orphaned mastery rows and images are cleaned up so storage doesn't grow forever.
    const mastery = await db.entries<unknown>('mastery');
    await Promise.all(mastery.filter(([k]) => k.startsWith(`${id}:`)).map(([k]) => db.delete('mastery', k)));
    if (set) {
      const { media } = await import('./media.js');
      await Promise.all(set.items.filter(i => i.imageId).map(i => media.remove(i.imageId!)));
    }
  },

  async addItems(setId: string, items: StudyItem[]): Promise<StudySet | undefined> {
    const set = await library.get(setId);
    if (!set) return undefined;
    return library.save({ ...set, items: [...set.items, ...items] });
  },

  async duplicate(id: string): Promise<StudySet | undefined> {
    const set = await library.get(id);
    if (!set) return undefined;
    const now = Date.now();
    const copy: StudySet = {
      ...set,
      id: uid('set'),
      title: `${set.title} (copy)`,
      items: set.items.map(i => ({ ...i, id: uid('it') })),
      createdAt: now,
      updatedAt: now,
    };
    await db.put('sets', copy.id, copy);
    return copy;
  },

  /** Subscribe to any change in the library (same tab). Returns unsubscribe. */
  subscribe(fn: Listener): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  /** Seeds the starter sets once so every mode has something to show on first run. */
  async ensureSeed(): Promise<void> {
    const flag = 'studyhub_v2_seeded';
    try {
      if (localStorage.getItem(flag)) return;
    } catch {
      /* continue; worst case we seed twice in a blocked-storage session */
    }
    const existing = await db.all<StudySet>('sets');
    if (!existing.length) {
      const { STARTER_SETS } = await import('../data/starter-sets.js');
      const now = Date.now();
      for (const s of STARTER_SETS) {
        await db.put('sets', s.id, { ...s, createdAt: now, updatedAt: now });
      }
    }
    try {
      localStorage.setItem(flag, '1');
    } catch {
      /* ignore */
    }
  },
};

export interface Choices {
  options: string[];
  correctIndex: number;
}

/**
 * Multiple-choice options for an item: its authored distractors first, then
 * answers borrowed from other items in the set. Returns fewer than `n`
 * options when the set is tiny — callers should fall back to typing then.
 */
export function buildChoices(set: StudySet, item: StudyItem, n = 4): Choices {
  const correct = item.answer.trim();
  const pool = new Set<string>();
  for (const d of item.distractors ?? []) if (d.trim() && d.trim() !== correct) pool.add(d.trim());
  for (const other of shuffle(set.items)) {
    if (pool.size >= n * 2) break;
    const a = other.answer.trim();
    if (other.id !== item.id && a && a !== correct) pool.add(a);
  }
  const wrong = shuffle([...pool]).slice(0, n - 1);
  const options = shuffle([correct, ...wrong]);
  return { options, correctIndex: options.indexOf(correct) };
}

/** True if the set has enough distinct answers for real multiple choice. */
export function canMultipleChoice(set: StudySet, min = 3): boolean {
  return new Set(set.items.map(i => i.answer.trim()).filter(Boolean)).size >= min;
}
