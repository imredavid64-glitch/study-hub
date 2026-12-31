/**
 * "AI if available, otherwise a deterministic heuristic" runner shared by every
 * coach generator. The result always says which mode produced it so the UI can
 * label it honestly. AI output is parsed defensively: anything that does not
 * validate falls back to the offline result instead of showing garbage.
 */
import { ai } from '../../core/ai.js';

export type GenMode = 'ai' | 'offline';

export interface Generated<T> {
  mode: GenMode;
  value: T;
  /** Why the offline path was used (shown as a hint), when it was. */
  note?: string;
}

export interface GenerateOptions<T> {
  /** User preference "offline only" or a known-dead network: skip the AI call entirely. */
  useAI: boolean;
  prompt: string;
  /** Validate/convert the parsed JSON. Return null if it is unusable. */
  parse: (raw: unknown) => T | null;
  fallback: () => T;
  maxTokens?: number;
  signal?: AbortSignal;
}

/** The proxy needs a network; a local Ollama server does not. Settings are read lazily by the caller. */
export function aiLikelyAvailable(provider: string | undefined, online: boolean | undefined): boolean {
  return provider === 'local' ? true : online !== false;
}

function reasonOf(e: unknown): string {
  if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
  return e instanceof Error && e.message ? e.message : 'AI unavailable';
}

export async function generateStructured<T>(opts: GenerateOptions<T>): Promise<Generated<T>> {
  if (!opts.useAI) return { mode: 'offline', value: opts.fallback(), note: 'AI is off or unreachable, so this was built on your device.' };
  try {
    const raw = await ai.json<unknown>(opts.prompt, { maxTokens: opts.maxTokens ?? 2048, signal: opts.signal });
    const parsed = opts.parse(raw);
    if (parsed !== null) return { mode: 'ai', value: parsed };
    return { mode: 'offline', value: opts.fallback(), note: 'The AI reply could not be understood, so this was built on your device.' };
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    return { mode: 'offline', value: opts.fallback(), note: `${reasonOf(e)}. Built on your device instead.` };
  }
}

export interface TextOptions {
  useAI: boolean;
  system: string;
  prompt: string;
  fallback: () => string;
  maxTokens?: number;
  signal?: AbortSignal;
}

/** Free-text variant (PDF questions, coach note). Empty / whitespace-only replies count as a failure. */
export async function generateText(opts: TextOptions): Promise<Generated<string>> {
  if (!opts.useAI) return { mode: 'offline', value: opts.fallback(), note: 'AI is off or unreachable, so this was built on your device.' };
  try {
    const text = (await ai.ask(opts.prompt, { system: opts.system, maxTokens: opts.maxTokens ?? 1024, signal: opts.signal })).trim();
    if (text.length < 2) return { mode: 'offline', value: opts.fallback(), note: 'The AI reply was empty, so this was built on your device.' };
    return { mode: 'ai', value: text };
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    return { mode: 'offline', value: opts.fallback(), note: `${reasonOf(e)}. Built on your device instead.` };
  }
}

// ---- small defensive-parsing helpers used by every parseXxxAI ----------------

export function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** Trimmed, length-capped string or ''. Numbers are accepted (models sometimes send them). */
export function str(v: unknown, max = 600): string {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

export function strList(v: unknown, maxItems = 12, maxLen = 400): string[] {
  const arr = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/\n+/) : [];
  return arr
    .map(x => str(typeof x === 'object' && x ? ((x as Record<string, unknown>).text ?? (x as Record<string, unknown>).point ?? '') : x, maxLen).replace(/^[-*•\d.)\s]+/, ''))
    .filter(Boolean)
    .slice(0, maxItems);
}

/** Number clamped into [min,max]; accepts numeric strings like "7/10" or "85%". */
export function num(v: unknown, min: number, max: number): number | null {
  let n: number;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string') n = parseFloat(v);
  else return null;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
}

/** Models sometimes wrap the payload: {"guide":{…}} or [{…}]. Unwrap one level. */
export function unwrap(raw: unknown, ...keys: string[]): Record<string, unknown> | null {
  const direct = asRecord(raw);
  if (direct) {
    for (const k of keys) {
      const inner = asRecord(direct[k]);
      if (inner) return inner;
    }
    return direct;
  }
  if (Array.isArray(raw) && raw.length === 1) return asRecord(raw[0]);
  return null;
}
