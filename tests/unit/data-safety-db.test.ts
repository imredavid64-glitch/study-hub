import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/**
 * Minimal IndexedDB fake. `failWrites` makes every readwrite transaction abort (quota-exceeded style),
 * `failOpen` makes open() fail once.
 */
function makeFakeIndexedDB(ctl: { failWrites: boolean; failOpen: boolean; opens: number }) {
  const stores = new Map<string, Map<string, unknown>>();
  const storeOf = (n: string) => {
    let m = stores.get(n);
    if (!m) stores.set(n, (m = new Map()));
    return m;
  };
  const handles: Array<{ onversionchange: (() => void) | null; closed: boolean }> = [];

  function tx(name: string, mode: string) {
    const t: any = { oncomplete: null, onerror: null, onabort: null, error: null };
    const data = storeOf(name);
    const finish = (apply: () => void, req: any) => {
      queueMicrotask(() => {
        req.result = undefined;
        if (mode === 'readwrite' && ctl.failWrites) {
          t.error = new DOMException('quota', 'QuotaExceededError');
          t.onabort?.();
          return;
        }
        apply();
        t.oncomplete?.();
      });
    };
    t.objectStore = () => ({
      get: (k: string) => {
        const req: any = {};
        finish(() => (req.result = data.get(k)), req);
        queueMicrotask(() => (req.result = data.get(k)));
        return req;
      },
      getAll: () => {
        const req: any = {};
        finish(() => {}, req);
        queueMicrotask(() => (req.result = [...data.values()]));
        return req;
      },
      put: (v: unknown, k: string) => {
        const req: any = {};
        finish(() => data.set(k, v), req);
        return req;
      },
      delete: (k: string) => {
        const req: any = {};
        finish(() => data.delete(k), req);
        return req;
      },
      clear: () => {
        const req: any = {};
        finish(() => data.clear(), req);
        return req;
      },
      openCursor: () => {
        const req: any = {};
        const rows = [...data.entries()];
        let i = 0;
        const step = () =>
          queueMicrotask(() => {
            if (i < rows.length) {
              const [key, value] = rows[i++];
              req.result = { key, value, continue: step };
              req.onsuccess?.();
            } else {
              req.result = null;
              req.onsuccess?.();
              queueMicrotask(() => t.oncomplete?.());
            }
          });
        step();
        return req;
      },
    });
    return t;
  }

  return {
    stores,
    handles,
    open: () => {
      ctl.opens++;
      const req: any = {};
      queueMicrotask(() => {
        if (ctl.failOpen) {
          ctl.failOpen = false;
          req.onerror?.();
          return;
        }
        const conn: any = {
          onversionchange: null,
          closed: false,
          objectStoreNames: { contains: () => true },
          transaction: (n: string, m: string) => tx(n, m),
          close() {
            conn.closed = true;
          },
        };
        handles.push(conn);
        req.result = conn;
        req.onsuccess?.();
      });
      return req;
    },
  };
}

describe('db data safety', () => {
  const ctl = { failWrites: false, failOpen: false, opens: 0 };
  let fake: ReturnType<typeof makeFakeIndexedDB>;
  const original = (globalThis as any).indexedDB;

  async function freshDb() {
    vi.resetModules();
    return (await import('../../src/core/db.js')).db;
  }

  beforeEach(() => {
    ctl.failWrites = false;
    ctl.failOpen = false;
    ctl.opens = 0;
    fake = makeFakeIndexedDB(ctl);
    (globalThis as any).indexedDB = fake;
  });
  afterEach(() => {
    (globalThis as any).indexedDB = original;
  });

  it('a write IndexedDB rejects stays readable through get/all/entries', async () => {
    const db = await freshDb();
    await db.put('sets', 'a', { n: 1 });
    ctl.failWrites = true;
    await db.put('sets', 'b', { n: 2 });
    ctl.failWrites = false;
    expect(await db.get('sets', 'b')).toEqual({ n: 2 });
    expect((await db.all<{ n: number }>('sets')).map(v => v.n).sort()).toEqual([1, 2]);
    expect((await db.entries('sets')).map(([k]) => k).sort()).toEqual(['a', 'b']);
  });

  it('a later successful write replaces the stale in-memory copy', async () => {
    const db = await freshDb();
    ctl.failWrites = true;
    await db.put('sets', 'a', { n: 1 });
    ctl.failWrites = false;
    await db.put('sets', 'a', { n: 2 });
    expect(await db.get('sets', 'a')).toEqual({ n: 2 });
    await db.delete('sets', 'a');
    expect(await db.get('sets', 'a')).toBeUndefined();
  });

  it('a failed open is retried instead of being cached forever', async () => {
    const db = await freshDb();
    ctl.failOpen = true;
    await db.put('sets', 'x', 1); // falls back to memory
    await db.put('sets', 'y', 2); // reopens and reaches IndexedDB
    expect(fake.stores.get('sets')?.get('y')).toBe(2);
    expect(ctl.opens).toBe(2);
  });

  it('closes the connection and reopens after a versionchange from another tab', async () => {
    const db = await freshDb();
    await db.put('sets', 'a', 1);
    const first = fake.handles[0];
    first.onversionchange?.();
    expect((first as any).closed).toBe(true);
    await db.put('sets', 'b', 2);
    expect(ctl.opens).toBe(2);
    expect(fake.stores.get('sets')?.get('b')).toBe(2);
  });

  it('entries() does not hang when its transaction aborts', async () => {
    const db = await freshDb();
    await db.put('sets', 'a', 1);
    const conn = fake.handles[0] as any;
    const realTx = conn.transaction;
    conn.transaction = (n: string, m: string) => {
      const t = realTx(n, m);
      const store = t.objectStore();
      t.objectStore = () => ({
        ...store,
        openCursor: () => {
          queueMicrotask(() => {
            t.error = new DOMException('boom', 'AbortError');
            t.onabort?.();
          });
          return {};
        },
      });
      return t;
    };
    await expect(db.entries('sets')).resolves.toEqual([]);
  });
});
