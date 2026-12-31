/**
 * IndexedDB-backed collections for data that is too big or too numerous for
 * localStorage (study sets, mastery records, images, workspace pages…).
 *
 * Falls back to an in-memory Map when IndexedDB is unavailable (private
 * windows, tests, old WebViews) so features keep working for the session.
 */

export type Collection =
  | 'sets'
  | 'mastery'
  | 'blobs'
  | 'workspace'
  | 'paths'
  | 'code'
  | 'misc'
  | 'notebooks'
  | 'sources'
  | 'chunks'
  | 'chats'
  | 'chunkEmbeddings';

export const COLLECTIONS: Collection[] = ['sets', 'mastery', 'blobs', 'workspace', 'paths', 'code', 'misc', 'notebooks', 'sources', 'chunks', 'chats', 'chunkEmbeddings'];
const DB_NAME = 'studyhub-v2';
// v2 added the Notebooks stores; onupgradeneeded creates any store that is missing.
const DB_VERSION = 2;

type Listener = (collection: Collection) => void;

class Database {
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private memory = new Map<Collection, Map<string, unknown>>();
  private listeners = new Set<Listener>();

  private open(): Promise<IDBDatabase | null> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise(resolve => {
      if (typeof indexedDB === 'undefined') return resolve(null);
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          for (const c of COLLECTIONS) {
            if (!req.result.objectStoreNames.contains(c)) req.result.createObjectStore(c);
          }
        };
        const fail = () => {
          // Don't cache a transient failure (blocked upgrade, quota, etc.): later calls may retry.
          this.dbPromise = null;
          resolve(null);
        };
        req.onsuccess = () => {
          const conn = req.result;
          // Another tab upgrading the schema (or the browser evicting storage) must not leave us with a dead handle.
          conn.onversionchange = () => {
            conn.close();
            this.dbPromise = null;
          };
          conn.onclose = () => {
            this.dbPromise = null;
          };
          resolve(conn);
        };
        req.onerror = fail;
        req.onblocked = fail;
      } catch {
        this.dbPromise = null;
        resolve(null);
      }
    });
    return this.dbPromise;
  }

  private mem(c: Collection): Map<string, unknown> {
    let m = this.memory.get(c);
    if (!m) this.memory.set(c, (m = new Map()));
    return m;
  }

  private async run<T>(c: Collection, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.open();
    if (!db) throw new Error('no-idb');
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(c, mode);
      const req = fn(tx.objectStore(c));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  async get<T>(c: Collection, id: string): Promise<T | undefined> {
    // The memory map only holds writes IndexedDB rejected, so it is always newer than what is stored.
    const m = this.mem(c);
    if (m.has(id)) return m.get(id) as T;
    try {
      return await this.run<T | undefined>(c, 'readonly', s => s.get(id));
    } catch {
      return undefined;
    }
  }

  async put<T>(c: Collection, id: string, value: T): Promise<void> {
    try {
      await this.run(c, 'readwrite', s => s.put(value, id));
      this.mem(c).delete(id);
    } catch {
      this.mem(c).set(id, value);
    }
    this.emit(c);
  }

  async delete(c: Collection, id: string): Promise<void> {
    try {
      await this.run(c, 'readwrite', s => s.delete(id));
    } catch {
      /* IndexedDB unavailable: only the memory copy can be removed */
    }
    this.mem(c).delete(id);
    this.emit(c);
  }

  async all<T>(c: Collection): Promise<T[]> {
    if (this.mem(c).size) return (await this.entries<T>(c)).map(([, v]) => v);
    try {
      return await this.run<T[]>(c, 'readonly', s => s.getAll());
    } catch {
      return [];
    }
  }

  async entries<T>(c: Collection): Promise<Array<[string, T]>> {
    const stored = await this.idbEntries<T>(c);
    const m = this.mem(c);
    if (!m.size) return stored;
    const merged = new Map<string, T>(stored);
    for (const [k, v] of m) merged.set(k, v as T);
    return [...merged.entries()];
  }

  private async idbEntries<T>(c: Collection): Promise<Array<[string, T]>> {
    try {
      const db = await this.open();
      if (!db) throw new Error('no-idb');
      return await new Promise((resolve, reject) => {
        const out: Array<[string, T]> = [];
        const tx = db.transaction(c, 'readonly');
        const req = tx.objectStore(c).openCursor();
        req.onsuccess = () => {
          const cur = req.result;
          if (cur) {
            out.push([String(cur.key), cur.value as T]);
            cur.continue();
          }
        };
        tx.oncomplete = () => resolve(out);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } catch {
      return [];
    }
  }

  async clear(c: Collection): Promise<void> {
    try {
      await this.run(c, 'readwrite', s => s.clear());
    } catch {
      /* IndexedDB unavailable: only the memory copy can be cleared */
    }
    this.mem(c).clear();
    this.emit(c);
  }

  /** Subscribe to writes on any collection (same tab only). Returns an unsubscribe fn. */
  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(c: Collection): void {
    this.listeners.forEach(l => {
      try {
        l(c);
      } catch {
        /* a bad listener must not break writes */
      }
    });
  }
}

export const db = new Database();
