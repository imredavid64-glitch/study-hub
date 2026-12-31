/**
 * Small DOM helpers shared by the coach views: form-field styles, the
 * "AI vs on-device" badge, busy buttons and the Markdown download.
 */
import { state } from '../../core/state.js';
import { esc } from '../../core/util.js';
import { aiLikelyAvailable, type GenMode } from './generate.js';
import type { Reflection } from './reflection.js';

export const FIELD =
  'mt-1 w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]';
export const LABEL = 'block text-sm text-[var(--color-text)]';
export const HINT = 'text-xs text-[var(--color-muted)]';

/** Shared between the tabs: the AI preference and the reflections other tabs read. */
export interface CoachCtx {
  /** True when AI should be tried: the user allows it and the provider is plausibly reachable. */
  useAI(): boolean;
  getReflections(): Reflection[];
  setReflections(list: Reflection[]): void;
  /** Listen for reflection changes; returns an unsubscribe. */
  onReflections(cb: (list: Reflection[]) => void): () => void;
}

export function aiAllowed(pref: boolean): boolean {
  const provider = state.getState().settings.aiProvider;
  return pref && aiLikelyAvailable(provider, typeof navigator === 'undefined' ? true : navigator.onLine);
}

/** Honest provenance label next to every generated result. */
export function modeBadge(mode: GenMode, note?: string): string {
  const ai = mode === 'ai';
  const cls = ai ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]' : 'bg-[var(--color-border)] text-[var(--color-muted)]';
  const label = ai ? 'AI generated' : 'On-device (no AI)';
  return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${cls}" data-mode="${mode}">${label}</span>${
    note ? `<span class="${HINT} ml-2">${esc(note)}</span>` : ''
  }`;
}

/** Disable a button and swap its label while an async job runs; returns the restore function. */
export function busy(btn: HTMLButtonElement, label: string): () => void {
  const prev = btn.innerHTML;
  btn.disabled = true;
  btn.textContent = label;
  return () => {
    btn.disabled = false;
    btn.innerHTML = prev;
  };
}

/** Save text as a file via a temporary Blob link. */
export function downloadText(filename: string, text: string, type = 'text/markdown'): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function bulletList(items: readonly string[], cls = 'list-disc pl-5 space-y-1 text-sm text-[var(--color-text)]'): string {
  return items.length ? `<ul class="${cls}">${items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : '';
}

/** Range input with a live value readout, wired by `wireRanges`. */
export function rangeField(name: string, label: string, value: number, min = 1, max = 10): string {
  return `<label class="${LABEL}">${esc(label)}: <span class="font-semibold" data-out="${esc(name)}">${value}</span>
    <input type="range" name="${esc(name)}" min="${min}" max="${max}" value="${value}" class="mt-2 w-full accent-[var(--color-accent)]" />
  </label>`;
}

export function wireRanges(root: HTMLElement): void {
  root.addEventListener('input', e => {
    const el = e.target as HTMLInputElement;
    if (el.type !== 'range') return;
    const out = root.querySelector<HTMLElement>(`[data-out="${el.name}"]`);
    if (out) out.textContent = el.value;
  });
}

export function formatMinutes(m: number): string {
  const h = Math.floor(m / 60);
  return h ? `${h}h ${m % 60}m` : `${m}m`;
}

export function shortDate(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
