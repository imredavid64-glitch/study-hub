/**
 * Thin AI client used by every feature that wants generation. Always
 * optional: callers must catch AIUnavailableError and offer a manual path.
 * Uses the Vercel proxy (/api/gemini) or a local Ollama server, per settings.
 */
import { state } from './state.js';

export class AIUnavailableError extends Error {
  constructor(message = 'AI is not available right now') {
    super(message);
    this.name = 'AIUnavailableError';
  }
}

export interface AskOptions {
  system?: string;
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatOptions extends AskOptions {
  /** Called with each new piece of text. Providing it switches on streaming. */
  onToken?: (delta: string) => void;
}

/** Split a streamed response body into text lines (handles chunks that end mid-line). */
export async function* readLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        yield buffer.slice(0, idx).replace(/\r$/, '');
        buffer = buffer.slice(idx + 1);
      }
    }
    buffer += decoder.decode();
    if (buffer) yield buffer;
  } finally {
    reader.releaseLock();
  }
}

/** Parse one `data: {...}` line from the Study Hub proxy's SSE stream. Returns null for non-data lines. */
export function parseProxyLine(line: string): { t?: string; error?: string; done?: boolean } | null {
  if (!line.startsWith('data:')) return null;
  const payload = line.slice(5).trim();
  if (payload === '[DONE]') return { done: true };
  try {
    const data = JSON.parse(payload);
    return typeof data === 'object' && data ? data : null;
  } catch {
    return null;
  }
}

async function chatOllama(messages: ChatMessage[], opts: ChatOptions): Promise<string> {
  const s = state.getState().settings;
  const base = (s.ollamaUrl || 'http://localhost:11434').replace(/\/$/, '');
  const stream = !!opts.onToken;
  const res = await fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: opts.signal,
    body: JSON.stringify({
      model: s.ollamaModel || 'llama3.2',
      stream,
      options: { temperature: opts.temperature ?? 0.7, ...(opts.maxTokens ? { num_predict: opts.maxTokens } : {}) },
      messages: [...(opts.system ? [{ role: 'system', content: opts.system }] : []), ...messages],
    }),
  });
  if (!res.ok) throw new AIUnavailableError(`Ollama returned ${res.status}`);
  if (!stream || !res.body) {
    const data = await res.json();
    return String(data?.message?.content ?? '');
  }
  let text = '';
  for await (const line of readLines(res.body)) {
    if (!line.trim()) continue;
    try {
      const delta = String(JSON.parse(line)?.message?.content ?? '');
      if (delta) {
        text += delta;
        opts.onToken?.(delta);
      }
    } catch {
      /* ignore a partial/garbled line */
    }
  }
  return text;
}

async function chatGemini(messages: ChatMessage[], opts: ChatOptions): Promise<string> {
  const stream = !!opts.onToken;
  const res = await fetch('/api/gemini', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: opts.signal,
    body: JSON.stringify({
      messages: [...(opts.system ? [{ role: 'system', content: opts.system }] : []), ...messages],
      max_tokens: opts.maxTokens ?? 2048,
      temperature: opts.temperature ?? 0.7,
      ...(stream ? { stream: true } : {}),
    }),
  });
  if (!res.ok) {
    let detail = '';
    try {
      detail = String((await res.json())?.error ?? '');
    } catch {
      /* no JSON body */
    }
    throw new AIUnavailableError(detail || `AI service returned ${res.status}`);
  }
  // An older proxy (or a cached one) ignores `stream` and answers with plain JSON.
  const isStream = stream && res.body && /text\/event-stream/i.test(res.headers.get('content-type') ?? '');
  if (!isStream) {
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text) throw new AIUnavailableError('AI returned an empty response');
    if (stream) opts.onToken?.(text);
    return text;
  }
  let text = '';
  for await (const line of readLines(res.body!)) {
    const ev = parseProxyLine(line);
    if (!ev) continue;
    if (ev.error) throw new AIUnavailableError(ev.error);
    if (ev.t) {
      text += ev.t;
      opts.onToken?.(ev.t);
    }
  }
  if (!text) throw new AIUnavailableError('AI returned an empty response');
  return text;
}

export const ai = {
  /** Multi-turn chat. With `onToken` the answer streams; the full text is always returned. */
  async chat(messages: ChatMessage[], opts: ChatOptions = {}): Promise<string> {
    try {
      return state.getState().settings.aiProvider === 'local' ? await chatOllama(messages, opts) : await chatGemini(messages, opts);
    } catch (e) {
      if (e instanceof AIUnavailableError) throw e;
      if (e instanceof DOMException && e.name === 'AbortError') throw e;
      throw new AIUnavailableError('Could not reach the AI service (offline or not configured)');
    }
  },

  ask(prompt: string, opts: AskOptions = {}): Promise<string> {
    return ai.chat([{ role: 'user', content: prompt }], opts);
  },

  /** Ask for JSON; tolerates ```json fences and prose around the payload. */
  async json<T>(prompt: string, opts: AskOptions = {}): Promise<T> {
    const raw = await ai.ask(`${prompt}\n\nRespond with ONLY valid JSON. No markdown, no commentary.`, {
      temperature: 0.4,
      ...opts,
    });
    const cleaned = raw.replace(/```(?:json)?/gi, '').trim();
    const start = Math.min(...['[', '{'].map(c => cleaned.indexOf(c)).filter(i => i >= 0));
    const end = Math.max(cleaned.lastIndexOf(']'), cleaned.lastIndexOf('}'));
    if (!Number.isFinite(start) || end <= start) throw new AIUnavailableError('AI response was not valid JSON');
    try {
      return JSON.parse(cleaned.slice(start, end + 1)) as T;
    } catch {
      throw new AIUnavailableError('AI response was not valid JSON');
    }
  },
};
