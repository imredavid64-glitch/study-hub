import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { state } from '../../src/core/state';
import { ask, isReachable, lastAiMessage, listSources, syncNotebookToON } from '../../src/features/notebooks/openNotebookAdapter';

type Call = { url: string; method: string; body: any; auth?: string };
let calls: Call[];
let routes: Array<[RegExp, (c: Call) => unknown]>;

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

beforeEach(() => {
  calls = [];
  routes = [];
  state.updateSettings({ openNotebookUrl: 'http://on.test:5055/', openNotebookApiKey: 'pw' } as any);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const c: Call = {
        url: url.replace('http://on.test:5055', ''),
        method: init.method ?? 'GET',
        body: init.body ? JSON.parse(String(init.body)) : undefined,
        auth: (init.headers as Record<string, string>)?.Authorization,
      };
      calls.push(c);
      const hit = routes.find(([re]) => re.test(`${c.method} ${c.url}`));
      if (!hit) return reply({ detail: 'no route' }, 404);
      const out = hit[1](c);
      return out instanceof Response ? out : reply(out);
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const on = (re: RegExp, fn: (c: Call) => unknown) => routes.push([re, fn]);

describe('Open Notebook adapter', () => {
  it('sends the password as a Bearer token and pages through sources', async () => {
    const page = (n: number, from: number) => Array.from({ length: n }, (_, i) => ({ id: `source:${from + i}`, title: `t${from + i}` }));
    on(/^GET \/api\/sources\?notebook_id=notebook%3Aabc&limit=100&offset=0$/, () => page(100, 0));
    on(/^GET \/api\/sources\?notebook_id=notebook%3Aabc&limit=100&offset=100$/, () => page(3, 100));
    const all = await listSources('notebook:abc');
    expect(all).toHaveLength(103);
    expect(calls.every(c => c.auth === 'Bearer pw')).toBe(true);
  });

  it('creates a notebook with {name} and uploads each source as text in that notebook', async () => {
    on(/^POST \/api\/notebooks$/, () => ({ id: 'notebook:n1', name: 'Bio' }));
    on(/^POST \/api\/sources$/, () => ({ id: 'source:s' }));
    const out = await syncNotebookToON({ id: 'L', title: 'Bio' } as any, [
      { id: 'a', title: 'Cells', kind: 'pdf', text: 'cell text' } as any,
      { id: 'b', title: 'Site', kind: 'url', text: 'web text' } as any,
    ]);
    expect(out).toEqual({ remoteId: 'notebook:n1', added: 2 });
    expect(calls[0].body).toEqual({ name: 'Bio', description: '' });
    expect(calls[1].body).toMatchObject({ type: 'text', title: 'Cells', content: 'cell text', notebooks: ['notebook:n1'] });
    expect(calls[2].body.type).toBe('text'); // url sources are sent as the text we already extracted
  });

  it('skips sources whose title is already on the server', async () => {
    on(/^GET \/api\/sources\?/, () => [{ id: 'source:1', title: 'Cells' }]);
    on(/^POST \/api\/sources$/, () => ({ id: 'source:2' }));
    const out = await syncNotebookToON({ id: 'L', title: 'Bio', remoteId: 'notebook:n1' } as any, [
      { id: 'a', title: 'Cells', kind: 'text', text: 'x' } as any,
      { id: 'b', title: 'New', kind: 'text', text: 'y' } as any,
    ]);
    expect(out.added).toBe(1);
    expect(calls.filter(c => c.method === 'POST').map(c => c.body.title)).toEqual(['New']);
  });

  it('asks via session, context, execute and returns the last AI message', async () => {
    on(/^GET \/api\/sources\?/, () => [{ id: 'source:1', title: 'Cells' }]);
    on(/^GET \/api\/chat\/sessions\?notebook_id=notebook%3An1$/, () => []);
    on(/^POST \/api\/chat\/sessions$/, () => ({ id: 'chat_session:9', title: 'Study Hub' }));
    on(/^POST \/api\/chat\/context$/, () => ({ context: { sources: [{ id: 'source:1' }], notes: [] } }));
    on(/^POST \/api\/chat\/execute$/, () => ({
      messages: [{ id: '1', type: 'human', content: 'q' }, { id: '2', type: 'ai', content: 'The answer.' }],
    }));
    const onToken = vi.fn();
    const r = await ask('notebook:n1', 'q', { onToken });
    expect(r.answer).toBe('The answer.');
    expect(onToken).toHaveBeenCalledWith('The answer.');
    const ctx = calls.find(c => c.url === '/api/chat/context')!;
    expect(ctx.body.context_config).toEqual({ sources: { 'source:1': 'full content' }, notes: {} });
    const exec = calls.find(c => c.url === '/api/chat/execute')!;
    expect(exec.body).toMatchObject({ session_id: 'chat_session:9', message: 'q', context: { sources: [{ id: 'source:1' }] } });
  });

  it('reuses the most recent "Study Hub" session instead of creating another', async () => {
    on(/^GET \/api\/sources\?/, () => []);
    on(/^GET \/api\/chat\/sessions\?/, () => [
      { id: 'chat_session:old', title: 'Study Hub', updated: '2026-01-01' },
      { id: 'chat_session:other', title: 'Something else', updated: '2026-12-01' },
      { id: 'chat_session:new', title: 'Study Hub', updated: '2026-06-01' },
    ]);
    on(/^POST \/api\/chat\/context$/, () => ({ context: {} }));
    on(/^POST \/api\/chat\/execute$/, () => ({ messages: [{ id: '1', type: 'ai', content: 'ok' }] }));
    await ask('notebook:n1', 'q');
    expect(calls.some(c => c.method === 'POST' && c.url === '/api/chat/sessions')).toBe(false);
    expect(calls.find(c => c.url === '/api/chat/execute')!.body.session_id).toBe('chat_session:new');
  });

  it('turns a 401 into a password message and surfaces server detail otherwise', async () => {
    on(/^GET \/api\/sources/, () => reply({ detail: 'Invalid password' }, 401));
    await expect(listSources('n')).rejects.toThrow(/rejected the password/);
    routes.length = 0;
    on(/^GET \/api\/sources/, () => reply({ detail: 'Notebook not found' }, 404));
    await expect(listSources('n')).rejects.toThrow('Open Notebook 404: Notebook not found');
  });

  it('reports a network failure plainly', async () => {
    (fetch as any).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(listSources('n')).rejects.toThrow(/Could not reach Open Notebook/);
  });

  it('lastAiMessage ignores human turns and empty replies', () => {
    expect(lastAiMessage([{ id: '1', type: 'ai', content: 'a' }, { id: '2', type: 'human', content: 'q' }] as any)).toBe('a');
    expect(lastAiMessage([])).toBe('');
  });

  it('health check uses /health and honours an unsaved URL', async () => {
    on(/^GET \/health$/, () => ({ status: 'healthy' }));
    expect(await isReachable()).toBe(true);
    expect(calls[0].url).toBe('/health');
    (fetch as any).mockRejectedValueOnce(new Error('down'));
    expect(await isReachable({ baseUrl: 'http://nope' })).toBe(false);
  });
});
