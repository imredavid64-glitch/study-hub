import { createRequire } from 'module';
import { describe, expect, it, vi } from 'vitest';
import { createServerPlayer, fetchLineAudio, serverTtsAvailable } from '../../src/features/notebooks/audio';

const require_ = createRequire(import.meta.url);
const tts = require_('../../api/tts.js');

describe('api/tts buildRequest', () => {
  it('maps hosts to voices and targets an OpenAI-compatible endpoint', () => {
    const a = tts.buildRequest({ text: ' Hello   there ', voice: 'A' }, { TTS_API_KEY: 'k' });
    expect(a.url).toBe('https://api.openai.com/v1/audio/speech');
    expect(a.headers.Authorization).toBe('Bearer k');
    expect(a.payload).toEqual({ model: 'tts-1', input: 'Hello there', voice: 'alloy', response_format: 'mp3' });
    expect(tts.buildRequest({ text: 'x', voice: 'B' }, { TTS_API_KEY: 'k' }).payload.voice).toBe('onyx');
  });

  it('honours a self-hosted server with no key, and custom model/voices', () => {
    const env = { TTS_API_URL: 'http://localhost:8880/v1/audio/speech', TTS_MODEL: 'kokoro', TTS_VOICE_A: 'af_bella', TTS_VOICE_B: 'am_adam' };
    const r = tts.buildRequest({ text: 'hi', voice: 'B' }, env);
    expect(r.url).toBe(env.TTS_API_URL);
    expect(r.headers.Authorization).toBeUndefined();
    expect(r.payload).toMatchObject({ model: 'kokoro', voice: 'am_adam' });
  });

  it('rejects empty and oversized text', () => {
    expect(() => tts.buildRequest({ text: '   ' }, {})).toThrow('No text to speak');
    expect(() => tts.buildRequest({ text: 'x'.repeat(601) }, {})).toThrow('too long');
    expect(() => tts.buildRequest(null, {})).toThrow('Invalid request body');
  });

  it('is only configured with a key or a URL', () => {
    expect(tts.isConfigured({})).toBe(false);
    expect(tts.isConfigured({ TTS_API_KEY: 'k' })).toBe(true);
    expect(tts.isConfigured({ TTS_API_URL: 'http://x' })).toBe(true);
  });
});

describe('serverTtsAvailable / fetchLineAudio', () => {
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });

  it('reports availability and never throws', async () => {
    expect(await serverTtsAvailable((async () => json({ configured: true })) as typeof fetch)).toBe(true);
    expect(await serverTtsAvailable((async () => json({ configured: false })) as typeof fetch)).toBe(false);
    expect(await serverTtsAvailable((async () => json({}, 404)) as typeof fetch)).toBe(false);
    expect(await serverTtsAvailable((async () => Promise.reject(new Error('down'))) as typeof fetch)).toBe(false);
  });

  it('posts the line and returns audio, or the server error text', async () => {
    const f = vi.fn(async () => new Response('mp3', { status: 200 }));
    const blob = await fetchLineAudio({ speaker: 'B', text: 'hi' }, f as unknown as typeof fetch);
    expect(blob.size).toBe(3);
    expect(JSON.parse((f.mock.calls[0] as any)[1].body)).toEqual({ text: 'hi', voice: 'B' });
    await expect(fetchLineAudio({ speaker: 'A', text: 'x' }, (async () => json({ error: 'quota' }, 502)) as typeof fetch)).rejects.toThrow('quota');
    await expect(fetchLineAudio({ speaker: 'A', text: 'x' }, (async () => new Response('', { status: 200 })) as typeof fetch)).rejects.toThrow(/no audio/);
  });
});

describe('createServerPlayer', () => {
  const lines = [
    { speaker: 'A' as const, text: 'one' },
    { speaker: 'B' as const, text: 'two' },
  ];
  const flush = () => new Promise(r => setTimeout(r, 0));

  function setup(synth: (l: { speaker: string; text: string }) => Promise<Blob>) {
    const audios: any[] = [];
    const newAudio = () => {
      const a: any = { src: '', playbackRate: 1, onended: null, onerror: null, pause: vi.fn(), play: vi.fn(async () => undefined) };
      audios.push(a);
      return a as HTMLAudioElement;
    };
    (URL as any).createObjectURL = vi.fn(() => 'blob:x');
    (URL as any).revokeObjectURL = vi.fn();
    const onEnd = vi.fn();
    const onLine = vi.fn();
    const onError = vi.fn();
    const p = createServerPlayer(lines, { onEnd, onLine, onError, rate: 1.2 }, { synth: synth as any, newAudio });
    return { p, audios, onEnd, onLine, onError };
  }

  it('plays lines in order, prefetching the next, then reports the end', async () => {
    const synth = vi.fn(async () => new Blob(['a']));
    const { p, audios, onEnd, onLine } = setup(synth);
    p.play();
    await flush();
    expect(audios).toHaveLength(1);
    expect(audios[0].playbackRate).toBe(1.2);
    expect(synth).toHaveBeenCalledTimes(2); // line 0 plus the prefetched line 1
    audios[0].onended();
    await flush();
    audios[1].onended();
    expect(onEnd).toHaveBeenCalled();
    expect(onLine.mock.calls.map(c => c[0])).toEqual([0, 1]);
    expect(synth).toHaveBeenCalledTimes(2);
    expect(p.playing).toBe(false);
  });

  it('pause ignores a late end event and resumes from the same line', async () => {
    const { p, audios } = setup(async () => new Blob(['a']));
    p.play();
    await flush();
    const stale = audios[0];
    p.pause();
    stale.onended?.();
    expect(p.index).toBe(0);
    expect(stale.pause).toHaveBeenCalled();
    p.play();
    await flush();
    expect(audios).toHaveLength(2);
  });

  it('reports a failed fetch through onError and stops', async () => {
    const { p, audios, onError } = setup(async () => {
      throw new Error('quota');
    });
    p.play();
    await flush();
    expect(onError).toHaveBeenCalledWith('quota');
    expect(p.playing).toBe(false);
    expect(audios).toHaveLength(0);
  });

  it('applies a new rate to the line that is playing', async () => {
    const { p, audios } = setup(async () => new Blob(['a']));
    p.play();
    await flush();
    p.setRate(0.85);
    expect(audios[0].playbackRate).toBe(0.85);
  });
});
