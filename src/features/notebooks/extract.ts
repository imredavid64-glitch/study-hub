/**
 * Getting text out of things the user adds: files (txt/md/csv/PDF) and web
 * pages. PDF parsing (pdf.js) is loaded on demand — it is large and most
 * sessions never touch a PDF.
 */
import { normalizeText } from './chunker.js';
import type { SourceKind } from './types.js';

export interface Extracted {
  title: string;
  kind: SourceKind;
  origin?: string;
  text: string;
  pageStarts?: number[];
}

export const MAX_TEXT_BYTES = 5 * 1024 * 1024;
export const MAX_PDF_BYTES = 30 * 1024 * 1024;
export const MAX_SOURCE_CHARS = 1_500_000;

const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|log|rtf)$/i;

export class ExtractError extends Error {}

function titleFromFile(name: string): string {
  return name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || name;
}

function finish(e: Extracted): Extracted {
  const text = normalizeText(e.text).slice(0, MAX_SOURCE_CHARS);
  if (text.length < 20) throw new ExtractError('No readable text found. Scanned PDFs and images are not supported yet.');
  return { ...e, text };
}

export function fromPastedText(text: string, title?: string): Extracted {
  const t = normalizeText(text);
  const first = t.split('\n').find(l => l.trim()) ?? '';
  return finish({ title: title?.trim() || first.slice(0, 60) || 'Pasted text', kind: 'text', text: t });
}

/** One page of pdf.js text items → readable text (line breaks kept, hyphenated line-wraps rejoined). */
export function pageTextFromItems(items: Array<{ str?: string; hasEOL?: boolean }>): string {
  let out = '';
  for (const it of items) {
    if (typeof it.str !== 'string') continue;
    out += it.str;
    out += it.hasEOL ? '\n' : '';
  }
  return out.replace(/(\w)-\n(?=[a-z])/g, '$1').replace(/[ \t]*\n[ \t]*/g, '\n');
}

/** Join per-page text, returning the offset where each page starts. */
export function joinPages(pages: string[]): { text: string; pageStarts: number[] } {
  const pageStarts: number[] = [];
  let text = '';
  for (const p of pages) {
    pageStarts.push(text.length);
    text += p.trim() + '\n\n';
  }
  return { text, pageStarts };
}

async function fromPdf(file: File): Promise<Extracted> {
  if (file.size > MAX_PDF_BYTES) throw new ExtractError('That PDF is larger than 30 MB.');
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  try {
    const pages: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      pages.push(pageTextFromItems(content.items as Array<{ str?: string; hasEOL?: boolean }>));
      page.cleanup();
    }
    const { text, pageStarts } = joinPages(pages);
    return finish({ title: titleFromFile(file.name), kind: 'pdf', origin: file.name, text, pageStarts });
  } finally {
    void task.destroy();
  }
}

export async function fromFile(file: File): Promise<Extracted> {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return fromPdf(file);
  if (file.type.startsWith('text/') || TEXT_EXT.test(file.name) || file.type === 'application/json') {
    if (file.size > MAX_TEXT_BYTES) throw new ExtractError('That file is larger than 5 MB.');
    return finish({ title: titleFromFile(file.name), kind: 'file', origin: file.name, text: await file.text() });
  }
  throw new ExtractError(`"${file.name}" is not a supported type. Use PDF, TXT, MD or CSV, or paste the text.`);
}

export async function fromUrl(url: string, signal?: AbortSignal): Promise<Extracted> {
  let res: Response;
  try {
    res = await fetch('/api/fetch-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
      signal,
    });
  } catch {
    throw new ExtractError('Could not reach the web-page reader (offline, or not set up on this deployment).');
  }
  const data = (await res.json().catch(() => null)) as { error?: string; title?: string; text?: string; url?: string } | null;
  if (!res.ok || !data?.text) {
    const hint = res.status === 404 ? 'Fetching web pages needs the hosted app or `npm run dev:api`.' : data?.error || `The reader returned ${res.status}.`;
    throw new ExtractError(hint);
  }
  return finish({ title: data.title || url, kind: 'url', origin: data.url || url, text: data.text });
}
