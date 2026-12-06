import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/core/ai', async () => {
  const actual = await vi.importActual<typeof import('../../src/core/ai')>('../../src/core/ai');
  return { ...actual, ai: { json: vi.fn(), chat: vi.fn(), ask: vi.fn() } };
});

import { ai, AIUnavailableError } from '../../src/core/ai';
import {
  NoAudioSourcesError, buildAudioScript, createPlayer, extractiveScript, parseScript, pickVoices,
} from '../../src/features/notebooks/audio';
import { notebooks, sources } from '../../src/features/notebooks/store';

const TEXT =
  'Mitochondria are organelles that produce ATP through cellular respiration. They have two membranes.\n\n' +
  'Chloroplasts perform photosynthesis in plant cells, converting light into sugar.\n\n' +
  'The Krebs cycle is a series of reactions that releases energy from acetyl-CoA.';

describe('parseScript', () => {
  it('maps speakers to alternating hosts and strips markdown', () => {
    const lines = parseScript([
      { speaker: 'Alex', text: '**Hello** there' },
      { speaker: 'Sam', text: 'Hi!' },
      { speaker: 'Alex', text: 'Topic one.' },
    ]);
    expect(lines.map(l => l.speaker)).toEqual(['A', 'B', 'A']);
    expect(lines[0].text).toBe('Hello there');
  });

  it('accepts a wrapped array and rejects junk or one-liners', () => {
    expect(parseScript({ script: [{ speaker: 'a', text: 'x' }, { speaker: 'b', text: 'y' }] })).toHaveLength(2);
    expect(parseScript('nope')).toEqual([]);
    expect(parseScript([{ speaker: 'a', text: 'only one' }])).toEqual([]);
    expect(parseScript([{ speaker: 'a', text: '' }, { speaker: 'b', text: '  ' }])).toEqual([]);
  });

  it('caps length', () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ speaker: i % 2 ? 'b' : 'a', text: 'x'.repeat(900) }));
    const lines = parseScript(many);
    expect(lines.length).toBe(24);
    expect(lines[0].text.length).toBeLessThanOrEqual(420);
  });
});

describe('extractiveScript', () => {
  it('builds an intro, one line per sampled part, and an outro', () => {
    const pool = TEXT.split('\n\n').map(t => ({ chunk: { text: t }, sourceTitle: 'Cells' }));
    const lines = extractiveScript(pool, 'Cells');
    expect(lines.length).toBeGreaterThanOrEqual(5);
    expect(lines[0].text).toContain('Cells');
    expect(lines.some(l => l.text.includes('Chloroplasts'))).toBe(true);
    expect(new Set(lines.map(l => l.speaker)).size).toBe(2);
  });

  it('returns [] when there is nothing substantial', () => {
    expect(extractiveScript([{ chunk: { text: 'hi' }, sourceTitle: 's' }], 't')).toEqual([]);
  });
});

describe('pickVoices', () => {
  const v = (name: string, lang: string, localService = true) => ({ name, lang, localService });

  it('uses two different voices in the language, preferring local ones', () => {
    const plan = pickVoices([v('Remote', 'en-GB', false), v('Anna', 'de-DE'), v('Bob', 'en-US'), v('Cat', 'en-US')], 'en-US');
    expect(plan.shared).toBe(false);
    expect(plan.A.voice?.name).not.toBe(plan.B.voice?.name);
    expect(['Bob', 'Cat']).toContain(plan.A.voice?.name);
  });

  it('shares one voice at two pitches, or none', () => {
    const one = pickVoices([v('Solo', 'en-US')], 'en-US');
    expect(one.shared).toBe(true);
    expect(one.A.pitch).not.toBe(one.B.pitch);
    expect(pickVoices([], 'en-US').A.voice).toBeUndefined();
  });
});

describe('buildAudioScript', () => {
  let nbId = '';
  beforeEach(async () => {
    (ai.json as any).mockReset();
    nbId = (await notebooks.create('Cells')).id;
  });

  it('refuses a notebook with no sources', async () => {
    await expect(buildAudioScript(nbId, 'Cells')).rejects.toBeInstanceOf(NoAudioSourcesError);
  });

  it('uses the AI script when valid', async () => {
    await sources.add(nbId, { title: 'Cells', kind: 'text', text: TEXT });
    (ai.json as any).mockResolvedValue([{ speaker: 'Alex', text: 'Hi' }, { speaker: 'Sam', text: 'Hello' }]);
    const s = await buildAudioScript(nbId, 'Cells');
    expect(s.mode).toBe('ai');
    expect(s.lines).toHaveLength(2);
  });

  it('falls back to extractive when AI is unavailable or returns garbage', async () => {
    await sources.add(nbId, { title: 'Cells', kind: 'text', text: TEXT });
    (ai.json as any).mockRejectedValue(new AIUnavailableError('offline'));
    const a = await buildAudioScript(nbId, 'Cells');
    expect(a.mode).toBe('extractive');
    expect(a.notice).toMatch(/not available/);
    (ai.json as any).mockResolvedValue({ nothing: true });
    expect((await buildAudioScript(nbId, 'Cells')).mode).toBe('extractive');
  });

  it('does not swallow unexpected errors', async () => {
    await sources.add(nbId, { title: 'Cells', kind: 'text', text: TEXT });
    (ai.json as any).mockRejectedValue(new Error('boom'));
    await expect(buildAudioScript(nbId, 'Cells')).rejects.toThrow('boom');
  });
});

describe('createPlayer', () => {
  const spoken: Array<{ text: string; pitch: number }> = [];
  let pending: any[] = [];

  beforeEach(() => {
    spoken.length = 0;
    pending = [];
    (globalThis as any).SpeechSynthesisUtterance = class {
      text: string;
      pitch = 1;
      rate = 1;
      voice: unknown;
      lang = '';
      onend: any;
      onerror: any;
      constructor(t: string) {
        this.text = t;
      }
    };
    (window as any).speechSynthesis = {
      getVoices: () => [{ name: 'A', lang: 'en-US', localService: true }, { name: 'B', lang: 'en-US', localService: true }],
      speak: (u: any) => {
        spoken.push({ text: u.text, pitch: u.pitch });
        pending.push(u);
      },
      cancel: () => {
        pending.length = 0;
      },
    };
  });
  afterEach(() => {
    delete (globalThis as any).SpeechSynthesisUtterance;
    delete (window as any).speechSynthesis;
  });

  const lines = [
    { speaker: 'A' as const, text: 'one' },
    { speaker: 'B' as const, text: 'two' },
  ];

  it('speaks lines in order, then reports the end', () => {
    const onEnd = vi.fn();
    const onLine = vi.fn();
    const p = createPlayer(lines, { onEnd, onLine, lang: 'en-US' });
    p.play();
    expect(spoken.map(s => s.text)).toEqual(['one']);
    pending.shift().onend();
    expect(spoken.map(s => s.text)).toEqual(['one', 'two']);
    pending.shift().onend();
    expect(onEnd).toHaveBeenCalled();
    expect(onLine.mock.calls.map(c => c[0])).toEqual([0, 1]);
    expect(p.playing).toBe(false);
  });

  it('ignores callbacks from a cancelled utterance and resumes from the same line', () => {
    const p = createPlayer(lines, { lang: 'en-US' });
    p.play();
    const stale = pending[0];
    p.pause();
    stale.onend(); // late event from the cancelled line must not advance
    expect(p.index).toBe(0);
    p.play();
    expect(spoken.map(s => s.text)).toEqual(['one', 'one']);
  });

  it('can jump to a line', () => {
    const p = createPlayer(lines, { lang: 'en-US' });
    p.play(1);
    expect(spoken[0].text).toBe('two');
  });
});
