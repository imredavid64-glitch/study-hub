/**
 * Shared UI kit for feature modules: sound, confetti, speech, dialogs, the
 * set picker and a few layout snippets. Everything respects the user's
 * sound / reduced-motion settings.
 */
import { state } from '../core/state.js';
import { library, contentInfo, type StudySet } from '../core/library.js';
import { router } from '../core/router.js';
import { esc } from '../core/util.js';
import { createIcons } from './icons.js';
import { activateLayer } from './a11y.js';

export { toast, toastSuccess, toastError, toastInfo, toastWarning } from './components/Toast.js';

// ---------------------------------------------------------------- DOM helpers

/** Parse an HTML string into a single element. Escape user content with esc() first. */
export function html(markup: string): HTMLElement {
  const t = document.createElement('template');
  t.innerHTML = markup.trim();
  return t.content.firstElementChild as HTMLElement;
}

/** Re-scan for <i data-lucide> placeholders after injecting markup. */
export function icons(): void {
  createIcons();
}

export function pageHeader(title: string, subtitle: string, right = ''): string {
  return `
    <div class="flex flex-wrap items-end justify-between gap-3 mb-5">
      <div>
        <h1 class="text-2xl font-semibold text-[var(--color-text)]">${esc(title)}</h1>
        <p class="text-sm text-[var(--color-muted)] mt-1">${esc(subtitle)}</p>
      </div>
      <div class="flex flex-wrap items-center gap-2">${right}</div>
    </div>`;
}

export function emptyState(icon: string, title: string, body: string, actionHtml = ''): string {
  return `
    <div class="card text-center py-10 px-6">
      <div class="mx-auto w-12 h-12 rounded-2xl bg-[var(--color-accent-soft)] flex items-center justify-center mb-3">
        <i data-lucide="${icon}" class="w-6 h-6 text-[var(--color-accent)]"></i>
      </div>
      <h3 class="font-semibold text-[var(--color-text)]">${esc(title)}</h3>
      <p class="text-sm text-[var(--color-muted)] mt-1 max-w-md mx-auto">${esc(body)}</p>
      ${actionHtml ? `<div class="mt-4 flex justify-center gap-2">${actionHtml}</div>` : ''}
    </div>`;
}

export function progressBar(percent: number, label = ''): string {
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  return `<div class="w-full" role="progressbar" aria-valuenow="${p}" aria-valuemin="0" aria-valuemax="100" ${label ? `aria-label="${esc(label)}"` : ''}>
    <div class="h-2 rounded-full bg-[var(--color-border)] overflow-hidden"><div class="h-full rounded-full bg-[var(--color-accent)] transition-all duration-300" style="width:${p}%"></div></div></div>`;
}

// ---------------------------------------------------------------------- dialog

export interface DialogHandle {
  el: HTMLElement;
  body: HTMLElement;
  close: () => void;
}

/**
 * Simple accessible modal dialog. Body is an element you populate. Esc / backdrop closes. Tab is
 * trapped inside, only the topmost dialog reacts to Esc, and focus returns to the opener on close.
 * Initial focus goes to `[data-autofocus]`, else the first field, else the first non-close control.
 */
export function openDialog(title: string, opts: { wide?: boolean; onClose?: () => void } = {}): DialogHandle {
  const el = html(`
    <div class="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" data-dialog>
      <div role="dialog" aria-modal="true" aria-label="${esc(title)}" tabindex="-1" class="card w-full ${opts.wide ? 'max-w-3xl' : 'max-w-lg'} max-h-[90vh] overflow-y-auto outline-none">
        <div class="flex items-center justify-between px-5 pt-4">
          <h2 class="font-semibold text-lg text-[var(--color-text)]">${esc(title)}</h2>
          <button type="button" data-close class="p-2 rounded-lg text-[var(--color-muted)] hover:bg-[var(--color-border)]" aria-label="Close"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <div data-body class="p-5"></div>
      </div>
    </div>`);
  const body = el.querySelector<HTMLElement>('[data-body]')!;
  let closed = false;
  let release: () => void = () => {};
  function close(): void {
    if (closed) return;
    closed = true;
    el.remove();
    release();
    opts.onClose?.();
  }
  el.addEventListener('click', e => {
    if (e.target === el) close();
  });
  el.querySelector('[data-close]')!.addEventListener('click', close);
  document.body.appendChild(el);
  createIcons();
  release = activateLayer(el.querySelector<HTMLElement>('[role="dialog"]')!, { onEscape: close, lockScroll: false });
  return { el, body, close };
}

export function confirmDialog(message: string, confirmLabel = 'Confirm'): Promise<boolean> {
  return new Promise(resolve => {
    let settled = false;
    const done = (v: boolean) => {
      if (!settled) {
        settled = true;
        resolve(v);
      }
    };
    const d = openDialog('Are you sure?', { onClose: () => done(false) });
    d.body.innerHTML = `<p class="text-sm text-[var(--color-text)] mb-4">${esc(message)}</p>
      <div class="flex justify-end gap-2"><button type="button" class="btn-secondary" data-no data-autofocus>Cancel</button><button type="button" class="btn-danger" data-yes>${esc(confirmLabel)}</button></div>`;
    d.body.querySelector('[data-no]')!.addEventListener('click', () => d.close());
    d.body.querySelector('[data-yes]')!.addEventListener('click', () => {
      done(true);
      d.close();
    });
  });
}

// ----------------------------------------------------------------------- sound

type SfxName = 'correct' | 'wrong' | 'tick' | 'win' | 'pop' | 'levelup';
let audioCtx: AudioContext | null = null;

function ctx(): AudioContext | null {
  if (audioCtx) return audioCtx;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    audioCtx = new Ctor();
  } catch {
    audioCtx = null;
  }
  return audioCtx;
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', gain = 0.12): void {
  const c = ctx();
  if (!c) return;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, c.currentTime + start);
  g.gain.exponentialRampToValueAtTime(gain, c.currentTime + start + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + start + dur);
  osc.connect(g).connect(c.destination);
  osc.start(c.currentTime + start);
  osc.stop(c.currentTime + start + dur + 0.05);
}

export const sfx = {
  play(name: SfxName): void {
    if (!state.getState().settings.soundEnabled) return;
    const c = ctx();
    if (!c) return;
    if (c.state === 'suspended') void c.resume();
    switch (name) {
      case 'correct':
        tone(660, 0, 0.12);
        tone(880, 0.1, 0.18);
        break;
      case 'wrong':
        tone(200, 0, 0.2, 'sawtooth', 0.08);
        tone(150, 0.12, 0.25, 'sawtooth', 0.08);
        break;
      case 'tick':
        tone(1000, 0, 0.04, 'square', 0.04);
        break;
      case 'pop':
        tone(520, 0, 0.07, 'triangle');
        break;
      case 'win':
        [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.25, 'triangle'));
        break;
      case 'levelup':
        [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.2, 'square', 0.07));
        break;
    }
  },
};

// -------------------------------------------------------------------- confetti

export function confetti(count = 70): void {
  const s = state.getState().settings;
  if (s.reducedMotion || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:120';
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  document.body.appendChild(canvas);
  const g = canvas.getContext('2d');
  if (!g) return canvas.remove();
  const colors = ['#0f766e', '#f59e0b', '#ef4444', '#3b82f6', '#a855f7', '#22c55e'];
  const parts = Array.from({ length: count }, () => ({
    x: canvas.width / 2 + (Math.random() - 0.5) * 200,
    y: canvas.height * 0.4,
    vx: (Math.random() - 0.5) * 12,
    vy: -Math.random() * 12 - 4,
    r: Math.random() * 6 + 3,
    c: colors[Math.floor(Math.random() * colors.length)],
    rot: Math.random() * 6,
  }));
  let frames = 0;
  (function frame() {
    g.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of parts) {
      p.vy += 0.35;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += 0.1;
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.rot);
      g.fillStyle = p.c;
      g.fillRect(-p.r / 2, -p.r / 2, p.r, p.r * 0.6);
      g.restore();
    }
    if (++frames < 110) requestAnimationFrame(frame);
    else canvas.remove();
  })();
}

// ---------------------------------------------------------------------- speech

export function canSpeak(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

/** Text-to-speech. Resolves when finished (or immediately if unsupported). */
export function speak(text: string, lang = 'en-US', rate = 1): Promise<void> {
  return new Promise(resolve => {
    if (!canSpeak() || !text.trim()) return resolve();
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.rate = rate;
    const voices = window.speechSynthesis.getVoices();
    const v = voices.find(x => x.lang === lang) ?? voices.find(x => x.lang.startsWith(lang.split('-')[0]));
    if (v) u.voice = v;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    window.speechSynthesis.speak(u);
  });
}

interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string; confidence: number }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

function recognitionCtor(): (new () => RecognitionLike) | null {
  const w = window as unknown as { SpeechRecognition?: new () => RecognitionLike; webkitSpeechRecognition?: new () => RecognitionLike };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function canListen(): boolean {
  return recognitionCtor() !== null;
}

export interface ListenResult {
  transcript: string;
  confidence: number;
  alternatives: string[];
}

/**
 * Speech-to-text (Web Speech API; Chrome/Edge/Safari). Rejects with an Error
 * whose message is the failure reason ('unsupported', 'not-allowed', 'no-speech'…).
 */
export function listen(lang = 'en-US'): { promise: Promise<ListenResult>; stop: () => void } {
  const Ctor = recognitionCtor();
  if (!Ctor) return { promise: Promise.reject(new Error('unsupported')), stop: () => {} };
  const rec = new Ctor();
  rec.lang = lang;
  rec.interimResults = false;
  rec.maxAlternatives = 3;
  const promise = new Promise<ListenResult>((resolve, reject) => {
    let got = false;
    rec.onresult = e => {
      got = true;
      const first = e.results[0];
      resolve({
        transcript: first[0].transcript,
        confidence: first[0].confidence,
        alternatives: Array.from(first).map(a => a.transcript),
      });
    };
    rec.onerror = e => reject(new Error(e.error));
    rec.onend = () => {
      if (!got) reject(new Error('no-speech'));
    };
    try {
      rec.start();
    } catch (err) {
      reject(err instanceof Error ? err : new Error('unsupported'));
    }
  });
  return { promise, stop: () => rec.stop() };
}

// ----------------------------------------------------------------- set picking

/**
 * Card grid of the user's study sets. Used by every mode that studies a set.
 * `filter` can hide unsuitable sets (e.g. too few items for a game).
 */
export function SetPicker(opts: {
  title?: string;
  minItems?: number;
  onPick: (set: StudySet) => void;
}): HTMLElement {
  const root = html(`<section aria-label="Choose a set"><h2 class="font-semibold text-[var(--color-text)] mb-3">${esc(opts.title ?? 'Choose what to study')}</h2><div data-grid class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"></div></section>`);
  const grid = root.querySelector<HTMLElement>('[data-grid]')!;
  const min = opts.minItems ?? 1;

  void library.list().then(sets => {
    const usable = sets.filter(s => s.items.length >= min);
    const hidden = sets.length - usable.length;
    if (!usable.length) {
      grid.innerHTML = `<div class="sm:col-span-2 xl:col-span-3">${emptyState(
        'library',
        'No sets yet',
        min > 1 ? `You need a set with at least ${min} items.` : 'Create or import a set in the Library first.',
        '<a href="#/library" class="btn-primary">Open Library</a>',
      )}</div>`;
      createIcons();
      return;
    }
    grid.innerHTML = usable
      .map(s => {
        const info = contentInfo(s.type);
        return `<button type="button" data-set="${esc(s.id)}" class="card p-4 text-left hover:border-[var(--color-accent)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-xl bg-[var(--color-accent-soft)] flex items-center justify-center shrink-0"><i data-lucide="${info.icon}" class="w-5 h-5 text-[var(--color-accent)]"></i></div>
            <div class="min-w-0"><div class="font-medium text-[var(--color-text)] truncate">${esc(s.title)}</div>
            <div class="text-xs text-[var(--color-muted)]">${s.items.length} items · ${esc(info.label)}</div></div>
          </div></button>`;
      })
      .join('');
    if (hidden) grid.insertAdjacentHTML('beforeend', `<p class="text-xs text-[var(--color-muted)] sm:col-span-2 xl:col-span-3">${hidden} set(s) hidden — need at least ${min} items.</p>`);
    createIcons();
    grid.querySelectorAll<HTMLElement>('[data-set]').forEach(b =>
      b.addEventListener('click', () => {
        const set = usable.find(s => s.id === b.dataset.set);
        if (set) opts.onPick(set);
      }),
    );
  });
  return root;
}

/** Navigate helper so modules don't import the router directly just for links. */
export function go(tab: string, params: Record<string, string> = {}): void {
  router.navigate(tab, params);
}
