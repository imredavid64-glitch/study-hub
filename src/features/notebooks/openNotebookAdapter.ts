/**
 * Optional adapter for a self-hosted Open Notebook (lfnovo/open-notebook, REST API on :5055).
 *
 * Endpoints and payloads below were checked against the server source (api/routers/*.py,
 * api/models.py on `main`), not against a running server:
 *   GET  /health                      (unauthenticated)
 *   GET/POST /api/notebooks           POST body {name, description}
 *   DELETE   /api/notebooks/{id}
 *   GET  /api/sources?notebook_id=    paged: limit<=100, offset
 *   POST /api/sources                 JSON {type:'text', content, title, notebooks:[id]}
 *   DELETE /api/sources/{id}
 *   POST /api/chat/sessions           {notebook_id, title}
 *   POST /api/chat/context            {notebook_id, context_config:{sources:{id:'full content'}, notes:{}}}
 *   POST /api/chat/execute            {session_id, message, context}  -> {messages:[{type:'human'|'ai', content}]}
 * Auth, when the server sets OPEN_NOTEBOOK_PASSWORD, is `Authorization: Bearer <password>`.
 *
 * Differences from Study Hub's own notebook worth knowing: sources carry no custom metadata, the chat
 * is not streamed, replies carry no structured citations, and the server keeps the chat history.
 */
import { state } from '../../core/state.js';
import type { Source, Notebook } from './types.js';

const DEFAULT_BASE = 'http://localhost:5055';
const CHAT_TITLE = 'Study Hub';
const PAGE = 100;

export interface OpenNotebookConfig {
  baseUrl: string;
  /** The server's OPEN_NOTEBOOK_PASSWORD (sent as a Bearer token). */
  apiKey?: string;
}

export interface ONNotebook {
  id: string;
  name: string;
  description: string;
  archived: boolean;
  created: string;
  updated: string;
  source_count: number;
  note_count: number;
}

export interface ONSource {
  id: string;
  title: string | null;
  status?: string | null;
  created: string;
  updated: string;
}

interface ONChatSession {
  id: string;
  title: string;
  notebook_id: string | null;
  updated: string;
}

export interface ONMessage {
  id: string;
  type: string;
  content: string;
}

/** An HTTP failure from the server, with its `detail` text when it gave one. */
export class OpenNotebookError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function getConfig(): OpenNotebookConfig {
  const s = state.getState().settings;
  return { baseUrl: s.openNotebookUrl || DEFAULT_BASE, apiKey: s.openNotebookApiKey };
}

async function fail(res: Response): Promise<never> {
  let detail = '';
  try {
    const body = await res.json();
    detail = typeof body?.detail === 'string' ? body.detail : typeof body?.message === 'string' ? body.message : '';
  } catch {
    /* body wasn't JSON */
  }
  if (res.status === 401) throw new OpenNotebookError(401, 'Open Notebook rejected the password. Check the key in Settings → AI.');
  throw new OpenNotebookError(res.status, `Open Notebook ${res.status}${detail ? `: ${detail}` : ''}`);
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { baseUrl, apiKey } = getConfig();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  let res: Response;
  try {
    res = await fetch(`${baseUrl.replace(/\/$/, '')}${path}`, { ...init, headers: { ...headers, ...(init.headers as Record<string, string> | undefined) } });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new Error('Could not reach Open Notebook (is it running, and does its CORS_ORIGINS allow this site?).');
  }
  if (!res.ok) return fail(res);
  return res.json() as Promise<T>;
}

const enc = encodeURIComponent;

export function listNotebooks(): Promise<ONNotebook[]> {
  return request('/api/notebooks');
}

export function createNotebook(name: string, description = ''): Promise<ONNotebook> {
  return request('/api/notebooks', { method: 'POST', body: JSON.stringify({ name, description }) });
}

export function getNotebook(id: string): Promise<ONNotebook> {
  return request(`/api/notebooks/${enc(id)}`);
}

export async function deleteNotebook(id: string): Promise<void> {
  await request(`/api/notebooks/${enc(id)}`, { method: 'DELETE' });
}

export async function listSources(notebookId: string): Promise<ONSource[]> {
  const all: ONSource[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const page = await request<ONSource[]>(`/api/sources?notebook_id=${enc(notebookId)}&limit=${PAGE}&offset=${offset}`);
    all.push(...page);
    if (page.length < PAGE) return all;
  }
}

/** Add plain-text content to a notebook. Processed synchronously by the server. */
export function addTextSource(notebookId: string, title: string, content: string): Promise<ONSource> {
  return request('/api/sources', {
    method: 'POST',
    body: JSON.stringify({ type: 'text', title, content, notebooks: [notebookId], embed: false }),
  });
}

export async function deleteSource(sourceId: string): Promise<void> {
  await request(`/api/sources/${enc(sourceId)}`, { method: 'DELETE' });
}

export interface ONAskResult {
  answer: string;
  /** Open Notebook returns prose only; any references are inline in `answer`. */
  citations: never[];
}

export interface AskOptions {
  signal?: AbortSignal;
  /** Called once with the full reply — the server does not stream. */
  onToken?: (token: string) => void;
}

/** Reuse the "Study Hub" chat session for a notebook (so the server keeps the conversation), or open one. */
async function chatSession(notebookId: string): Promise<string> {
  const sessions = await request<ONChatSession[]>(`/api/chat/sessions?notebook_id=${enc(notebookId)}`);
  const mine = sessions.filter(s => s.title === CHAT_TITLE).sort((a, b) => b.updated.localeCompare(a.updated))[0];
  if (mine) return mine.id;
  return (await request<ONChatSession>('/api/chat/sessions', { method: 'POST', body: JSON.stringify({ notebook_id: notebookId, title: CHAT_TITLE }) })).id;
}

/** The reply to the latest question: the last AI message in the returned thread. */
export function lastAiMessage(messages: ONMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].type === 'ai' && messages[i].content) return messages[i].content;
  return '';
}

export async function ask(notebookId: string, question: string, opts: AskOptions = {}): Promise<ONAskResult> {
  const { signal, onToken } = opts;
  const sources = await listSources(notebookId);
  const context_config = { sources: Object.fromEntries(sources.map(s => [s.id, 'full content'])), notes: {} };
  const [sessionId, ctx] = await Promise.all([
    chatSession(notebookId),
    request<{ context: Record<string, unknown> }>('/api/chat/context', { method: 'POST', body: JSON.stringify({ notebook_id: notebookId, context_config }), signal }),
  ]);
  const res = await request<{ messages: ONMessage[] }>('/api/chat/execute', {
    method: 'POST',
    body: JSON.stringify({ session_id: sessionId, message: question, context: ctx.context }),
    signal,
  });
  const answer = lastAiMessage(res.messages);
  if (!answer) throw new Error('Open Notebook returned no answer.');
  onToken?.(answer);
  return { answer, citations: [] };
}

export async function isConfigured(): Promise<boolean> {
  return !!state.getState().settings.openNotebookUrl;
}

/**
 * Checks the server answers `/health`; pass `override` to test unsaved settings without persisting
 * them. `/health` is unauthenticated, so this does not prove the password is right.
 */
export async function isReachable(override?: Partial<OpenNotebookConfig>): Promise<boolean> {
  try {
    const baseUrl = override?.baseUrl || getConfig().baseUrl;
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}/health`, { method: 'GET', signal: AbortSignal.timeout(3000) });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Push a local notebook to Open Notebook and return its remote id. Reuses `nb.remoteId` when
 * present. Sources have no custom metadata on the server, so ones already there are matched by
 * exact title; renaming a source locally therefore uploads it again.
 */
export async function syncNotebookToON(nb: Notebook, sources: Source[]): Promise<{ remoteId: string; added: number }> {
  const remoteId = nb.remoteId ?? (await createNotebook(nb.title)).id;
  const existing = nb.remoteId ? await listSources(remoteId) : [];
  const have = new Set(existing.map(s => s.title ?? ''));
  let added = 0;
  for (const s of sources) {
    if (have.has(s.title)) continue;
    await addTextSource(remoteId, s.title, s.text);
    added++;
  }
  return { remoteId, added };
}
