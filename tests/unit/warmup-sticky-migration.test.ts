import { describe, it, expect } from 'vitest';
import { migrateLegacyStickies, STICKY_MAX_NOTES, STICKY_MAX_TEXT, STICKY_COLOR_NAMES, normalizeStickies, type Sticky } from '../../src/features/warmup/stickies';

const existing: Sticky = { id: 'keep', text: 'mine', color: 'pink', x: 5, y: 5, z: 7, createdAt: 1 };

describe('migrateLegacyStickies', () => {
  it('converts v1 notes, parsing ISO dates and stacking z above existing notes', () => {
    const out = migrateLegacyStickies([{ id: 'a', text: ' hello ', createdAt: '2024-01-02T03:04:05.000Z' }], [existing]);
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual(existing);
    expect(out[1]).toMatchObject({ id: 'a', text: 'hello', createdAt: Date.parse('2024-01-02T03:04:05.000Z'), z: 8 });
  });

  it('is idempotent by id', () => {
    const legacy = [{ id: 'a', text: 'x', createdAt: '2024-01-01T00:00:00Z' }];
    const once = migrateLegacyStickies(legacy, []);
    expect(migrateLegacyStickies(legacy, once)).toEqual(once);
  });

  it('skips junk, empty text and non-arrays', () => {
    expect(migrateLegacyStickies(undefined, [existing])).toEqual([existing]);
    expect(migrateLegacyStickies('nope', [])).toEqual([]);
    expect(migrateLegacyStickies([null, 3, { text: '   ' }, { text: 5 }], [])).toEqual([]);
  });

  it('truncates long text, tolerates bad dates, and generates ids when missing', () => {
    const out = migrateLegacyStickies([{ text: 'y'.repeat(STICKY_MAX_TEXT + 50), createdAt: 'garbage' }], []);
    expect(out[0]!.text).toHaveLength(STICKY_MAX_TEXT);
    expect(out[0]!.createdAt).toBe(0);
    expect(out[0]!.id).toBeTruthy();
  });

  it('cycles colours, lays out a grid inside the board and survives normalizeStickies', () => {
    const legacy = Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, text: `t${i}`, createdAt: '2024-01-01T00:00:00Z' }));
    const out = migrateLegacyStickies(legacy, [], { width: 640, height: 420 });
    expect(out.map(n => n.color)[STICKY_COLOR_NAMES.length]).toBe(STICKY_COLOR_NAMES[0]);
    expect(new Set(out.map(n => `${n.x},${n.y}`)).size).toBeGreaterThan(1);
    for (const n of out) { expect(n.x).toBeGreaterThanOrEqual(0); expect(n.x).toBeLessThanOrEqual(640 - 160); }
    expect(normalizeStickies({ notes: out })).toHaveLength(12);
  });

  it('caps the board at STICKY_MAX_NOTES', () => {
    const legacy = Array.from({ length: STICKY_MAX_NOTES + 20 }, (_, i) => ({ id: `n${i}`, text: 't', createdAt: '2024-01-01T00:00:00Z' }));
    expect(migrateLegacyStickies(legacy, [])).toHaveLength(STICKY_MAX_NOTES);
  });
});
