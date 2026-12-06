/** A single notebook: sources panel on the left, grounded chat on the right. */
import { router } from '../../core/router.js';
import { state } from '../../core/state.js';
import { esc, uid } from '../../core/util.js';
import { confirmDialog, emptyState, html, icons, openDialog, toastError, toastInfo, toastSuccess } from '../../ui/kit.js';
import { NoSourcesError, askNotebook } from './engine.js';
import { ExtractError, fromFile, fromPastedText, fromUrl, type Extracted } from './extract.js';
import { renderAnswerHtml, stripCitations, toCitation } from './grounding.js';
import { locateSelection, sliceChunks } from './cards.js';
import { chats, notebooks, sources } from './store.js';
import { buildStudySetFromNotebook } from './studyOutput.js';
import { syncNotebookToON, ask as askOpenNotebook, isConfigured as isONConfigured, isReachable as isONReachable } from './openNotebookAdapter.js';
import type { ContentType } from '../../core/library.js';
import type { ChatTurn, Chunk, Citation, Notebook, Passage, Source } from './types.js';

const INPUT =
  'w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]';

const KIND_ICON: Record<Source['kind'], string> = { text: 'clipboard-paste', file: 'file-text', pdf: 'file-text', url: 'globe' };

const STARTERS = ['Summarize the key points', 'List the key terms and their definitions', 'What are the main ideas?'];

function describe(s: Source): string {
  const bits = [`${Math.max(1, Math.round(s.text.length / 1000))}k chars`];
  if (s.pageStarts?.length) bits.unshift(`${s.pageStarts.length} page${s.pageStarts.length === 1 ? '' : 's'}`);
  return bits.join(' · ');
}

interface NbCtx {
  notebookId: string;
  notebookTitle: string;
}

/** Open the flashcard dialog (loaded on demand) for some chunks of a source. */
function makeCards(ctx: NbCtx, source: Source, chunks: Chunk[], scopeLabel: string): void {
  if (!chunks.length) {
    toastError('There is no text to make cards from.');
    return;
  }
  void import('./cardsDialog.js').then(m =>
    m.openCardsDialog({ ...ctx, scopeLabel, chunks, defaultTitle: `${source.title} flashcards` }),
  );
}

/** Show a cited passage in context, highlighted inside its source. */
function showPassage(c: Citation, source: Source | undefined, ctx: NbCtx): void {
  const d = openDialog(c.sourceTitle, { wide: true });
  const where = c.page ? ` · page ${c.page}` : '';
  let body: string;
  if (source && source.text.slice(c.start, c.end) === c.quote) {
    const pad = 500;
    const before = source.text.slice(Math.max(0, c.start - pad), c.start);
    const after = source.text.slice(c.end, c.end + pad);
    body = `${c.start > pad ? '… ' : ''}${esc(before)}<mark class="bg-[var(--color-accent-soft)] text-[var(--color-text)] rounded px-0.5">${esc(c.quote)}</mark>${esc(after)}${source.text.length > c.end + pad ? ' …' : ''}`;
  } else {
    body = `<mark class="bg-[var(--color-accent-soft)] text-[var(--color-text)] rounded px-0.5">${esc(c.quote)}</mark>`;
  }
  d.body.innerHTML = `
    <p class="text-xs text-[var(--color-muted)] mb-3">Passage ${c.n}${esc(where)}${source ? '' : ' · the original source was removed'}</p>
    <div class="text-sm leading-relaxed whitespace-pre-wrap text-[var(--color-text)]">${body}</div>
    ${source ? `<div class="mt-4 flex justify-end"><button type="button" class="btn-secondary btn-sm" data-cards-passage><i data-lucide="layers" class="w-4 h-4"></i>Make flashcards from this passage</button></div>` : ''}`;
  icons();
  d.body.querySelector('[data-cards-passage]')?.addEventListener('click', () => {
    if (!source) return;
    void sources.chunks(source.id).then(all => {
      // The stored chunk (what the citation points at); if it was re-chunked, fall back to the quoted text.
      const chunk = all.find(x => x.id === c.chunkId) ?? { id: c.chunkId, sourceId: c.sourceId, index: 0, start: c.start, end: c.end, text: c.quote, page: c.page };
      makeCards(ctx, source, [chunk], `Passage ${c.n} of ${source.title}`);
    });
  });
}

function showSource(s: Source, ctx: NbCtx): void {
  let stopSelection = (): void => {};
  const d = openDialog(s.title, { wide: true, onClose: () => stopSelection() });
  const limit = 60000;
  d.body.innerHTML = `
    <p class="text-xs text-[var(--color-muted)] mb-3">${esc(describe(s))}${s.origin ? ' · ' + esc(s.origin) : ''}</p>
    <div class="mb-3 flex flex-wrap gap-2">
      <button type="button" class="btn-secondary btn-sm" data-cards-all><i data-lucide="layers" class="w-4 h-4"></i>Make flashcards</button>
      <button type="button" class="btn-secondary btn-sm" data-cards-sel disabled title="Select some text below first"><i data-lucide="text-select" class="w-4 h-4"></i>From selected text</button>
    </div>
    <div class="text-sm leading-relaxed whitespace-pre-wrap text-[var(--color-text)]" data-text>${esc(s.text.slice(0, limit))}${s.text.length > limit ? '\n\n… (preview truncated; the full text is still searchable)' : ''}</div>`;
  icons();
  const textEl = d.body.querySelector<HTMLElement>('[data-text]')!;
  const selBtn = d.body.querySelector<HTMLButtonElement>('[data-cards-sel]')!;

  /** The selected text, if it lies inside the source text box. */
  const selected = (): string => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.anchorNode || !textEl.contains(sel.anchorNode) || !sel.focusNode || !textEl.contains(sel.focusNode)) return '';
    return sel.toString().trim();
  };
  let lastText = '';
  let pressing = false;
  const onSel = (): void => {
    const now = selected();
    if (now) lastText = now;
    else if (!pressing) lastText = ''; // pressing the button can collapse the selection in some browsers; keep it then
    const has = lastText.length >= 3;
    selBtn.disabled = !has;
    selBtn.title = has ? 'Make flashcards from the text you selected' : 'Select some text below first';
  };
  selBtn.addEventListener('pointerdown', () => { pressing = true; });
  document.addEventListener('selectionchange', onSel);
  stopSelection = () => document.removeEventListener('selectionchange', onSel);

  d.body.querySelector('[data-cards-all]')!.addEventListener('click', () => {
    void sources.chunks(s.id).then(all => makeCards(ctx, s, all, s.title));
  });
  selBtn.addEventListener('click', () => {
    pressing = false;
    const text = selected() || lastText;
    const range = text ? locateSelection(s.text, text) : null;
    if (!range) {
      toastError('Could not find that selection in the source. Try selecting a whole sentence or paragraph.');
      return;
    }
    void sources.chunks(s.id).then(all => {
      const parts = sliceChunks(all, s.text, range.start, range.end);
      makeCards(ctx, s, parts, `Selected passage from ${s.title}`);
    });
  });
}

export function notebookView(notebookId: string): HTMLElement {
  const root = html(`<div class="space-y-4" data-nb></div>`);
  let nb: Notebook | undefined;
  let srcList: Source[] = [];
  let turns: ChatTurn[] = [];
  let busy: AbortController | null = null;
  /** Passages for the answer currently streaming, so its provisional [n] chips work. */
  let pendingPassages: Passage[] = [];

  // ------------------------------------------------------------------ layout
  function shell(): void {
    root.innerHTML = `
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" class="btn-ghost btn-sm" data-back><i data-lucide="arrow-left" class="w-4 h-4"></i>Notebooks</button>
        <h1 class="text-xl font-semibold text-[var(--color-text)] truncate flex-1 min-w-0" data-title></h1>
        <button type="button" class="btn-ghost btn-sm" data-rename><i data-lucide="pencil" class="w-4 h-4"></i>Rename</button>
        <button type="button" class="btn-ghost btn-sm" data-clear><i data-lucide="eraser" class="w-4 h-4"></i>Clear chat</button>
        <button type="button" class="btn-secondary btn-sm" data-audio><i data-lucide="headphones" class="w-4 h-4"></i>Audio overview</button>
        <button type="button" class="btn-primary btn-sm" data-create-set><i data-lucide="book-open" class="w-4 h-4"></i>Create StudySet</button>
        <button type="button" class="btn-secondary btn-sm hidden" data-sync-on><i data-lucide="cloud-upload" class="w-4 h-4"></i>Sync to Open Notebook</button>
      </div>
      <div class="flex flex-col lg:flex-row gap-4 items-stretch">
        <aside class="card p-4 lg:w-80 lg:shrink-0 flex flex-col gap-3" aria-label="Sources">
          <div class="flex items-center justify-between">
            <h2 class="font-semibold text-[var(--color-text)]">Sources <span class="text-[var(--color-muted)] font-normal" data-count></span></h2>
          </div>
          <div class="flex flex-wrap gap-2">
            <button type="button" class="btn-secondary btn-sm" data-add="paste"><i data-lucide="clipboard-paste" class="w-4 h-4"></i>Paste</button>
            <button type="button" class="btn-secondary btn-sm" data-add="file"><i data-lucide="file-up" class="w-4 h-4"></i>File / PDF</button>
            <button type="button" class="btn-secondary btn-sm" data-add="url"><i data-lucide="link" class="w-4 h-4"></i>Web page</button>
            <input type="file" class="hidden" data-file multiple accept=".pdf,.txt,.md,.markdown,.csv,.tsv,text/plain,text/markdown,application/pdf" />
          </div>
          <p class="text-xs text-[var(--color-muted)] hidden" data-busy role="status"></p>
          <ul class="space-y-2 max-h-64 lg:max-h-[60vh] overflow-y-auto" data-sources></ul>
        </aside>
        <section class="card flex-1 min-w-0 flex flex-col" aria-label="Chat">
          <div class="flex-1 overflow-y-auto p-4 space-y-4 min-h-[18rem] max-h-[60vh] lg:max-h-[68vh]" data-messages aria-live="polite"></div>
          <form class="border-t border-[var(--color-border)] p-3 flex items-end gap-2" data-form>
            <div class="flex items-center gap-2 w-full">
              <label class="flex items-center gap-1.5 text-sm text-[var(--color-muted)] cursor-pointer" title="Use self-hosted Open Notebook for answers">
                <input type="checkbox" class="rounded border-[var(--color-border)]" data-use-on />
                <i data-lucide="cloud" class="w-3.5 h-3.5"></i> Open Notebook
              </label>
              <textarea rows="1" class="${INPUT} resize-none max-h-40 flex-1" data-input placeholder="Ask about your sources…" aria-label="Question"></textarea>
              <button type="submit" class="btn-primary" data-send aria-label="Send"><i data-lucide="send" class="w-4 h-4"></i></button>
              <button type="button" class="btn-secondary hidden" data-stop aria-label="Stop"><i data-lucide="square" class="w-4 h-4"></i></button>
            </div>
          </form>
        </section>
      </div>`;
    icons();
    updateSyncButton();
  }

  const q = <T extends HTMLElement>(sel: string): T => root.querySelector<T>(sel)!;

  // ----------------------------------------------------------------- sources
  function renderSources(): void {
    q('[data-count]').textContent = srcList.length ? `(${srcList.length})` : '';
    const ul = q<HTMLUListElement>('[data-sources]');
    if (!srcList.length) {
      ul.innerHTML = `<li class="text-sm text-[var(--color-muted)]">Nothing here yet. Paste text, upload a PDF or text file, or add a web page.</li>`;
      return;
    }
    ul.innerHTML = srcList
      .map(
        s => `
      <li class="flex items-start gap-2 p-2 rounded-lg border border-[var(--color-border)] ${s.enabled ? '' : 'opacity-60'}" data-src="${esc(s.id)}">
        <input type="checkbox" class="mt-1" data-toggle="${esc(s.id)}" ${s.enabled ? 'checked' : ''} aria-label="Use ${esc(s.title)} in answers" />
        <i data-lucide="${KIND_ICON[s.kind]}" class="w-4 h-4 mt-0.5 shrink-0 text-[var(--color-muted)]"></i>
        <button type="button" class="flex-1 min-w-0 text-left" data-view="${esc(s.id)}">
          <div class="text-sm font-medium text-[var(--color-text)] truncate">${esc(s.title)}</div>
          <div class="text-xs text-[var(--color-muted)]">${esc(describe(s))}</div>
        </button>
        <button type="button" class="p-1 rounded text-[var(--color-muted)] hover:bg-[var(--color-border)]" data-cards="${esc(s.id)}" aria-label="Make flashcards from ${esc(s.title)}" title="Make flashcards"><i data-lucide="layers" class="w-4 h-4"></i></button>
        <button type="button" class="p-1 rounded text-[var(--color-muted)] hover:bg-[var(--color-border)]" data-remove="${esc(s.id)}" aria-label="Remove ${esc(s.title)}"><i data-lucide="x" class="w-4 h-4"></i></button>
      </li>`,
      )
      .join('');
    icons();
  }

  async function reloadSources(): Promise<void> {
    srcList = await sources.list(notebookId);
    renderSources();
    updateSyncButton();
    renderMessages();
  }

  function setBusyText(text: string): void {
    const el = q('[data-busy]');
    el.textContent = text;
    el.classList.toggle('hidden', !text);
  }

  function updateSyncButton(): void {
    const btn = q<HTMLButtonElement>('[data-sync-on]');
    const hasSources = srcList.length > 0;
    btn.classList.toggle('hidden', !hasSources);
  }

  async function addExtracted(job: () => Promise<Extracted>, label: string): Promise<void> {
    setBusyText(label);
    try {
      const ex = await job();
      await sources.add(notebookId, ex);
      toastSuccess(`Added "${ex.title}"`);
    } catch (e) {
      toastError(e instanceof ExtractError || e instanceof Error ? e.message : 'Could not add that source');
    } finally {
      setBusyText('');
    }
    await reloadSources();
  }

  function pasteDialog(): void {
    const d = openDialog('Paste text', { wide: true });
    d.body.innerHTML = `
      <form class="space-y-3" data-form>
        <label class="block text-sm text-[var(--color-text)]">Title (optional)
          <input type="text" name="title" maxlength="100" class="mt-1 ${INPUT}" />
        </label>
        <label class="block text-sm text-[var(--color-text)]">Text
          <textarea name="text" rows="12" required class="mt-1 ${INPUT}" placeholder="Paste lecture notes, an article, a chapter…"></textarea>
        </label>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn-secondary" data-cancel>Cancel</button>
          <button type="submit" class="btn-primary">Add source</button>
        </div>
      </form>`;
    d.body.querySelector('[data-cancel]')!.addEventListener('click', d.close);
    d.body.querySelector<HTMLFormElement>('[data-form]')!.addEventListener('submit', e => {
      e.preventDefault();
      const f = new FormData(e.currentTarget as HTMLFormElement);
      d.close();
      void addExtracted(async () => fromPastedText(String(f.get('text')), String(f.get('title'))), 'Adding text…');
    });
    // Close dialog on backdrop click
    d.el.addEventListener('click', e => { if (e.target === d.el) d.close(); });
  }

  function urlDialog(): void {
    const d = openDialog('Add a web page');
    d.body.innerHTML = `
      <form class="space-y-3" data-form>
        <label class="block text-sm text-[var(--color-text)]">Page address
          <input type="url" name="url" required placeholder="https://…" class="mt-1 ${INPUT}" />
        </label>
        <p class="text-xs text-[var(--color-muted)]">The page text is fetched by the Study Hub server and stored in this notebook on your device. Pages that need a login are not supported.</p>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn-secondary" data-cancel>Cancel</button>
          <button type="submit" class="btn-primary">Add page</button>
        </div>
      </form>`;
    d.body.querySelector('[data-cancel]')!.addEventListener('click', d.close);
    d.body.querySelector<HTMLFormElement>('[data-form]')!.addEventListener('submit', e => {
      e.preventDefault();
      const url = String(new FormData(e.currentTarget as HTMLFormElement).get('url')).trim();
      d.close();
      void addExtracted(() => fromUrl(url), 'Fetching page…');
    });
    d.el.addEventListener('click', e => { if (e.target === d.el) d.close(); });
  }

  // ------------------------------------------------------------------- chat
  function citeListHtml(cites: Citation[]): string {
    if (!cites.length) return '';
    return `<div class="mt-3 flex flex-wrap gap-2" data-cites>${cites
      .map(
        c =>
          `<button type="button" class="badge hover:bg-[var(--color-accent-soft)]" data-cite="${c.n}"><span class="font-semibold text-[var(--color-accent)]">${c.n}</span> ${esc(c.sourceTitle.slice(0, 40))}${c.page ? ` · p.${c.page}` : ''}</button>`,
      )
      .join('')}</div>`;
  }

  function turnHtml(t: ChatTurn): string {
    if (t.role === 'user') {
      return `<div class="flex justify-end" data-turn="${esc(t.id)}"><div class="max-w-[85%] rounded-2xl rounded-br-sm px-4 py-2 bg-[var(--color-accent)] text-white text-sm whitespace-pre-wrap">${esc(t.content)}</div></div>`;
    }
    const cites = t.citations ?? [];
    const valid = new Set(cites.map(c => c.n));
    const uncited = !t.retrievalOnly && !cites.length && t.content !== '' && !t.content.startsWith("I couldn't find");
    return `
      <div class="flex" data-turn="${esc(t.id)}">
        <div class="max-w-[95%] min-w-0 rounded-2xl rounded-bl-sm px-4 py-3 border border-[var(--color-border)] bg-[var(--color-panel)] text-sm text-[var(--color-text)] space-y-2">
          <div class="space-y-2 break-words" data-answer>${renderAnswerHtml(t.content, valid)}</div>
          ${
            t.retrievalOnly
              ? `<ul class="space-y-2">${cites
                  .map(
                    c => `<li class="p-2 rounded-lg bg-[var(--color-card)] border border-[var(--color-border)]"><button type="button" class="text-xs font-semibold text-[var(--color-accent)] hover:underline" data-cite="${c.n}">${esc(c.sourceTitle)}${c.page ? ` · p.${c.page}` : ''}</button><p class="text-xs text-[var(--color-muted)] mt-1">${esc(c.quote.slice(0, 280))}${c.quote.length > 280 ? '…' : ''}</p></li>`,
                  )
                  .join('')}</ul>`
              : citeListHtml(cites)
          }
          ${uncited ? '<p class="text-xs text-[var(--color-muted)]">No source passages were cited for this answer. Treat it with caution.</p>' : ''}
          ${t.content ? `<div class="flex gap-1 pt-1"><button type="button" class="btn-ghost btn-sm" data-copy="${esc(t.id)}"><i data-lucide="copy" class="w-3.5 h-3.5"></i>Copy</button><button type="button" class="btn-ghost btn-sm" data-save="${esc(t.id)}"><i data-lucide="sticky-note" class="w-3.5 h-3.5"></i>Save to notes</button></div>` : ''}
        </div>
      </div>`;
  }

  function renderMessages(): void {
    const box = q('[data-messages]');
    if (!turns.length) {
      const enabled = srcList.filter(s => s.enabled).length;
      box.innerHTML = enabled
        ? `${emptyState('message-square-text', 'Ask your sources anything', 'Answers use only the sources switched on in the panel and cite the passages they came from.')}
           <div class="flex flex-wrap justify-center gap-2 mt-3">${STARTERS.map(s => `<button type="button" class="badge hover:bg-[var(--color-accent-soft)]" data-starter="${esc(s)}">${esc(s)}</button>`).join('')}</div>`
        : emptyState('notebook-pen', 'Start by adding a source', 'Paste text, upload a PDF, or add a web page. Then ask questions and get cited answers.');
      icons();
      return;
    }
    box.innerHTML = turns.map(turnHtml).join('');
    icons();
    box.scrollTop = box.scrollHeight;
  }

  function nearBottom(el: HTMLElement): boolean {
    return el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  function setBusy(on: boolean): void {
    q('[data-send]').classList.toggle('hidden', on);
    q('[data-stop]').classList.toggle('hidden', !on);
    q<HTMLTextAreaElement>('[data-input]').disabled = on;
  }

  async function ask(question: string): Promise<void> {
    if (busy) return;
    const useON = q<HTMLInputElement>('[data-use-on]')?.checked ?? false;
    const userTurn: ChatTurn = { id: uid('t'), role: 'user', content: question, createdAt: Date.now() };
    const history = turns.map(t => ({ role: t.role, content: t.content }));
    turns.push(userTurn);

    const box = q('[data-messages]');
    renderMessages();
    const pending = html(`<div class="flex" data-pending><div class="max-w-[95%] min-w-0 rounded-2xl rounded-bl-sm px-4 py-3 border border-[var(--color-border)] bg-[var(--color-panel)] text-sm text-[var(--color-text)]"><div class="space-y-2 break-words" data-answer><span class="text-[var(--color-muted)]">${useON ? 'Connecting to Open Notebook…' : 'Searching your sources…'}</span></div></div></div>`);
    box.appendChild(pending);
    box.scrollTop = box.scrollHeight;

    const answerEl = pending.querySelector<HTMLElement>('[data-answer]')!;
    let streamed = '';
    let frame = 0;
    const paint = () => {
      frame = 0;
      const stick = nearBottom(box);
      answerEl.innerHTML = renderAnswerHtml(streamed, new Set(pendingPassages.map(p => p.n)));
      if (stick) box.scrollTop = box.scrollHeight;
    };

    busy = new AbortController();
    pendingPassages = [];
    setBusy(true);
    try {
      let res: { text: string; citations: Citation[]; retrievalOnly?: boolean; notice?: string };
      if (useON) {
        const configured = await isONConfigured();
        if (!configured) throw new Error('Open Notebook not configured. Set URL and API key in Settings → AI.');
        const reachable = await isONReachable();
        if (!reachable) throw new Error('Could not reach Open Notebook. Check the URL and that the server is running.');

        if (!nb?.remoteId) throw new Error('Sync this notebook to Open Notebook first, then ask it there.');
        const onRes = await askOpenNotebook(nb.remoteId, question, {
          signal: busy.signal,
          onToken: d => {
            streamed += d;
            if (!frame) frame = requestAnimationFrame(paint);
          },
        });
        res = {
          text: onRes.answer,
          citations: [],
          retrievalOnly: false,
        };
      } else {
        const localRes = await askNotebook(notebookId, question, {
          history,
          signal: busy.signal,
          onPassages: p => (pendingPassages = p),
          onToken: d => {
            streamed += d;
            if (!frame) frame = requestAnimationFrame(paint);
          },
        });
        res = localRes;
      }
      turns.push({
        id: uid('t'),
        role: 'assistant',
        content: res.text,
        citations: res.citations,
        retrievalOnly: res.retrievalOnly || undefined,
        createdAt: Date.now(),
      });
      if (res.notice) toastInfo(res.notice);
    } catch (e) {
      if (frame) cancelAnimationFrame(frame);
      if (e instanceof DOMException && e.name === 'AbortError') {
        if (streamed.trim()) {
          turns.push({ id: uid('t'), role: 'assistant', content: stripCitations(streamed) + ' …(stopped)', createdAt: Date.now() });
        }
      } else if (e instanceof NoSourcesError) {
        turns.pop();
        toastError(e.message);
      } else {
        turns.pop();
        toastError(e instanceof Error ? e.message : 'Something went wrong');
      }
    } finally {
      busy = null;
      pendingPassages = [];
      setBusy(false);
    }
    await chats.save({ notebookId, turns });
    await notebooks.touch(notebookId);
    renderMessages();
    q<HTMLTextAreaElement>('[data-input]').focus();
  }

  function saveToNote(turn: ChatTurn): void {
    const i = turns.indexOf(turn);
    const question = [...turns.slice(0, i)].reverse().find(t => t.role === 'user')?.content ?? 'Notebook answer';
    const footer = turn.citations?.length
      ? '\n\nSources:\n' + turn.citations.map(c => `[${c.n}] ${c.sourceTitle}${c.page ? `, p.${c.page}` : ''}`).join('\n')
      : '';
    state.addNote({
      title: question.slice(0, 80),
      subject: nb?.title ?? 'Notebook',
      style: 'freeform',
      content: { freeform: turn.content + footer },
      tags: ['notebook'],
      images: [],
      isFavorite: false,
    });
    toastSuccess('Saved to Notes');
  }

  function openCitation(n: number, turn?: ChatTurn): void {
    const c = turn?.citations?.find(x => x.n === n) ?? (() => {
      const p = pendingPassages.find(x => x.n === n);
      return p ? toCitation(p, n) : undefined;
    })();
    if (!c) return;
    void sources.get(c.sourceId).then(s => showPassage(c, s, { notebookId, notebookTitle: nb?.title ?? 'Notebook' }));
  }

  // ------------------------------------------------------------------ events
  root.addEventListener('click', async e => {
    const el = e.target as HTMLElement;
    if (el.closest('[data-back]')) return router.navigate('notebooks');
    if (el.closest('[data-rename]')) return renameDialog();
    if (el.closest('[data-clear]')) {
      if (!turns.length) return;
      if (await confirmDialog('Clear this notebook’s chat history? Sources are kept.', 'Clear')) {
        turns = [];
        await chats.clear(notebookId);
        renderMessages();
      }
      return;
    }
    const add = el.closest<HTMLElement>('[data-add]');
    if (add) {
      if (add.dataset.add === 'paste') pasteDialog();
      else if (add.dataset.add === 'url') urlDialog();
      else q<HTMLInputElement>('[data-file]').click();
      return;
    }
    const view = el.closest<HTMLElement>('[data-view]');
    if (view) {
      const s = srcList.find(x => x.id === view.dataset.view);
      if (s) showSource(s, { notebookId, notebookTitle: nb?.title ?? 'Notebook' });
      return;
    }
    const cards = el.closest<HTMLElement>('[data-cards]');
    if (cards) {
      const s = srcList.find(x => x.id === cards.dataset.cards);
      if (s) void sources.chunks(s.id).then(all => makeCards({ notebookId, notebookTitle: nb?.title ?? 'Notebook' }, s, all, s.title));
      return;
    }
    const rm = el.closest<HTMLElement>('[data-remove]');
    if (rm) {
      const s = srcList.find(x => x.id === rm.dataset.remove);
      if (s && (await confirmDialog(`Remove "${s.title}" from this notebook?`, 'Remove'))) {
        await sources.remove(s.id);
        await reloadSources();
      }
      return;
    }
    const starter = el.closest<HTMLElement>('[data-starter]');
    if (starter) return void ask(starter.dataset.starter!);
    const cite = el.closest<HTMLElement>('[data-cite]');
    if (cite) {
      const turnId = cite.closest<HTMLElement>('[data-turn]')?.dataset.turn;
      return openCitation(+cite.dataset.cite!, turns.find(t => t.id === turnId));
    }
    const copy = el.closest<HTMLElement>('[data-copy]');
    if (copy) {
      const t = turns.find(x => x.id === copy.dataset.copy);
      if (t) {
        try {
          await navigator.clipboard.writeText(t.content);
          toastSuccess('Copied');
        } catch {
          toastError('Could not copy');
        }
      }
      return;
    }
    const save = el.closest<HTMLElement>('[data-save]');
    if (save) {
      const t = turns.find(x => x.id === save.dataset.save);
      if (t) saveToNote(t);
    }
    if (el.closest('[data-audio]')) return void import('./audioDialog.js').then(m => m.openAudioOverview(notebookId, nb?.title ?? 'this notebook'));
    if (el.closest('[data-create-set]')) return createStudySetDialog();
    if (el.closest('[data-sync-on]')) return syncToOpenNotebook();
  });

  root.addEventListener('change', async e => {
    const el = e.target as HTMLInputElement;
    if (el.dataset.file !== undefined && el.files?.length) {
      const files = [...el.files];
      el.value = '';
      for (const f of files) await addExtracted(() => fromFile(f), `Reading ${f.name}…`);
      return;
    }
    if (el.dataset.toggle) {
      await sources.setEnabled(el.dataset.toggle, el.checked);
      await reloadSources();
    }
  });

  function renameDialog(): void {
    const d = openDialog('Rename notebook');
    d.body.innerHTML = `
      <form class="space-y-4" data-form>
        <input type="text" name="title" maxlength="80" required value="${esc(nb?.title ?? '')}" aria-label="Notebook name" class="${INPUT}" />
        <div class="flex justify-end gap-2"><button type="button" class="btn-secondary" data-cancel>Cancel</button><button type="submit" class="btn-primary">Save</button></div>
      </form>`;
    d.body.querySelector('[data-cancel]')!.addEventListener('click', d.close);
    d.body.querySelector<HTMLFormElement>('[data-form]')!.addEventListener('submit', async e => {
      e.preventDefault();
      await notebooks.rename(notebookId, String(new FormData(e.currentTarget as HTMLFormElement).get('title')));
      nb = await notebooks.get(notebookId);
      q('[data-title]').textContent = nb?.title ?? '';
      d.close();
    });
    d.el.addEventListener('click', e => { if (e.target === d.el) d.close(); });
  }

  async function syncToOpenNotebook(): Promise<void> {
    const configured = await isONConfigured();
    if (!configured) {
      toastError('Open Notebook not configured. Set URL and API key in Settings → AI.');
      return;
    }
    const reachable = await isONReachable();
    if (!reachable) {
      toastError('Could not reach Open Notebook. Check the URL and that the server is running.');
      return;
    }

    const d = openDialog('Sync to Open Notebook', { wide: true });
    d.body.innerHTML = `
      <div class="space-y-4">
        <p class="text-sm text-[var(--color-muted)]">This will ${nb?.remoteId ? 'upload sources that are not on' : 'create a notebook on'} your Open Notebook server${nb?.remoteId ? ' yet' : ''}.</p>
        <p class="text-sm text-[var(--color-muted)]">${srcList.filter(s => s.enabled).length} source(s) will be synced.</p>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn-secondary" data-cancel>Cancel</button>
          <button type="button" class="btn-primary" data-confirm><i data-lucide="cloud-upload" class="w-4 h-4"></i> Sync Now</button>
        </div>
      </div>`;
    icons();
    d.body.querySelector('[data-cancel]')!.addEventListener('click', d.close);
    const confirmBtn = d.body.querySelector('[data-confirm]') as HTMLButtonElement;
    confirmBtn.addEventListener('click', async () => {
      confirmBtn.disabled = true;
      confirmBtn.innerHTML = '<i data-lucide="loader" class="w-4 h-4 animate-spin"></i> Syncing…';
      icons();
      try {
        const enabledSources = srcList.filter(s => s.enabled);
        const { remoteId, added } = await syncNotebookToON(nb!, enabledSources);
        await notebooks.setRemoteId(notebookId, remoteId);
        nb = await notebooks.get(notebookId);
        d.close();
        toastSuccess(added ? `Synced ${added} new source${added === 1 ? '' : 's'} to Open Notebook.` : 'Open Notebook is already up to date.');
      } catch (err) {
        toastError(err instanceof Error ? err.message : 'Sync failed');
        confirmBtn.disabled = false;
        confirmBtn.innerHTML = '<i data-lucide="cloud-upload" class="w-4 h-4"></i> Sync Now';
        icons();
      }
    });
  }

  function createStudySetDialog(): void {
    const d = openDialog('Create StudySet from this notebook', { wide: true });
    const types: ContentType[] = ['facts', 'science', 'vocab', 'history', 'custom'];
    d.body.innerHTML = `
      <form class="space-y-4" data-form>
        <label class="block text-sm text-[var(--color-text)]">Title
          <input type="text" name="title" maxlength="80" required value="${esc(nb?.title ?? '')}" class="mt-1 ${INPUT}" />
        </label>
        <label class="block text-sm text-[var(--color-text)]">Subject (optional)
          <input type="text" name="subject" maxlength="60" placeholder="e.g. Biology" class="mt-1 ${INPUT}" />
        </label>
        <label class="block text-sm text-[var(--color-text)]">Type
          <select name="type" class="mt-1 ${INPUT}">${types.map(t => `<option value="${t}">${t.charAt(0).toUpperCase() + t.slice(1)}</option>`).join('')}</select>
        </label>
        <label class="block text-sm text-[var(--color-text)]">How many items (3–40)
          <input type="number" name="count" min="3" max="40" value="15" class="mt-1 ${INPUT}" />
        </label>
        <label class="block text-sm text-[var(--color-text)]">Extra instructions (optional)
          <textarea name="notes" rows="3" placeholder="e.g. Focus on definitions, or make it suitable for a high school exam" class="mt-1 ${INPUT}"></textarea>
        </label>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn-secondary" data-cancel>Cancel</button>
          <button type="submit" class="btn-primary"><i data-lucide="book-open" class="w-4 h-4"></i> Generate</button>
        </div>
      </form>`;
    icons();
    d.body.querySelector('[data-cancel]')!.addEventListener('click', d.close);
    const form = d.body.querySelector<HTMLFormElement>('[data-form]')!;
    const submitBtn = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
    d.el.addEventListener('click', e => { if (e.target === d.el) d.close(); });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const f = new FormData(form);
      const title = String(f.get('title')).trim();
      const subject = String(f.get('subject')).trim();
      const type = String(f.get('type')) as ContentType;
      const count = Math.min(Math.max(+String(f.get('count') ?? 15), 3), 40);
      const notes = String(f.get('notes')).trim() || undefined;
      submitBtn.disabled = true;
      submitBtn.innerHTML = '<i data-lucide="loader" class="w-4 h-4 animate-spin"></i> Generating…';
      icons();
      try {
        const res = await buildStudySetFromNotebook({ notebookId, title, subject, type, count, notes });
        d.close();
        toastSuccess(`Created StudySet with ${res.itemsAdded} items.`);
        router.navigate('library');
      } catch (err) {
        toastError(err instanceof Error ? err.message : 'Could not create the set.');
        submitBtn.disabled = false;
        submitBtn.innerHTML = '<i data-lucide="book-open" class="w-4 h-4"></i> Generate';
        icons();
      }
    });
  }

  root.addEventListener('submit', e => {
    e.preventDefault();
    const input = q<HTMLTextAreaElement>('[data-input]');
    const question = input.value.trim();
    if (!question) return;
    input.value = '';
    input.style.height = '';
    void ask(question);
  });

  root.addEventListener('keydown', e => {
    const el = e.target as HTMLElement;
    if (el.matches('[data-input]') && e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      q<HTMLFormElement>('[data-form]').requestSubmit();
    }
  });

  root.addEventListener('input', e => {
    const el = e.target as HTMLTextAreaElement;
    if (el.matches('[data-input]')) {
      el.style.height = 'auto';
      el.style.height = Math.min(el.scrollHeight, 160) + 'px';
    }
  });

  root.addEventListener('click', e => {
    if ((e.target as HTMLElement).closest('[data-stop]')) busy?.abort();
  });

  // -------------------------------------------------------------------- init
  void (async () => {
    nb = await notebooks.get(notebookId);
    if (!nb) {
      root.innerHTML = emptyState('notebook-pen', 'Notebook not found', 'It may have been deleted.', '<button type="button" class="btn-primary" data-back>Back to notebooks</button>');
      root.querySelector('[data-back]')?.addEventListener('click', () => router.navigate('notebooks'));
      icons();
      return;
    }
    shell();
    q('[data-title]').textContent = nb.title;
    turns = (await chats.get(notebookId)).turns;
    srcList = await sources.list(notebookId);
    renderSources();
    renderMessages();
  })();

  return root;
}
