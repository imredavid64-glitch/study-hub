/**
 * Pure sticky-note model for the Study Room whiteboard. Every helper returns a
 * new array so callers can persist and re-render without aliasing surprises.
 */
import { clamp, uid } from '../../core/util.js';

export const STICKY_W = 160;
export const STICKY_H = 140;
export const STICKY_MAX_TEXT = 500;
export const STICKY_MAX_NOTES = 60;
export const STICKIES_DOC_ID = 'stickies-v1';
export const STICKIES_MIGRATED_DOC_ID = 'stickies-v1-legacy-import';

/** Paper colours are fixed (not theme tokens) so the dark ink always has contrast. */
export const STICKY_COLORS = {
  yellow: '#fde68a',
  pink: '#fbcfe8',
  green: '#bbf7d0',
  blue: '#bfdbfe',
  purple: '#e9d5ff',
} as const;

export type StickyColor = keyof typeof STICKY_COLORS;
export const STICKY_COLOR_NAMES = Object.keys(STICKY_COLORS) as StickyColor[];

export interface Sticky {
  id: string;
  text: string;
  color: StickyColor;
  x: number;
  y: number;
  /** Stacking order; the most recently touched note has the highest value. */
  z: number;
  createdAt: number;
}

export interface Bounds {
  width: number;
  height: number;
}

function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

export function isStickyColor(v: unknown): v is StickyColor {
  return typeof v === 'string' && v in STICKY_COLORS;
}

/** Keep a note fully inside the board. A board narrower than a note pins it to 0. */
export function clampPosition(x: number, y: number, bounds: Bounds): { x: number; y: number } {
  return {
    x: Math.round(clamp(x, 0, Math.max(0, bounds.width - STICKY_W))),
    y: Math.round(clamp(y, 0, Math.max(0, bounds.height - STICKY_H))),
  };
}

/** Coerce stored data into valid notes: drops junk, fixes colours/numbers, de-duplicates ids. */
export function normalizeStickies(raw: unknown): Sticky[] {
  const list = raw && typeof raw === 'object' && Array.isArray((raw as { notes?: unknown }).notes) ? (raw as { notes: unknown[] }).notes : Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  const out: Sticky[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const id = typeof o.id === 'string' && o.id && !seen.has(o.id) ? o.id : uid('st');
    seen.add(id);
    out.push({
      id,
      text: typeof o.text === 'string' ? o.text.slice(0, STICKY_MAX_TEXT) : '',
      color: isStickyColor(o.color) ? o.color : 'yellow',
      x: Math.max(0, num(o.x)),
      y: Math.max(0, num(o.y)),
      z: num(o.z),
      createdAt: num(o.createdAt),
    });
    if (out.length >= STICKY_MAX_NOTES) break;
  }
  return out;
}

export function topZ(notes: readonly Sticky[]): number {
  return notes.reduce((m, n) => Math.max(m, n.z), 0);
}

/**
 * Add a note. Each new note is offset from the previous one so they do not
 * stack exactly, cycling back to the top-left after eight.
 * Returns the list unchanged once the note cap is reached.
 */
export function addSticky(
  notes: readonly Sticky[],
  opts: { text?: string; color?: StickyColor; bounds: Bounds; id?: string; now?: number },
): Sticky[] {
  if (notes.length >= STICKY_MAX_NOTES) return notes.slice();
  const offset = (notes.length % 8) * 28;
  const pos = clampPosition(8 + offset, 8 + offset, opts.bounds);
  const note: Sticky = {
    id: opts.id ?? uid('st'),
    text: (opts.text ?? '').slice(0, STICKY_MAX_TEXT),
    color: opts.color ?? 'yellow',
    x: pos.x,
    y: pos.y,
    z: topZ(notes) + 1,
    createdAt: opts.now ?? Date.now(),
  };
  return [...notes, note];
}

function patch(notes: readonly Sticky[], id: string, fn: (n: Sticky) => Sticky): Sticky[] {
  return notes.map(n => (n.id === id ? fn(n) : n));
}

export function moveSticky(notes: readonly Sticky[], id: string, x: number, y: number, bounds: Bounds): Sticky[] {
  const pos = clampPosition(x, y, bounds);
  return patch(notes, id, n => ({ ...n, ...pos }));
}

export function setStickyText(notes: readonly Sticky[], id: string, text: string): Sticky[] {
  return patch(notes, id, n => ({ ...n, text: text.slice(0, STICKY_MAX_TEXT) }));
}

export function setStickyColor(notes: readonly Sticky[], id: string, color: StickyColor): Sticky[] {
  return patch(notes, id, n => ({ ...n, color }));
}

/** Next colour in the palette, used by the per-note colour button. */
export function nextColor(color: StickyColor): StickyColor {
  return STICKY_COLOR_NAMES[(STICKY_COLOR_NAMES.indexOf(color) + 1) % STICKY_COLOR_NAMES.length];
}

export function bringToFront(notes: readonly Sticky[], id: string): Sticky[] {
  const target = notes.find(n => n.id === id);
  if (!target) return notes.slice();
  const z = topZ(notes) + 1;
  return patch(notes, id, n => ({ ...n, z }));
}

export function removeSticky(notes: readonly Sticky[], id: string): Sticky[] {
  return notes.filter(n => n.id !== id);
}

/**
 * Convert v1 sticky notes (`settings.stickyNotes`: `{id, text, createdAt: ISO string}`) into
 * board notes, appended after `existing` without touching it. Notes whose id is already on the
 * board are skipped, so running this twice is harmless. Positions form a staggered grid, colours
 * cycle, and the total is capped at STICKY_MAX_NOTES.
 */
export function migrateLegacyStickies(legacy: unknown, existing: readonly Sticky[], bounds: Bounds = { width: 640, height: 420 }): Sticky[] {
  if (!Array.isArray(legacy)) return existing.slice();
  const out = existing.slice();
  const seen = new Set(out.map(n => n.id));
  let z = topZ(out);
  const cols = Math.max(1, Math.floor((bounds.width - 16) / (STICKY_W + 12)));
  let slot = 0;
  for (const item of legacy) {
    if (out.length >= STICKY_MAX_NOTES) break;
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const text = typeof o.text === 'string' ? o.text.trim().slice(0, STICKY_MAX_TEXT) : '';
    if (!text) continue;
    const id = typeof o.id === 'string' && o.id ? o.id : '';
    if (id && seen.has(id)) continue;
    const noteId = id || uid('st');
    seen.add(noteId);
    const parsed = typeof o.createdAt === 'string' || typeof o.createdAt === 'number' ? new Date(o.createdAt).getTime() : NaN;
    const pos = clampPosition(8 + (slot % cols) * (STICKY_W + 12), 8 + Math.floor(slot / cols) * (STICKY_H + 12), bounds);
    out.push({
      id: noteId,
      text,
      color: STICKY_COLOR_NAMES[slot % STICKY_COLOR_NAMES.length]!,
      x: pos.x,
      y: pos.y,
      z: ++z,
      createdAt: Number.isFinite(parsed) ? parsed : 0,
    });
    slot++;
  }
  return out;
}
