/**
 * Persistence for Question Banks + Study Map, in db 'misc'. Reads are defensive: a corrupt document
 * yields an empty value, never a throw. No localStorage.
 */
import { db } from '../../core/db.js';
import {
  emptyProgress,
  normalizeQuestions,
  type Bank,
  type BankProgress,
  type ProgressMap,
  type QuestionStat,
} from './banks.js';

export const PROGRESS_DOC = 'qbank-progress-v1';
export const CUSTOM_DOC = 'qbank-custom-banks-v1';
export const TICKS_DOC = 'studymap-ticks-v1';

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0;
}

export function sanitizeProgress(raw: unknown): ProgressMap {
  const out: ProgressMap = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!v || typeof v !== 'object') continue;
    const p = v as Partial<BankProgress>;
    const byQuestion: Record<string, QuestionStat> = {};
    if (p.byQuestion && typeof p.byQuestion === 'object') {
      for (const [k, s] of Object.entries(p.byQuestion)) {
        if (!s || typeof s !== 'object') continue;
        const tried = num((s as QuestionStat).tried);
        const correct = Math.min(tried, num((s as QuestionStat).correct));
        byQuestion[k] = { correct, tried };
      }
    }
    out[id] = { ...emptyProgress(), attempts: num(p.attempts), correct: num(p.correct), total: num(p.total), lastPct: num(p.lastPct), bestPct: num(p.bestPct), lastAt: num(p.lastAt), byQuestion };
  }
  return out;
}

export function sanitizeBanks(raw: unknown): Bank[] {
  if (!Array.isArray(raw)) return [];
  const out: Bank[] = [];
  const seen = new Set<string>();
  for (const b of raw) {
    if (!b || typeof b !== 'object') continue;
    const r = b as Partial<Bank>;
    if (typeof r.id !== 'string' || !r.id || seen.has(r.id)) continue;
    seen.add(r.id);
    const { questions } = normalizeQuestions(Array.isArray(r.questions) ? r.questions : []);
    out.push({
      id: r.id,
      name: typeof r.name === 'string' && r.name.trim() ? r.name : 'Untitled bank',
      exam: typeof r.exam === 'string' && r.exam ? r.exam : 'Custom',
      subject: typeof r.subject === 'string' && r.subject ? r.subject : 'General',
      icon: typeof r.icon === 'string' && r.icon ? r.icon : '✏️',
      desc: typeof r.desc === 'string' ? r.desc : '',
      custom: true,
      questions,
    });
  }
  return out;
}

export function sanitizeTicks(raw: unknown): string[] {
  return Array.isArray(raw) ? Array.from(new Set(raw.filter((x): x is string => typeof x === 'string'))) : [];
}

export const qbankStore = {
  async loadProgress(): Promise<ProgressMap> {
    return sanitizeProgress(await db.get<unknown>('misc', PROGRESS_DOC));
  },
  async saveProgress(map: ProgressMap): Promise<void> {
    await db.put('misc', PROGRESS_DOC, map);
  },
  async loadCustomBanks(): Promise<Bank[]> {
    return sanitizeBanks(await db.get<unknown>('misc', CUSTOM_DOC));
  },
  async saveCustomBanks(banks: Bank[]): Promise<void> {
    await db.put('misc', CUSTOM_DOC, banks);
  },
  async loadTicks(): Promise<Set<string>> {
    return new Set(sanitizeTicks(await db.get<unknown>('misc', TICKS_DOC)));
  },
  async saveTicks(ticks: ReadonlySet<string>): Promise<void> {
    await db.put('misc', TICKS_DOC, Array.from(ticks));
  },
};
