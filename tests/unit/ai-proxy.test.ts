import { createRequire } from 'module';
import { describe, expect, it } from 'vitest';
import { parseProxyLine, readLines } from '../../src/core/ai';

const require_ = createRequire(import.meta.url);
const gemini = require_('../../api/gemini.js');
const fetchUrl = require_('../../api/fetch-url.js');

describe('api/gemini buildRequest', () => {
  const env = { GEMINI_MODEL: 'gemini-2.5-flash', GEMINI_ALLOWED_MODELS: 'gemini-2.5-flash,gemini-2.5-pro' };

  it('moves system messages into systemInstruction and alternates turns', () => {
    const { payload, model, stream } = gemini.buildRequest(
      {
        stream: true,
        messages: [
          { role: 'system', content: 'be brief' },
          { role: 'assistant', content: 'hello' },
          { role: 'user', content: 'a' },
          { role: 'user', content: 'b' },
        ],
      },
      env,
    );
    expect(stream).toBe(true);
    expect(model).toBe('gemini-2.5-flash');
    expect(payload.systemInstruction.parts[0].text).toBe('be brief');
    expect(payload.contents[0].role).toBe('user');
    const roles = payload.contents.map((c: { role: string }) => c.role);
    roles.forEach((r: string, i: number) => {
      if (i) expect(r).not.toBe(roles[i - 1]);
    });
  });

  it('falls back to the default for disallowed models', () => {
    const msg = [{ role: 'user', content: 'x' }];
    expect(gemini.buildRequest({ model: 'gpt-evil', messages: msg }, env).model).toBe('gemini-2.5-flash');
    expect(gemini.buildRequest({ model: 'gemini-2.5-pro', messages: msg }, env).model).toBe('gemini-2.5-pro');
  });

  it('rejects oversize and empty requests', () => {
    const big = 'x'.repeat(60000);
    expect(() => gemini.buildRequest({ messages: [1, 2, 3, 4].map(() => ({ role: 'user', content: big })) }, env)).toThrow(/too large/);
    expect(() => gemini.buildRequest({ messages: [] }, env)).toThrow();
    expect(() => gemini.buildRequest(null, env)).toThrow();
  });

  it('clamps max tokens', () => {
    const r = gemini.buildRequest({ max_tokens: 999999, messages: [{ role: 'user', content: 'x' }] }, env);
    expect(r.payload.generationConfig.maxOutputTokens).toBe(8192);
  });

  it('extractText joins parts', () => {
    expect(gemini.extractText({ candidates: [{ content: { parts: [{ text: 'a' }, { text: 'b' }] } }] })).toBe('ab');
    expect(gemini.extractText({})).toBe('');
  });
});

describe('api/fetch-url helpers', () => {
  it('flags private and loopback addresses', () => {
    for (const ip of ['10.0.0.1', '127.0.0.1', '192.168.1.5', '172.16.0.1', '169.254.169.254', '::1', '::ffff:127.0.0.1', 'fd00::1']) {
      expect(fetchUrl.isPrivateIP(ip), ip).toBe(true);
    }
    for (const ip of ['8.8.8.8', '1.1.1.1', '93.184.216.34']) expect(fetchUrl.isPrivateIP(ip), ip).toBe(false);
  });

  it('validates targets', () => {
    expect(() => fetchUrl.parseTarget('ftp://x.com')).toThrow();
    expect(() => fetchUrl.parseTarget('http://user:pw@x.com')).toThrow();
    expect(() => fetchUrl.parseTarget('http://x.com:22')).toThrow();
    expect(() => fetchUrl.parseTarget('nope')).toThrow();
    expect(fetchUrl.parseTarget('https://example.com/a').hostname).toBe('example.com');
  });

  it('converts html to text without scripts', () => {
    const { text: out } = fetchUrl.htmlToText('<html><script>evil()</script><style>p{}</style><h1>Head</h1><p>One &amp; two</p><ul><li>a</li></ul></html>');
    expect(out).not.toContain('evil');
    expect(out).toContain('# Head');
    expect(out).toContain('One & two');
    expect(out).toContain('- a');
  });
});

describe('stream parsing', () => {
  it('parses proxy SSE lines', () => {
    expect(parseProxyLine('data: {"t":"hi"}')).toEqual({ t: 'hi' });
    expect(parseProxyLine('data: [DONE]')).toEqual({ done: true });
    expect(parseProxyLine('')).toBeNull();
    expect(parseProxyLine('data: {"error":"nope"}')).toEqual({ error: 'nope' });
  });

  it('reassembles lines across chunk boundaries', async () => {
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(enc.encode('data: {"t":"a"}\nda'));
        c.enqueue(enc.encode('ta: {"t":"b"}\n\ndata: [DONE]'));
        c.close();
      },
    });
    const lines: string[] = [];
    for await (const l of readLines(body)) lines.push(l);
    expect(lines.filter(Boolean)).toEqual(['data: {"t":"a"}', 'data: {"t":"b"}', 'data: [DONE]']);
  });
});
