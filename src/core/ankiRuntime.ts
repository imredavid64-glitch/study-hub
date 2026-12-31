/**
 * Browser glue for core/anki.ts: loads the sql.js wasm from a bundler-emitted URL (the bare
 * `sql-wasm.wasm` default only resolves in Node) and wraps import/export for the UI.
 * Everything here is dynamically imported so sql.js + fflate stay out of the main bundle.
 */
import type { StudySet } from './library.js';
import type { AnkiImportResult, AnkiExportResult } from './anki.js';

let sqlPromise: Promise<import('sql.js').SqlJsStatic> | null = null;

async function loadSql(): Promise<import('sql.js').SqlJsStatic> {
  if (!sqlPromise) {
    sqlPromise = (async () => {
      const [{ default: initSqlJs }, { default: wasmUrl }] = await Promise.all([
        import('sql.js'),
        import('sql.js/dist/sql-wasm.wasm?url'),
      ]);
      return initSqlJs({ locateFile: () => wasmUrl });
    })();
    // Let a failed load (offline, blocked wasm) be retried instead of caching the rejection.
    sqlPromise.catch(() => { sqlPromise = null; });
  }
  return sqlPromise;
}

export async function importApkgFile(file: File): Promise<AnkiImportResult> {
  const [{ parseApkg }, sql] = await Promise.all([import('./anki.js'), loadSql()]);
  return parseApkg(new Uint8Array(await file.arrayBuffer()), { sql });
}

export async function exportApkgSet(set: StudySet): Promise<AnkiExportResult> {
  const [{ exportApkg }, sql] = await Promise.all([import('./anki.js'), loadSql()]);
  return exportApkg(set, { sql });
}
