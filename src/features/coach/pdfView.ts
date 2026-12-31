/** AI PDF Coach: load a PDF (pdf.js, shared with Notebooks), then summarise, quiz yourself or ask questions. */
import { esc } from '../../core/util.js';
import { html, icons, toastError, toastInfo } from '../../ui/kit.js';
import { ExtractError, MAX_PDF_BYTES, fromFile } from '../notebooks/extract.js';
import { generateStructured, generateText, type GenMode } from './generate.js';
import { renderMarkdownLite } from './markdown.js';
import {
  PDF_ASK_SYSTEM,
  answerFromPdfHeuristic,
  buildPdfAskPrompt,
  buildPdfQuestionsPrompt,
  buildPdfSummaryPrompt,
  isUsablePdfText,
  parsePdfQuestionsAI,
  parsePdfSummaryAI,
  pdfQuestionsHeuristic,
  summarizePdfHeuristic,
  type PdfSummary,
} from './pdf.js';
import type { PracticeQuestion } from './guide.js';
import { wordCount } from './text.js';
import { FIELD, HINT, LABEL, bulletList, busy, modeBadge, type CoachCtx } from './ui.js';

export function pdfView(ctx: CoachCtx): HTMLElement {
  const root = html(`<div class="grid gap-4 lg:grid-cols-2">
    <div class="space-y-4">
      <div class="card p-4 space-y-3">
        <h2 class="font-semibold text-[var(--color-text)]">PDF coach</h2>
        <label class="${LABEL}">Choose a PDF or text file
          <input type="file" accept="application/pdf,.pdf,.txt,.md" data-file class="${FIELD}" />
        </label>
        <p class="${HINT}" data-status>Files are read on this device. Text-based PDFs only (scanned pages have no text to read).</p>
        <div class="flex flex-wrap gap-2">
          <button type="button" class="btn-primary" data-act="summary" disabled><i data-lucide="list" class="w-4 h-4"></i>Summarise</button>
          <button type="button" class="btn-secondary" data-act="questions" disabled><i data-lucide="help-circle" class="w-4 h-4"></i>Practice questions</button>
        </div>
      </div>
      <form class="card p-4 space-y-3" data-ask>
        <h2 class="font-semibold text-[var(--color-text)]">Ask about the document</h2>
        <label class="${LABEL}">Your question<input name="q" maxlength="300" class="${FIELD}" placeholder="e.g. What causes inflation?" disabled /></label>
        <div class="flex justify-end"><button type="submit" class="btn-primary" disabled><i data-lucide="message-circle" class="w-4 h-4"></i>Ask</button></div>
      </form>
    </div>
    <div class="card p-4" data-output><p class="${HINT}">Load a document to begin. Summaries and answers work offline by quoting the document; AI is used only when it is on and reachable.</p></div>
  </div>`);
  const out = root.querySelector<HTMLElement>('[data-output]')!;
  const status = root.querySelector<HTMLElement>('[data-status]')!;
  const fileInput = root.querySelector<HTMLInputElement>('[data-file]')!;
  const askForm = root.querySelector<HTMLFormElement>('[data-ask]')!;
  let doc: { title: string; text: string } | null = null;
  let controller: AbortController | null = null;

  const signal = (): AbortSignal => {
    controller?.abort();
    controller = new AbortController();
    return controller.signal;
  };
  const setEnabled = (on: boolean): void => {
    root.querySelectorAll<HTMLButtonElement>('[data-act]').forEach(b => (b.disabled = !on));
    askForm.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input,button').forEach(el => (el.disabled = !on));
  };
  const fail = (err: unknown, what: string): void => {
    if (!(err instanceof DOMException && err.name === 'AbortError')) toastError(`Could not ${what}`);
  };

  function summaryHtml(s: PdfSummary, mode: GenMode, note?: string): string {
    return `<div class="space-y-3"><h3 class="font-semibold text-[var(--color-text)]">Summary: ${esc(doc?.title ?? '')}</h3>
      <div>${modeBadge(mode, note)}</div>
      ${bulletList(s.summary)}
      ${s.keyTerms.length ? `<h4 class="text-sm font-semibold text-[var(--color-text)]">Key terms</h4><dl class="space-y-1.5 text-sm">${s.keyTerms.map(t => `<div><dt class="inline font-medium text-[var(--color-text)]">${esc(t.term)}:</dt> <dd class="inline text-[var(--color-muted)]">${esc(t.definition)}</dd></div>`).join('')}</dl>` : ''}
      ${s.topics.length ? `<p class="${HINT}">Main topics: ${esc(s.topics.join(', '))}</p>` : ''}</div>`;
  }

  function questionsHtml(qs: PracticeQuestion[], mode: GenMode, note?: string): string {
    return `<div class="space-y-3"><h3 class="font-semibold text-[var(--color-text)]">Practice questions</h3>
      <div>${modeBadge(mode, note)}</div>
      <ol class="list-decimal pl-5 space-y-2 text-sm">${qs
        .map(q => `<li class="text-[var(--color-text)]">${esc(q.question)}<details class="mt-1"><summary class="cursor-pointer text-[var(--color-accent)]">Show answer</summary><p class="mt-1 text-[var(--color-muted)]">${esc(q.answer)}</p></details></li>`)
        .join('')}</ol></div>`;
  }

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    if (file.size > MAX_PDF_BYTES) return void toastInfo('That file is over 30 MB. Try a smaller one.');
    status.textContent = 'Reading the file...';
    setEnabled(false);
    try {
      const ex = await fromFile(file);
      if (!isUsablePdfText(ex.text)) throw new ExtractError('Not enough readable text in this file to coach on.');
      doc = { title: ex.title, text: ex.text };
      status.textContent = `${ex.title}: ${wordCount(ex.text).toLocaleString()} words loaded.`;
      out.innerHTML = `<p class="${HINT}">Ready. Summarise it, generate practice questions or ask a question.</p>`;
      setEnabled(true);
    } catch (err) {
      doc = null;
      status.textContent = err instanceof ExtractError ? err.message : 'Could not read that file.';
      toastError(status.textContent);
    }
  });

  root.addEventListener('click', async e => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]');
    if (!btn || !doc) return;
    const { title, text } = doc;
    const restore = busy(btn, 'Working...');
    try {
      if (btn.dataset.act === 'summary') {
        const r = await generateStructured<PdfSummary>({
          useAI: ctx.useAI(),
          prompt: buildPdfSummaryPrompt(text, title),
          parse: parsePdfSummaryAI,
          fallback: () => summarizePdfHeuristic(text),
          signal: signal(),
        });
        out.innerHTML = summaryHtml(r.value, r.mode, r.note);
      } else {
        const r = await generateStructured<PracticeQuestion[]>({
          useAI: ctx.useAI(),
          prompt: buildPdfQuestionsPrompt(text, title, 5),
          parse: raw => parsePdfQuestionsAI(raw),
          fallback: () => pdfQuestionsHeuristic(text, 5),
          signal: signal(),
        });
        out.innerHTML = questionsHtml(r.value, r.mode, r.note);
      }
    } catch (err) {
      fail(err, 'generate that');
    } finally {
      restore();
      icons();
    }
  });

  askForm.addEventListener('submit', async e => {
    e.preventDefault();
    const q = String(new FormData(askForm).get('q') ?? '').trim();
    if (!q || !doc) return;
    const { text } = doc;
    const restore = busy(askForm.querySelector<HTMLButtonElement>('button[type="submit"]')!, 'Asking...');
    try {
      const r = await generateText({
        useAI: ctx.useAI(),
        system: PDF_ASK_SYSTEM,
        prompt: buildPdfAskPrompt(text, q),
        fallback: () => answerFromPdfHeuristic(text, q).answer,
        signal: signal(),
      });
      out.innerHTML = `<div class="space-y-2"><h3 class="font-semibold text-[var(--color-text)]">${esc(q)}</h3><div>${modeBadge(r.mode, r.note)}</div><div class="text-sm text-[var(--color-text)]">${renderMarkdownLite(r.value)}</div></div>`;
    } catch (err) {
      fail(err, 'answer that');
    } finally {
      restore();
      icons();
    }
  });

  return root;
}
