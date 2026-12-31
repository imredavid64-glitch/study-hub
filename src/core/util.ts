/** Small, dependency-free helpers shared by every feature module. */

let uidCounter = 0;

/** Unique id: random part + monotonic counter, so ids stay unique even if the RNG is stubbed. */
export function uid(prefix = ''): string {
  const rnd = Math.random().toString(36).slice(2, 8);
  const id = `${Date.now().toString(36)}${(uidCounter++).toString(36)}${rnd}`;
  return prefix ? `${prefix}_${id}` : id;
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escape text for safe interpolation into innerHTML templates. ALWAYS use this on user content. */
export function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, c => ESC[c]);
}

export function shuffle<T>(arr: readonly T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function sample<T>(arr: readonly T[], n: number): T[] {
  return shuffle(arr).slice(0, n);
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

export function normalizeAnswer(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export type AnswerGrade = 'correct' | 'close' | 'wrong';

/**
 * Typo-tolerant answer check. "a / b" or "a; b" in the expected answer means
 * any alternative is accepted. 'close' = right but for a small typo (callers
 * usually treat it as correct but show the exact spelling).
 */
export function gradeTyped(expected: string, given: string): AnswerGrade {
  const g = normalizeAnswer(given);
  if (!g) return 'wrong';
  const options = expected.split(/\s*(?:\/|;|\|)\s*/).map(normalizeAnswer).filter(Boolean);
  if (!options.length) options.push(normalizeAnswer(expected));
  let best: AnswerGrade = 'wrong';
  for (const o of options) {
    if (g === o) return 'correct';
    const tolerance = o.length <= 3 ? 0 : o.length <= 7 ? 1 : 2;
    if (tolerance && levenshtein(g, o) <= tolerance) best = 'close';
  }
  return best;
}

export function debounce<A extends unknown[]>(fn: (...a: A) => void, ms: number): (...a: A) => void {
  let t: number | undefined;
  return (...a: A) => {
    window.clearTimeout(t);
    t = window.setTimeout(() => fn(...a), ms);
  };
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  return m ? `${m}m ${s % 60}s` : `${s}s`;
}

export function todayKey(d = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export const DAY_MS = 86_400_000;

/** JSON in localStorage with try/catch — storage can be full, blocked, or corrupt. */
export function lsGet<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed: unknown = JSON.parse(raw);
    // Valid JSON of the wrong shape (e.g. "null" or "[]" where an object is expected) would crash callers.
    if (parsed === null || parsed === undefined) return fallback;
    // A null/undefined fallback means "anything goes" (e.g. an optional string).
    if (fallback !== null && fallback !== undefined) {
      if (typeof parsed !== typeof fallback) return fallback;
      if (typeof fallback === 'object' && Array.isArray(parsed) !== Array.isArray(fallback)) return fallback;
    }
    return parsed as T;
  } catch {
    return fallback;
  }
}

export function lsSet(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
