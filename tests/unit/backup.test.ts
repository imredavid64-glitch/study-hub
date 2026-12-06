import { beforeEach, describe, expect, it } from 'vitest';
import { createBackup, createBackupJson, describeCounts, inspectBackup, restoreBackup } from '../../src/core/backup';
import { COLLECTIONS, db } from '../../src/core/db';
import { state } from '../../src/core/state';

async function wipe(): Promise<void> {
  for (const c of COLLECTIONS) await db.clear(c);
}

describe('backup', () => {
  beforeEach(wipe);

  it('round-trips IndexedDB collections, including Blobs and typed arrays', async () => {
    await db.put('notebooks', 'nb1', { id: 'nb1', title: 'Bio', createdAt: 1, updatedAt: 2, remoteId: 'r1' });
    await db.put('sources', 's1', { id: 's1', notebookId: 'nb1', text: 'hello', pageStarts: [0, 5] });
    await db.put('blobs', 'b1', { blob: new Blob(['abc'], { type: 'text/plain' }), name: 'a.txt', type: 'text/plain', createdAt: 3 });
    await db.put('chunkEmbeddings', 'e1', new Float32Array([1, 2]));

    const json = await createBackupJson();
    const file = JSON.parse(json);
    expect(file.format).toBe('studyhub-backup');
    expect(file.collections.chunkEmbeddings).toBeUndefined(); // recomputable, excluded by default

    await wipe();
    expect(await db.all('notebooks')).toEqual([]);

    const res = await restoreBackup(json);
    expect(res.ok).toBe(true);
    expect(res.restored.notebooks).toBe(1);
    expect(await db.get('notebooks', 'nb1')).toMatchObject({ title: 'Bio', remoteId: 'r1' });
    expect(await db.get<any>('sources', 's1')).toMatchObject({ text: 'hello', pageStarts: [0, 5] });
    const blob = (await db.get<any>('blobs', 'b1')).blob as Blob;
    expect(blob.type).toBe('text/plain');
    expect(blob.size).toBe(3);
  });

  it('can include embeddings and restores them as typed arrays', async () => {
    await db.put('chunkEmbeddings', 'e1', new Float32Array([0.5, -1]));
    const file = await createBackup({ includeEmbeddings: true });
    await wipe();
    expect((await restoreBackup(JSON.stringify(file))).ok).toBe(true);
    const v = await db.get<Float32Array>('chunkEmbeddings', 'e1');
    expect(Array.from(v!)).toEqual([0.5, -1]);
  });

  it('replace clears collections present in the file; merge keeps other rows', async () => {
    await db.put('notebooks', 'a', { id: 'a', title: 'A' });
    const json = await createBackupJson();
    await db.put('notebooks', 'b', { id: 'b', title: 'B' });
    await db.put('sets', 'untouched', { id: 'untouched' });

    await restoreBackup(json, { mode: 'merge' });
    expect((await db.all('notebooks')).length).toBe(2);

    await restoreBackup(json, { mode: 'replace' });
    expect((await db.all('notebooks')).length).toBe(1);
    // a collection that was empty at backup time is absent from the file and never wiped
    expect(await db.get('sets', 'untouched')).toBeTruthy();
  });

  it('rejects bad files without touching existing data', async () => {
    await db.put('notebooks', 'keep', { id: 'keep' });
    for (const bad of [
      'nope',
      '[]',
      '{}',
      JSON.stringify({ format: 'studyhub-backup', version: 99, state: {}, collections: {} }),
      JSON.stringify({ format: 'studyhub-backup', version: 1, state: {}, collections: { bogus: [] } }),
      JSON.stringify({ format: 'studyhub-backup', version: 1, state: {}, collections: { notebooks: [['x']].concat([[1 as any]]) } }),
    ]) {
      expect(inspectBackup(bad).kind).toBe('invalid');
      const res = await restoreBackup(bad);
      expect(res.ok).toBe(false);
    }
    expect(await db.get('notebooks', 'keep')).toBeTruthy();
  });

  it('aborts before writing IndexedDB when the state section is unusable', async () => {
    await db.put('notebooks', 'keep', { id: 'keep' });
    const bogus = JSON.stringify({
      format: 'studyhub-backup',
      version: 1,
      exportedAt: 1,
      state: { version: 999 },
      collections: { notebooks: [['new', { id: 'new' }]] },
    });
    const res = await restoreBackup(bogus);
    expect(res.ok).toBe(false);
    expect(await db.get('notebooks', 'new')).toBeUndefined();
    expect(await db.get('notebooks', 'keep')).toBeTruthy();
  });

  it('still accepts a legacy state-only export', async () => {
    const legacy = state.exportData();
    expect(inspectBackup(legacy).kind).toBe('legacy');
    const res = await restoreBackup(legacy);
    expect(res.ok).toBe(true);
    expect(res.legacy).toBe(true);
  });

  it('summarises counts', async () => {
    await db.put('notebooks', 'a', { id: 'a' });
    await db.put('sources', 's', { id: 's' });
    await db.put('sources', 't', { id: 't' });
    const info = inspectBackup(await createBackupJson());
    expect(info.kind).toBe('full');
    expect(info.counts.notebooks).toBe(1);
    expect(describeCounts(info.counts)).toContain('2 notebook sources');
  });
});
