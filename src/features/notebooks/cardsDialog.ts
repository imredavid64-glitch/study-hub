/**
 * "Make flashcards" dialog: pick how many / a deck name, generate (AI when available, offline otherwise), edit or
 * delete cards in a preview, then save them as a normal Study Hub set. Logic lives in ./cards.ts.
 */
import { router } from '../../core/router.js';
import { esc } from '../../core/util.js';
import { icons, openDialog, toastError, toastInfo, toastSuccess } from '../../ui/kit.js';
import { DEFAULT_CARDS, MAX_CARDS, clampCount, generateCards, saveCardsAsSet, type DraftCard, type GenerateResult } from './cards.js';
import type { Chunk } from './types.js';

const INPUT =
  'w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]';

const AI_TIMEOUT_MS = 30000;

export interface CardsDialogOptions {
  notebookId: string;
  notebookTitle: string;
  /** What the cards are made from, shown at the top: "Cells notes" or "Selected passage from Cells notes". */
  scopeLabel: string;
  /** The text to make cards from (whole source, selection, or a single passage). Chunk ids are kept as card links. */
  chunks: readonly Chunk[];
  /** Suggested deck name. */
  defaultTitle?: string;
}

const KIND_LABEL: Record<DraftCard['kind'], string> = { definition: 'Definition', heading: 'Topic', cloze: 'Fill in the blank', ai: 'AI' };

export function openCardsDialog(opts: CardsDialogOptions): void {
  const { notebookId, notebookTitle, chunks } = opts;
  const d = openDialog('Make flashcards', { wide: true, onClose: () => abort?.abort() });
  let cards: DraftCard[] = [];
  let mode: GenerateResult['mode'] = 'offline';
  let abort: AbortController | null = null;
  let busy = false;
  const excerpt = new Map(chunks.map(c => [c.id, c.text.replace(/\s+/g, ' ').slice(0, 90)]));
  const chars = chunks.reduce((n, c) => n + c.text.length, 0);

  d.body.innerHTML = `
    <form class="space-y-4" data-cf>
      <p class="text-sm text-[var(--color-muted)]">From: <span class="text-[var(--color-text)] font-medium">${esc(opts.scopeLabel)}</span> <span>(${Math.max(1, Math.round(chars / 1000))}k chars)</span></p>
      <div class="grid gap-3 sm:grid-cols-[1fr_8rem]">
        <label class="block text-sm text-[var(--color-text)]">Deck name
          <input type="text" name="title" maxlength="80" class="mt-1 ${INPUT}" value="${esc(opts.defaultTitle ?? `${notebookTitle} flashcards`)}" />
        </label>
        <label class="block text-sm text-[var(--color-text)]">How many (1-${MAX_CARDS})
          <input type="number" name="count" min="1" max="${MAX_CARDS}" value="${DEFAULT_CARDS}" inputmode="numeric" class="mt-1 ${INPUT}" />
        </label>
      </div>
      <div class="space-y-2">
        <label class="flex items-start gap-2 text-sm text-[var(--color-text)] cursor-pointer">
          <input type="checkbox" name="quiz" class="mt-0.5 rounded border-[var(--color-border)]" />
          <span>Add multiple-choice options <span class="text-[var(--color-muted)]">(wrong answers, so Mastery can quiz you on these cards)</span></span>
        </label>
        <label class="flex items-start gap-2 text-sm text-[var(--color-text)] cursor-pointer">
          <input type="checkbox" name="ai" checked class="mt-0.5 rounded border-[var(--color-border)]" />
          <span>Use AI when it is set up <span class="text-[var(--color-muted)]">(otherwise cards are made on this device, no AI needed)</span></span>
        </label>
      </div>
      <div class="flex flex-wrap justify-end gap-2">
        <button type="button" class="btn-secondary" data-cancel>Cancel</button>
        <button type="submit" class="btn-primary" data-gen><i data-lucide="layers" class="w-4 h-4"></i> <span data-gen-label>Generate cards</span></button>
      </div>
    </form>
    <p class="mt-3 text-sm text-[var(--color-muted)]" role="status" aria-live="polite" data-status></p>
    <div class="hidden mt-4" data-preview>
      <div class="flex items-center justify-between gap-2 mb-2">
        <h3 class="font-semibold text-[var(--color-text)]" data-preview-title></h3>
        <span class="text-xs text-[var(--color-muted)]">Edit the text, or delete cards you do not want.</span>
      </div>
      <ol class="space-y-3" data-list></ol>
      <div class="flex flex-wrap justify-end gap-2 mt-4">
        <button type="button" class="btn-primary" data-save><i data-lucide="check" class="w-4 h-4"></i> <span data-save-label>Save</span></button>
      </div>
    </div>`;
  icons();

  const q = <T extends HTMLElement>(sel: string): T => d.body.querySelector<T>(sel)!;
  const form = q<HTMLFormElement>('[data-cf]');
  const status = q('[data-status]');

  const field = (name: string): HTMLInputElement => form.elements.namedItem(name) as HTMLInputElement;
  field('title').focus(); // openDialog focuses before the body is filled, so move focus into the form ourselves

  function setBusy(on: boolean): void {
    busy = on;
    const btn = q<HTMLButtonElement>('[data-gen]');
    btn.disabled = on;
    q('[data-gen-label]').textContent = on ? 'Generating...' : cards.length ? 'Generate again' : 'Generate cards';
  }

  function refreshSave(): void {
    const n = cards.filter(c => c.prompt.trim() && c.answer.trim()).length;
    const btn = q<HTMLButtonElement>('[data-save]');
    btn.disabled = n === 0;
    q('[data-save-label]').textContent = n ? `Save ${n} card${n === 1 ? '' : 's'}` : 'Save';
    q('[data-preview-title]').textContent = `${cards.length} card${cards.length === 1 ? '' : 's'}`;
  }

  function renderCards(): void {
    q('[data-preview]').classList.toggle('hidden', !cards.length);
    q('[data-list]').innerHTML = cards
      .map((c, i) => {
        const n = i + 1;
        const src = c.chunkId ? excerpt.get(c.chunkId) : undefined;
        return `
        <li class="rounded-lg border border-[var(--color-border)] p-3 space-y-2" data-card="${esc(c.id)}">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-medium text-[var(--color-muted)]">Card ${n} <span class="ml-1 px-1.5 py-0.5 rounded bg-[var(--color-border)]">${esc(KIND_LABEL[c.kind])}</span>${c.distractors?.length ? ` <span class="ml-1">multiple choice</span>` : ''}</span>
            <button type="button" class="p-2 -m-1 rounded text-[var(--color-muted)] hover:bg-[var(--color-border)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]" data-del="${esc(c.id)}" aria-label="Delete card ${n}"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
          </div>
          <label class="block text-xs text-[var(--color-muted)]">Front
            <textarea rows="2" maxlength="400" class="mt-1 ${INPUT} text-sm resize-y" data-f="prompt" aria-label="Front of card ${n}">${esc(c.prompt)}</textarea>
          </label>
          <label class="block text-xs text-[var(--color-muted)]">Back
            <textarea rows="2" maxlength="600" class="mt-1 ${INPUT} text-sm resize-y" data-f="answer" aria-label="Back of card ${n}">${esc(c.answer)}</textarea>
          </label>
          ${src ? `<p class="text-xs text-[var(--color-muted)] truncate" title="Linked passage: ${esc(src)}">Linked passage: ${esc(src)}</p>` : ''}
        </li>`;
      })
      .join('');
    icons();
    refreshSave();
  }

  d.body.querySelector('[data-cancel]')!.addEventListener('click', d.close);

  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (busy) return;
    const count = clampCount(field('count').value);
    field('count').value = String(count);
    abort?.abort();
    const ctl = (abort = new AbortController());
    const timer = setTimeout(() => ctl.abort(), AI_TIMEOUT_MS);
    setBusy(true);
    status.textContent = field('ai').checked ? 'Reading your passage and writing cards...' : 'Writing cards...';
    try {
      const res = await generateCards(chunks, { count, quiz: field('quiz').checked, useAi: field('ai').checked, signal: ctl.signal });
      cards = res.cards;
      mode = res.mode;
      renderCards();
      if (!cards.length) {
        status.textContent = 'Could not find enough to make cards from. Try a longer passage, or one with definitions and key facts.';
        toastInfo('No cards could be made from this text.');
      } else {
        status.textContent = `${cards.length} card${cards.length === 1 ? '' : 's'} ready${res.mode === 'ai' ? ' (made with AI)' : ' (made on this device)'}.${res.notice ? ' ' + res.notice : ''}`;
        q<HTMLTextAreaElement>('[data-card] textarea').focus();
      }
    } catch (err) {
      status.textContent = '';
      toastError(err instanceof Error ? err.message : 'Could not make cards.');
    } finally {
      clearTimeout(timer);
      setBusy(false);
    }
  });

  d.body.addEventListener('input', e => {
    const el = e.target as HTMLTextAreaElement;
    const f = el.dataset.f as 'prompt' | 'answer' | undefined;
    if (!f) return;
    const id = el.closest<HTMLElement>('[data-card]')?.dataset.card;
    const card = cards.find(c => c.id === id);
    if (card) {
      card[f] = el.value;
      refreshSave();
    }
  });

  d.body.addEventListener('click', async e => {
    const del = (e.target as HTMLElement).closest<HTMLElement>('[data-del]');
    if (del) {
      const i = cards.findIndex(c => c.id === del.dataset.del);
      if (i < 0) return;
      cards.splice(i, 1);
      renderCards();
      status.textContent = `Card deleted. ${cards.length} left.`;
      const next = d.body.querySelectorAll<HTMLElement>('[data-del]')[Math.min(i, cards.length - 1)];
      (next ?? q('[data-gen]')).focus();
      return;
    }
    if ((e.target as HTMLElement).closest('[data-save]')) await save();
  });

  async function save(): Promise<void> {
    const btn = q<HTMLButtonElement>('[data-save]');
    btn.disabled = true;
    try {
      const { set, count } = await saveCardsAsSet({ notebookId, notebookTitle, title: field('title').value, cards, mode });
      toastSuccess(`Saved "${set.title}" with ${count} card${count === 1 ? '' : 's'}`);
      showSaved(set.id, set.title, count);
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not save the cards.');
      refreshSave();
    }
  }

  function showSaved(setId: string, title: string, count: number): void {
    d.body.innerHTML = `
      <div class="space-y-4 text-center py-2" data-saved>
        <p class="text-[var(--color-text)] font-medium" role="status">Saved ${count} card${count === 1 ? '' : 's'} to "${esc(title)}"</p>
        <p class="text-sm text-[var(--color-muted)]">They are in your Library and will come up in spaced repetition. A missed card can show the passage it came from.</p>
        <div class="flex flex-wrap justify-center gap-2">
          <button type="button" class="btn-secondary" data-done>Back to notebook</button>
          <button type="button" class="btn-secondary" data-open-lib>Open in Library</button>
          <button type="button" class="btn-primary" data-study data-autofocus>Study now</button>
        </div>
      </div>`;
    d.body.querySelector('[data-done]')!.addEventListener('click', d.close);
    d.body.querySelector('[data-open-lib]')!.addEventListener('click', () => {
      d.close();
      router.navigate('library', { set: setId });
    });
    d.body.querySelector('[data-study]')!.addEventListener('click', () => {
      d.close();
      router.navigate('mastery', { set: setId });
    });
    d.body.querySelector<HTMLElement>('[data-autofocus]')!.focus();
  }
}
