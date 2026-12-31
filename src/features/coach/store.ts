/**
 * Persistence for the coach: one versioned document per kind in db 'misc'.
 * Reads are defensive (a corrupt document yields an empty list, never a throw).
 */
import { db } from '../../core/db.js';
import { normalizeReflections, type Reflection } from './reflection.js';
import { normalizeEssayRecords, type EssayRecord } from './essay.js';

export const REFLECTIONS_DOC = 'coach-reflections-v1';
export const ESSAYS_DOC = 'coach-essays-v1';
export const PREFS_DOC = 'coach-prefs-v1';

interface Versioned<T> {
  version: 1;
  items: T[];
}

export interface CoachPrefs {
  /** false = never call AI, always use the on-device heuristics. */
  useAI: boolean;
}

async function readItems(docId: string): Promise<unknown[]> {
  const doc = await db.get<Versioned<unknown>>('misc', docId);
  return doc && Array.isArray(doc.items) ? doc.items : [];
}

export const coachStore = {
  async loadReflections(): Promise<Reflection[]> {
    return normalizeReflections(await readItems(REFLECTIONS_DOC));
  },
  async saveReflections(items: Reflection[]): Promise<void> {
    await db.put<Versioned<Reflection>>('misc', REFLECTIONS_DOC, { version: 1, items });
  },
  async loadEssays(): Promise<EssayRecord[]> {
    return normalizeEssayRecords(await readItems(ESSAYS_DOC));
  },
  async saveEssays(items: EssayRecord[]): Promise<void> {
    await db.put<Versioned<EssayRecord>>('misc', ESSAYS_DOC, { version: 1, items });
  },
  async loadPrefs(): Promise<CoachPrefs> {
    const doc = await db.get<Partial<CoachPrefs>>('misc', PREFS_DOC);
    return { useAI: doc?.useAI !== false };
  },
  async savePrefs(prefs: CoachPrefs): Promise<void> {
    await db.put('misc', PREFS_DOC, { useAI: !!prefs.useAI });
  },
};
