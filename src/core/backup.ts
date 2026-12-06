/**
 * Full backup / restore. `state.exportData()` only covers localStorage state; the
 * bigger parts of Study Hub (study sets, mastery, notebooks + sources + chats, images,
 * workspace, learning paths…) live in IndexedDB, so a backup bundles both.
 *
 * Binary values (Blob, ArrayBuffer, typed arrays) are base64-encoded so the file stays JSON.
 * Embeddings are excluded by default: they are large and rebuilt on demand from the chunks.
 */
import { COLLECTIONS, db, type Collection } from './db.js';
import { state } from './state.js';

export const BACKUP_FORMAT = 'studyhub-backup';
export const BACKUP_VERSION = 1;

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: number;
  /** Output of `state.exportData()`, already parsed. */
  state: Record<string, unknown>;
  collections: Partial<Record<Collection, Array<[string, unknown]>>>;
}

export interface BackupOptions {
  /** Include notebook chunk embeddings (default false — they are recomputable). */
  includeEmbeddings?: boolean;
  /** Include stored images/files (default true). */
  includeBlobs?: boolean;
}

export type RestoreMode = 'replace' | 'merge';

export interface BackupSummary {
  kind: 'full' | 'legacy' | 'invalid';
  error?: string;
  exportedAt?: number;
  counts: Record<string, number>;
}

export interface RestoreResult {
  ok: boolean;
  error?: string;
  /** True when the file was a state-only export from before full backups existed. */
  legacy?: boolean;
  restored: Record<string, number>;
}

// ------------------------------------------------------------------ encoding
type Tagged = { __t: 'blob' | 'ab' | 'ta' | 'date'; data?: string; type?: string; kind?: string; v?: number };

const TYPED: Record<string, new (b: ArrayBuffer) => ArrayBufferView> = {
  Float32Array, Float64Array, Int8Array, Int16Array, Int32Array, Uint8Array, Uint8ClampedArray, Uint16Array, Uint32Array,
};

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function fromBase64(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

function readBlob(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as ArrayBuffer);
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(blob);
  });
}

async function encode(value: unknown): Promise<unknown> {
  if (value === null || typeof value !== 'object') return value;
  if (typeof Blob !== 'undefined' && value instanceof Blob) {
    return { __t: 'blob', type: value.type, data: toBase64(await readBlob(value)) } satisfies Tagged;
  }
  if (value instanceof ArrayBuffer) return { __t: 'ab', data: toBase64(value) } satisfies Tagged;
  if (ArrayBuffer.isView(value)) {
    const v = value as ArrayBufferView;
    const copy = v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) as ArrayBuffer;
    return { __t: 'ta', kind: v.constructor.name, data: toBase64(copy) } satisfies Tagged;
  }
  if (value instanceof Date) return { __t: 'date', v: value.getTime() } satisfies Tagged;
  if (Array.isArray(value)) return Promise.all(value.map(encode));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === 'function' || v === undefined) continue;
    out[k] = await encode(v);
  }
  return out;
}

function decode(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(decode);
  const t = value as Tagged;
  if (typeof t.__t === 'string') {
    if (t.__t === 'blob' && typeof t.data === 'string') return new Blob([fromBase64(t.data)], { type: t.type ?? '' });
    if (t.__t === 'ab' && typeof t.data === 'string') return fromBase64(t.data);
    if (t.__t === 'ta' && typeof t.data === 'string') {
      const Ctor = TYPED[t.kind ?? ''];
      if (!Ctor) throw new Error(`Unknown typed array "${t.kind}"`);
      return new Ctor(fromBase64(t.data));
    }
    if (t.__t === 'date' && typeof t.v === 'number') return new Date(t.v);
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) out[k] = decode(v);
  return out;
}

// -------------------------------------------------------------------- create
export async function createBackup(opts: BackupOptions = {}): Promise<BackupFile> {
  const skip = new Set<Collection>();
  if (!opts.includeEmbeddings) skip.add('chunkEmbeddings');
  if (opts.includeBlobs === false) skip.add('blobs');

  const collections: BackupFile['collections'] = {};
  for (const c of COLLECTIONS) {
    if (skip.has(c)) continue;
    const rows = await db.entries<unknown>(c);
    if (!rows.length) continue;
    collections[c] = await Promise.all(rows.map(async ([k, v]) => [k, await encode(v)] as [string, unknown]));
  }
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: Date.now(),
    state: JSON.parse(state.exportData()),
    collections,
  };
}

export async function createBackupJson(opts?: BackupOptions): Promise<string> {
  return JSON.stringify(await createBackup(opts));
}

export function backupFilename(date = new Date()): string {
  return `studyhub-backup-${date.toISOString().slice(0, 10)}.json`;
}

/** Save text as a file download. */
export function downloadText(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ------------------------------------------------------------------- inspect
const STATE_COUNTED = ['goals', 'tasks', 'sessions', 'notes', 'decks', 'flashcards'] as const;

function parse(text: string): { data?: any; error?: string } {
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { error: 'Not a Study Hub backup file' };
    return { data };
  } catch {
    return { error: 'Not valid JSON' };
  }
}

function checkFull(data: any): string | undefined {
  if (typeof data.version !== 'number' || data.version > BACKUP_VERSION) return `Unsupported backup version ${data.version}`;
  if (!data.state || typeof data.state !== 'object') return 'Backup is missing its state section';
  if (!data.collections || typeof data.collections !== 'object' || Array.isArray(data.collections)) return 'Backup is missing its data section';
  for (const [name, rows] of Object.entries(data.collections)) {
    if (!(COLLECTIONS as string[]).includes(name)) return `Unknown collection "${name}"`;
    if (!Array.isArray(rows) || rows.some(r => !Array.isArray(r) || typeof r[0] !== 'string')) return `Collection "${name}" is malformed`;
  }
  return undefined;
}

/** Describe a backup file without changing anything — used for the confirmation preview. */
export function inspectBackup(text: string): BackupSummary {
  const { data, error } = parse(text);
  if (!data) return { kind: 'invalid', error, counts: {} };
  const counts: Record<string, number> = {};
  if (data.format === BACKUP_FORMAT) {
    const bad = checkFull(data);
    if (bad) return { kind: 'invalid', error: bad, counts };
    for (const k of STATE_COUNTED) if (Array.isArray(data.state[k])) counts[k] = data.state[k].length;
    for (const [name, rows] of Object.entries<any[]>(data.collections)) counts[name] = rows.length;
    return { kind: 'full', exportedAt: data.exportedAt, counts };
  }
  if (typeof data.version === 'number' && (data.settings || Array.isArray(data.goals) || Array.isArray(data.flashcards))) {
    for (const k of STATE_COUNTED) if (Array.isArray(data[k])) counts[k] = data[k].length;
    return { kind: 'legacy', exportedAt: data.exportedAt, counts };
  }
  return { kind: 'invalid', error: 'Not a Study Hub backup file', counts };
}

// ------------------------------------------------------------------- restore
/**
 * Restore a backup. Everything is validated and decoded before anything is written, so a bad
 * file leaves your data untouched. `replace` wipes each collection present in the file first;
 * `merge` only overwrites rows that share an id. Collections absent from the file are never touched.
 */
export async function restoreBackup(text: string, opts: { mode?: RestoreMode } = {}): Promise<RestoreResult> {
  const mode = opts.mode ?? 'replace';
  const summary = inspectBackup(text);
  if (summary.kind === 'invalid') return { ok: false, error: summary.error, restored: {} };

  const data = JSON.parse(text);

  if (summary.kind === 'legacy') {
    const res = state.importData(text);
    return res.success ? { ok: true, legacy: true, restored: summary.counts } : { ok: false, error: res.error, restored: {} };
  }

  let decoded: Array<[Collection, Array<[string, unknown]>]>;
  try {
    decoded = Object.entries<Array<[string, unknown]>>(data.collections).map(([name, rows]) => [
      name as Collection,
      rows.map(([k, v]) => [k, decode(v)] as [string, unknown]),
    ]);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Backup data is corrupt', restored: {} };
  }

  const st = state.importData(JSON.stringify(data.state));
  if (!st.success) return { ok: false, error: st.error ?? 'Backup state could not be restored', restored: {} };

  const restored: Record<string, number> = {};
  for (const [name, rows] of decoded) {
    if (mode === 'replace') await db.clear(name);
    for (const [k, v] of rows) await db.put(name, k, v);
    restored[name] = rows.length;
  }
  return { ok: true, restored };
}

/** Human-readable one-liner for a counts map, e.g. "3 notebooks · 12 notebook sources". */
export function describeCounts(counts: Record<string, number>): string {
  const label: Record<string, string> = {
    goals: 'goals', tasks: 'tasks', sessions: 'sessions', notes: 'notes', decks: 'decks', flashcards: 'flashcards',
    sets: 'study sets', mastery: 'mastery records', notebooks: 'notebooks', sources: 'notebook sources',
    chats: 'notebook chats', blobs: 'images/files', workspace: 'workspace items', paths: 'learning paths', code: 'code items',
  };
  return Object.entries(counts)
    .filter(([k, n]) => n > 0 && label[k])
    .map(([k, n]) => `${n} ${label[k]}`)
    .join(' · ');
}

/** Clear every IndexedDB collection (state is reset separately via `state.reset()`). */
export async function clearAllCollections(): Promise<void> {
  for (const c of COLLECTIONS) await db.clear(c);
}
