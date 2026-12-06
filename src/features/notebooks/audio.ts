/**
 * Audio overview: a short two-host spoken summary of a notebook.
 *
 * The script comes from the AI when it is available (grounded in the notebook's sources) and
 * otherwise from the sources' own opening sentences, so the feature works offline. Speech uses
 * the browser's Web Speech API by default — voices are whatever the device ships with, and nothing
 * leaves the device. If the server has /api/tts configured the user can opt in to consistent
 * "studio" voices instead; that sends each line of the script to the speech service, so it is never
 * used unless asked for, and any failure drops back to the device voices.
 */
import { AIUnavailableError, ai } from '../../core/ai.js';
import { overviewSample } from './engine.js';
import { activeChunks } from './store.js';
import { gatherContext } from './studyOutput.js';

export type Speaker = 'A' | 'B';
export interface ScriptLine {
  speaker: Speaker;
  text: string;
}
export interface AudioScript {
  lines: ScriptLine[];
  mode: 'ai' | 'extractive';
  /** Shown to the user when the script is not AI-written. */
  notice?: string;
}

export const HOSTS: Record<Speaker, string> = { A: 'Alex', B: 'Sam' };
const MAX_LINES = 24;
const MAX_LINE_CHARS = 420;

export class NoAudioSourcesError extends Error {
  constructor() {
    super('Add at least one source (and keep it switched on) to make an audio overview.');
  }
}

// ------------------------------------------------------------------ script
/** Validate model output into alternating-host lines. Returns [] if it is unusable. */
export function parseScript(raw: unknown): ScriptLine[] {
  const rows = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? Object.values(raw).find(Array.isArray) : undefined;
  if (!Array.isArray(rows)) return [];
  const seen: string[] = [];
  const lines: ScriptLine[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const text = String(r.text ?? r.line ?? r.content ?? '')
      .replace(/[*_#`]+/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_LINE_CHARS);
    if (!text) continue;
    const who = String(r.speaker ?? r.host ?? r.name ?? '').trim().toLowerCase();
    let idx = seen.indexOf(who);
    if (idx < 0) {
      seen.push(who);
      idx = seen.length - 1;
    }
    lines.push({ speaker: idx % 2 === 0 ? 'A' : 'B', text });
    if (lines.length >= MAX_LINES) break;
  }
  return lines.length >= 2 ? lines : [];
}

function firstSentences(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  const sentences = clean.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) ?? [clean];
  let out = '';
  for (const s of sentences) {
    if (out && (out + s).length > maxChars) break;
    out += s;
    if (out.length >= maxChars * 0.6) break;
  }
  return out.trim().slice(0, MAX_LINE_CHARS);
}

/** No-AI fallback: walk evenly through the sources and read out their opening sentences. */
export function extractiveScript(pool: Array<{ chunk: { text: string }; sourceTitle: string }>, title: string, points = 6): ScriptLine[] {
  const picked = overviewSample(pool as Array<{ chunk: any; sourceTitle: string }>, points)
    .map(p => ({ title: p.sourceTitle as string, text: firstSentences(p.chunk.text, 260) }))
    .filter(p => p.text.length > 20);
  if (!picked.length) return [];
  const lines: ScriptLine[] = [
    { speaker: 'A', text: `Welcome. Today we're going through your notebook, ${title}.` },
    { speaker: 'B', text: `Let's walk through what your sources say, one passage at a time.` },
  ];
  picked.forEach((p, i) => {
    lines.push({ speaker: i % 2 === 0 ? 'A' : 'B', text: i === 0 ? p.text : `From ${p.title}: ${p.text}` });
  });
  lines.push({ speaker: picked.length % 2 === 0 ? 'A' : 'B', text: 'That is the overview. Ask the notebook a question to dig into any of it.' });
  return lines;
}

export async function buildAudioScript(notebookId: string, title: string, opts: { signal?: AbortSignal } = {}): Promise<AudioScript> {
  const pool = await activeChunks(notebookId);
  if (!pool.length) throw new NoAudioSourcesError();

  const material = await gatherContext(notebookId);
  const prompt = `Write a lively two-person podcast script (hosts "${HOSTS.A}" and "${HOSTS.B}") that gives a spoken overview of the material below.

Rules:
- Use ONLY facts from the material. If something isn't in it, don't say it.
- 10 to 14 turns, alternating hosts, starting with ${HOSTS.A}. Each turn is 1-3 short sentences.
- Plain spoken English: no markdown, no lists, no stage directions, no citations, no URLs.
- Cover the main ideas, explain key terms simply, end with a one-sentence recap.

Return a JSON array of {"speaker": "${HOSTS.A}" | "${HOSTS.B}", "text": string}.

Material "${title}":
${material}`;

  try {
    const raw = await ai.json<unknown>(prompt, { maxTokens: 2048, signal: opts.signal });
    const lines = parseScript(raw);
    if (lines.length) return { lines, mode: 'ai' };
  } catch (e) {
    if (!(e instanceof AIUnavailableError)) throw e;
  }
  const lines = extractiveScript(pool, title);
  if (!lines.length) throw new NoAudioSourcesError();
  return {
    lines,
    mode: 'extractive',
    notice: 'The AI assistant is not available, so this reads the opening of each part of your sources instead of a written discussion.',
  };
}

// ------------------------------------------------------------------ voices
export interface VoiceLike {
  name: string;
  lang: string;
  localService?: boolean;
  default?: boolean;
}
export interface VoicePlan<V extends VoiceLike> {
  A: { voice?: V; pitch: number };
  B: { voice?: V; pitch: number };
  /** True when both hosts had to share one voice (pitch differs so they remain distinguishable). */
  shared: boolean;
}

/** Pick two different voices in the user's language; fall back to one voice at two pitches. */
export function pickVoices<V extends VoiceLike>(voices: V[], lang = 'en-US'): VoicePlan<V> {
  const base = lang.split('-')[0].toLowerCase();
  const inLang = voices.filter(v => v.lang.toLowerCase().startsWith(base));
  const pool = inLang.length ? inLang : voices;
  // Prefer on-device voices (work offline), then the system default.
  const ranked = [...pool].sort((a, b) => Number(!!b.localService) - Number(!!a.localService) || Number(!!b.default) - Number(!!a.default));
  const a = ranked[0];
  const b = ranked.find(v => v.name !== a?.name);
  if (a && b) return { A: { voice: a, pitch: 1 }, B: { voice: b, pitch: 1 }, shared: false };
  return { A: { voice: a, pitch: 1.05 }, B: { voice: a, pitch: 0.8 }, shared: true };
}

export function canSpeakAudio(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

// ------------------------------------------------------------------ player
export interface PlayerOptions {
  rate?: number;
  lang?: string;
  onLine?: (index: number) => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
}

export interface Player {
  play(from?: number): void;
  pause(): void;
  stop(): void;
  setRate(rate: number): void;
  readonly index: number;
  readonly playing: boolean;
}

/** Speaks a script line by line. Pause stops mid-line and resumes from that line's start (pause() is unreliable across browsers). */
export function createPlayer(lines: ScriptLine[], opts: PlayerOptions = {}): Player {
  let idx = 0;
  let playing = false;
  let rate = opts.rate ?? 1;
  let gen = 0; // bumps on every cancel so stale utterance callbacks are ignored

  const synth = () => window.speechSynthesis;

  function speakCurrent(): void {
    if (!playing) return;
    if (idx >= lines.length) {
      playing = false;
      idx = 0;
      opts.onEnd?.();
      return;
    }
    const mine = ++gen;
    const plan = pickVoices(synth().getVoices(), opts.lang ?? (navigator.language || 'en-US'));
    const line = lines[idx];
    const u = new SpeechSynthesisUtterance(line.text);
    const host = plan[line.speaker];
    if (host.voice) {
      u.voice = host.voice as SpeechSynthesisVoice;
      u.lang = host.voice.lang;
    }
    u.pitch = host.pitch;
    u.rate = rate;
    u.onend = () => {
      if (mine !== gen) return;
      idx++;
      speakCurrent();
    };
    u.onerror = ev => {
      if (mine !== gen) return;
      const err = (ev as SpeechSynthesisErrorEvent).error;
      if (err === 'interrupted' || err === 'canceled') return;
      playing = false;
      opts.onError?.(`Speech failed (${err ?? 'unknown error'}).`);
    };
    opts.onLine?.(idx);
    synth().speak(u);
  }

  return {
    play(from) {
      if (typeof from === 'number') idx = Math.max(0, Math.min(from, lines.length - 1));
      gen++;
      synth().cancel();
      playing = true;
      speakCurrent();
    },
    pause() {
      playing = false;
      gen++;
      synth().cancel();
    },
    stop() {
      playing = false;
      gen++;
      idx = 0;
      synth().cancel();
    },
    setRate(r) {
      rate = r;
    },
    get index() {
      return idx;
    },
    get playing() {
      return playing;
    },
  };
}

// ------------------------------------------------------------------ server voices (opt-in)
/** True when this deployment has a speech service configured at /api/tts. Never throws. */
export async function serverTtsAvailable(fetchFn: typeof fetch = fetch): Promise<boolean> {
  try {
    const res = await fetchFn('/api/tts', { method: 'GET', signal: AbortSignal.timeout(4000) });
    if (!res.ok) return false;
    return (await res.json())?.configured === true;
  } catch {
    return false;
  }
}

/** Synthesize one line on the server. The text is sent to the configured speech service. */
export async function fetchLineAudio(line: ScriptLine, fetchFn: typeof fetch = fetch): Promise<Blob> {
  const res = await fetchFn('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: line.text, voice: line.speaker }),
  });
  if (!res.ok) {
    let detail = '';
    try {
      detail = String((await res.json())?.error ?? '');
    } catch {
      /* not JSON */
    }
    throw new Error(detail || `Speech service error ${res.status}`);
  }
  const blob = await res.blob();
  if (!blob.size) throw new Error('The speech service returned no audio.');
  return blob;
}

export interface ServerPlayerDeps {
  synth?: (line: ScriptLine) => Promise<Blob>;
  newAudio?: () => HTMLAudioElement;
}

/**
 * Same controls as createPlayer, backed by /api/tts audio. Lines are fetched one ahead so playback
 * doesn't stall between turns. A failed fetch stops playback and reports through `onError`, which is
 * where the caller falls back to device voices.
 */
export function createServerPlayer(lines: ScriptLine[], opts: PlayerOptions = {}, deps: ServerPlayerDeps = {}): Player {
  const synth = deps.synth ?? ((l: ScriptLine) => fetchLineAudio(l));
  const newAudio = deps.newAudio ?? (() => new Audio());
  let idx = 0;
  let playing = false;
  let rate = opts.rate ?? 1;
  let gen = 0;
  let current: HTMLAudioElement | null = null;
  const cache = new Map<number, Promise<Blob>>();

  function load(i: number): Promise<Blob> {
    let p = cache.get(i);
    if (!p) {
      p = synth(lines[i]);
      cache.set(i, p);
      p.catch(() => cache.delete(i)); // a failed line is retried on the next play
    }
    return p;
  }

  function halt(): void {
    gen++;
    if (current) {
      current.onended = null;
      current.onerror = null;
      current.pause();
      current = null;
    }
  }

  function fail(message: string): void {
    playing = false;
    opts.onError?.(message);
  }

  function speakCurrent(): void {
    if (!playing) return;
    if (idx >= lines.length) {
      playing = false;
      idx = 0;
      opts.onEnd?.();
      return;
    }
    const mine = ++gen;
    const i = idx;
    opts.onLine?.(i);
    load(i).then(
      blob => {
        if (mine !== gen) return;
        const url = URL.createObjectURL(blob);
        const audio = newAudio();
        current = audio;
        audio.src = url;
        audio.playbackRate = rate;
        audio.onended = () => {
          URL.revokeObjectURL(url);
          if (mine !== gen) return;
          idx++;
          speakCurrent();
        };
        audio.onerror = () => {
          URL.revokeObjectURL(url);
          if (mine === gen) fail('The audio could not be played.');
        };
        Promise.resolve(audio.play()).catch(e => {
          if (mine === gen) fail(e instanceof Error ? e.message : 'The audio could not be played.');
        });
        if (i + 1 < lines.length) void load(i + 1).catch(() => undefined);
      },
      e => {
        if (mine === gen) fail(e instanceof Error ? e.message : 'The speech service failed.');
      },
    );
  }

  return {
    play(from) {
      if (typeof from === 'number') idx = Math.max(0, Math.min(from, lines.length - 1));
      halt();
      playing = true;
      speakCurrent();
    },
    pause() {
      playing = false;
      halt();
    },
    stop() {
      playing = false;
      halt();
      idx = 0;
    },
    setRate(r) {
      rate = r;
      if (current) current.playbackRate = r;
    },
    get index() {
      return idx;
    },
    get playing() {
      return playing;
    },
  };
}
