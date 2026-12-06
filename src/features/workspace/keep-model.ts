/**
 * Notes board — pure model. No DOM, no storage: sorting, filtering, checklist
 * operations, label bookkeeping and the note -> study-set conversion live here
 * so they can be unit tested.
 */
import { uid } from '../../core/util.js';
import { newItem, type StudyItem } from '../../core/library.js';
import { parseText } from '../../core/importers.js';

export type NoteColor = 'default' | 'red' | 'orange' | 'yellow' | 'green' | 'teal' | 'blue' | 'purple' | 'pink' | 'gray';

export const NOTE_COLORS: ReadonlyArray<{ id: NoteColor; label: string }> = [
  { id: 'default', label: 'Default' },
  { id: 'red', label: 'Coral' },
  { id: 'orange', label: 'Peach' },
  { id: 'yellow', label: 'Sun' },
  { id: 'green', label: 'Mint' },
  { id: 'teal', label: 'Teal' },
  { id: 'blue', label: 'Sky' },
  { id: 'purple', label: 'Lavender' },
  { id: 'pink', label: 'Rose' },
  { id: 'gray', label: 'Stone' },
];

export interface CheckItem {
  id: string;
  text: string;
  done: boolean;
}

export interface Note {
  id: string;
  kind: 'text' | 'list';
  title: string;
  body: string;
  items: CheckItem[];
  color: NoteColor;
  pinned: boolean;
  archived: boolean;
  trashed: boolean;
  trashedAt?: number;
  labels: string[];
  /** Blob ids (core/media). */
  imageIds: string[];
  /** `datetime-local` string ("2026-12-24T09:30") or a bare date. */
  reminder?: string;
  hideDone: boolean;
  /** Ascending; lower sorts first inside its pinned/unpinned group. */
  order: number;
  createdAt: number;
  updatedAt: number;
}

export const TRASH_DAYS = 7;

export function newNote(partial: Partial<Note> = {}, now = Date.now()): Note {
  return {
    id: uid('keep'),
    kind: 'text',
    title: '',
    body: '',
    items: [],
    color: 'default',
    pinned: false,
    archived: false,
    trashed: false,
    labels: [],
    imageIds: [],
    hideDone: false,
    order: 0,
    createdAt: now,
    updatedAt: now,
    ...partial,
  };
}

/** Stored notes may predate a field; fill gaps so the UI never sees undefined arrays. */
export function normalizeNote(raw: Partial<Note> & { id: string }): Note {
  return { ...newNote({}, raw.createdAt ?? Date.now()), ...raw, items: raw.items ?? [], labels: raw.labels ?? [], imageIds: raw.imageIds ?? [] };
}

export function isEmptyNote(n: Note): boolean {
  if (n.title.trim() || n.imageIds.length) return false;
  if (n.kind === 'list') return !n.items.some(i => i.text.trim());
  return !n.body.trim();
}

// ------------------------------------------------------------------ filtering

export type KeepView = 'notes' | 'reminders' | 'archive' | 'trash';

export interface KeepFilter {
  view: KeepView;
  label?: string;
  query?: string;
}

export function matchesQuery(n: Note, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = [n.title, n.body, ...n.items.map(i => i.text), ...n.labels].join('\n').toLowerCase();
  return q.split(/\s+/).every(term => hay.includes(term));
}

export function filterNotes(notes: readonly Note[], f: KeepFilter): Note[] {
  return notes.filter(n => {
    switch (f.view) {
      case 'trash':
        if (!n.trashed) return false;
        break;
      case 'archive':
        if (n.trashed || !n.archived) return false;
        break;
      case 'reminders':
        if (n.trashed || n.archived || !n.reminder) return false;
        break;
      default:
        if (n.trashed || n.archived) return false;
    }
    if (f.label && !n.labels.includes(f.label)) return false;
    return matchesQuery(n, f.query ?? '');
  });
}

/** Pinned first, then manual order, then most recently edited. */
export function sortNotes(notes: readonly Note[]): Note[] {
  return notes.slice().sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.order - b.order || b.updatedAt - a.updatedAt);
}

export function reminderSort(notes: readonly Note[]): Note[] {
  return notes.slice().sort((a, b) => (a.reminder ?? '').localeCompare(b.reminder ?? ''));
}

/** Order value that puts a note at the very top of its group. */
export function topOrder(notes: readonly Note[]): number {
  return notes.length ? Math.min(...notes.map(n => n.order)) - 1 : 0;
}

// ------------------------------------------------------------------- ordering

function sameGroup(a: Note, b: Note): boolean {
  return a.pinned === b.pinned && a.archived === b.archived && a.trashed === b.trashed;
}

/**
 * Move `dragId` next to `targetId` (before by default). Only notes in the same
 * pinned/archived group are re-indexed. Returns the notes whose `order` changed.
 */
export function reorderNotes(notes: readonly Note[], dragId: string, targetId: string, after = false): Note[] {
  const drag = notes.find(n => n.id === dragId);
  const target = notes.find(n => n.id === targetId);
  if (!drag || !target || drag.id === target.id || !sameGroup(drag, target)) return [];
  const group = sortNotes(notes.filter(n => sameGroup(n, drag)));
  const without = group.filter(n => n.id !== dragId);
  const at = without.findIndex(n => n.id === targetId) + (after ? 1 : 0);
  without.splice(at, 0, drag);
  const changed: Note[] = [];
  without.forEach((n, i) => {
    if (n.order !== i) changed.push({ ...n, order: i });
  });
  return changed;
}

/** Keyboard reorder: shift a note one slot earlier (-1) or later (+1) in its group. */
export function moveNoteBy(notes: readonly Note[], id: string, delta: -1 | 1): Note[] {
  const n = notes.find(x => x.id === id);
  if (!n) return [];
  const group = sortNotes(notes.filter(x => sameGroup(x, n)));
  const i = group.findIndex(x => x.id === id);
  const j = i + delta;
  if (j < 0 || j >= group.length) return [];
  return reorderNotes(notes, id, group[j].id, delta > 0);
}

// --------------------------------------------------------------------- labels

export function normalizeLabel(s: string): string {
  return s.replace(/\s+/g, ' ').trim().slice(0, 32);
}

export function listLabels(notes: readonly Note[]): Array<{ name: string; count: number }> {
  const counts = new Map<string, number>();
  for (const n of notes) {
    if (n.trashed) continue;
    for (const l of n.labels) counts.set(l, (counts.get(l) ?? 0) + 1);
  }
  const entries: Array<[string, number]> = [];
  counts.forEach((count, name) => entries.push([name, count]));
  return entries.map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name));
}

export function toggleLabel(labels: readonly string[], label: string): string[] {
  const l = normalizeLabel(label);
  if (!l) return labels.slice();
  return labels.includes(l) ? labels.filter(x => x !== l) : [...labels, l];
}

/** Renaming onto an existing label merges them. Returns changed notes. */
export function renameLabel(notes: readonly Note[], from: string, to: string): Note[] {
  const next = normalizeLabel(to);
  if (!next || next === from) return [];
  return notes
    .filter(n => n.labels.includes(from))
    .map(n => {
      const mapped = n.labels.map(l => (l === from ? next : l));
      const unique: string[] = [];
      for (const l of mapped) if (!unique.includes(l)) unique.push(l);
      return { ...n, labels: unique };
    });
}

export function deleteLabel(notes: readonly Note[], label: string): Note[] {
  return notes.filter(n => n.labels.includes(label)).map(n => ({ ...n, labels: n.labels.filter(l => l !== label) }));
}

// ------------------------------------------------------------------ checklist

export function addItem(items: readonly CheckItem[], text = '', at = items.length): CheckItem[] {
  const out = items.slice();
  out.splice(Math.max(0, Math.min(at, out.length)), 0, { id: uid('ci'), text, done: false });
  return out;
}

export function toggleItem(items: readonly CheckItem[], id: string): CheckItem[] {
  return items.map(i => (i.id === id ? { ...i, done: !i.done } : i));
}

export function updateItem(items: readonly CheckItem[], id: string, text: string): CheckItem[] {
  return items.map(i => (i.id === id ? { ...i, text } : i));
}

export function removeItem(items: readonly CheckItem[], id: string): CheckItem[] {
  return items.filter(i => i.id !== id);
}

export function moveItem(items: readonly CheckItem[], from: number, to: number): CheckItem[] {
  if (from === to || from < 0 || from >= items.length) return items.slice();
  const out = items.slice();
  const [it] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(to, out.length)), 0, it);
  return out;
}

export function moveItemBy(items: readonly CheckItem[], id: string, delta: -1 | 1): CheckItem[] {
  const i = items.findIndex(x => x.id === id);
  if (i < 0) return items.slice();
  const j = i + delta;
  return j < 0 || j >= items.length ? items.slice() : moveItem(items, i, j);
}

export function clearCompleted(items: readonly CheckItem[]): CheckItem[] {
  return items.filter(i => !i.done);
}

export function checklistProgress(items: readonly CheckItem[]): { done: number; total: number } {
  const filled = items.filter(i => i.text.trim());
  return { done: filled.filter(i => i.done).length, total: filled.length };
}

/** Items to display, honouring "hide completed". */
export function visibleItems(n: Pick<Note, 'items' | 'hideDone'>): CheckItem[] {
  return n.hideDone ? n.items.filter(i => !i.done) : n.items;
}

// ----------------------------------------------------------------- conversion

export function noteLines(n: Note): string[] {
  const raw = n.kind === 'list' ? n.items.map(i => i.text) : n.body.split(/\r?\n/);
  return raw.map(l => l.trim()).filter(Boolean);
}

export function noteToList(n: Note): Note {
  if (n.kind === 'list') return n;
  const items = n.body
    .split(/\r?\n/)
    .map(l => l.replace(/^\s*(?:[-*•]|\[ \]|\[x\])\s+/i, '').trim())
    .filter(Boolean)
    .map(text => ({ id: uid('ci'), text, done: false }));
  return { ...n, kind: 'list', items: items.length ? items : addItem([]), body: '' };
}

export function noteToText(n: Note): Note {
  if (n.kind === 'text') return n;
  return { ...n, kind: 'text', body: n.items.map(i => i.text).join('\n'), items: [] };
}

export interface NoteConversion {
  items: StudyItem[];
  skipped: number;
  format: string;
}

/**
 * Notes -> flashcards. Lines with `term :: definition` always win (so a normal
 * note can mix prose and cards); otherwise fall back to the shared importer, which
 * understands tabs, CSV, "term - definition", Q:/A: and so on.
 */
export function noteToStudyItems(n: Note): NoteConversion {
  const lines = noteLines(n);
  const items: StudyItem[] = [];
  let skipped = 0;
  for (const l of lines) {
    const at = l.indexOf(' :: ');
    if (at < 0) {
      skipped++;
      continue;
    }
    const [prompt, answer, example] = [l.slice(0, at), ...l.slice(at + 4).split(' :: ')];
    const p = prompt.trim();
    const a = (answer ?? '').trim();
    if (!p || !a) {
      skipped++;
      continue;
    }
    items.push(newItem({ prompt: p, answer: a, ...(example?.trim() ? { example: example.trim() } : {}) }));
  }
  if (items.length) return { items, skipped, format: '"term :: definition" lines' };
  const parsed = parseText(lines.join('\n'));
  return { items: parsed.items, skipped: parsed.skipped, format: parsed.format };
}

// ------------------------------------------------------------ trash/reminders

export function isTrashExpired(n: Note, now = Date.now(), days = TRASH_DAYS): boolean {
  return n.trashed && now - (n.trashedAt ?? n.updatedAt) > days * 86_400_000;
}

export function reminderTime(n: Note): number | null {
  if (!n.reminder) return null;
  const t = Date.parse(n.reminder.length === 10 ? `${n.reminder}T09:00` : n.reminder);
  return Number.isNaN(t) ? null : t;
}

export function reminderState(n: Note, now = Date.now()): 'none' | 'upcoming' | 'due' {
  const t = reminderTime(n);
  if (t === null) return 'none';
  return t <= now ? 'due' : 'upcoming';
}
