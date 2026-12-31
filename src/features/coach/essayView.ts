/** Essay Feedback Lab and Rubric Feedback Helper, plus the saved feedback history. */
import { esc } from '../../core/util.js';
import { confirmDialog, emptyState, html, icons, toastError, toastInfo } from '../../ui/kit.js';
import {
  ASSIGNMENT_KINDS,
  MAX_ESSAY_CHARS,
  MIN_ESSAY_WORDS,
  analyzeEssayHeuristic,
  applyRubric,
  buildEssayPrompt,
  makeEssayRecord,
  parseEssayAI,
  pushEssayRecord,
  type AssignmentKind,
  type EssayFeedback,
  type EssayRecord,
} from './essay.js';
import { generateStructured, type GenMode } from './generate.js';
import { coachStore } from './store.js';
import { wordCount } from './text.js';
import { FIELD, HINT, LABEL, bulletList, busy, modeBadge, type CoachCtx } from './ui.js';

const scoreColor = (s: number): string => (s >= 7 ? 'var(--color-success)' : s >= 5 ? 'var(--color-warning)' : 'var(--color-danger)');

function feedbackHtml(f: EssayFeedback, mode: GenMode, note?: string): string {
  const bars = f.criteria
    .map(
      c => `<div>
        <div class="flex items-center justify-between text-sm"><span class="font-medium text-[var(--color-text)]">${esc(c.label)}</span><span class="font-semibold" style="color:${scoreColor(c.score)}">${c.score}/10</span></div>
        <div class="h-2 rounded-full bg-[var(--color-border)] overflow-hidden mt-1" role="img" aria-label="${esc(c.label)} ${c.score} out of 10"><div class="h-full rounded-full" style="width:${c.score * 10}%;background:${scoreColor(c.score)}"></div></div>
        <p class="text-sm text-[var(--color-muted)] mt-1">${esc(c.comment)}</p>
      </div>`,
    )
    .join('');
  const rubric = f.rubric
    ? `<div class="overflow-x-auto"><table class="w-full text-sm">
        <thead><tr class="text-left text-[var(--color-muted)]"><th class="py-1 pr-3">Criterion</th><th class="pr-3">Weight</th><th class="pr-3">Score</th><th>${f.pointsPossible ? 'Points' : 'Percent'}</th></tr></thead>
        <tbody>${f.rubric
          .map(r => `<tr class="border-t border-[var(--color-border)]"><td class="py-1.5 pr-3 text-[var(--color-text)]">${esc(r.criterion)}</td><td class="pr-3">${r.weight}%</td><td class="pr-3">${r.score}/10</td><td>${r.earned}</td></tr>`)
          .join('')}</tbody></table></div>
       ${f.pointsPossible ? `<p class="text-sm font-semibold text-[var(--color-text)] mt-2">Estimated: ${f.pointsEarned} / ${f.pointsPossible} points</p>` : ''}`
    : '';
  return `<div class="space-y-4" data-result>
    <div class="flex flex-wrap items-center gap-3">
      <div class="text-3xl font-bold" style="color:${scoreColor(f.overall / 10)}">${f.overall}<span class="text-base font-medium text-[var(--color-muted)]">/100</span></div>
      <div class="min-w-0 flex-1"><div class="mb-1">${modeBadge(mode, note)}</div><p class="text-sm text-[var(--color-text)]">${esc(f.summary)}</p></div>
    </div>
    <div class="grid gap-3 sm:grid-cols-2">${bars}</div>
    ${rubric}
    <div class="grid gap-3 sm:grid-cols-2">
      <div><h3 class="text-sm font-semibold text-[var(--color-text)] mb-1">What is working</h3>${bulletList(f.strengths)}</div>
      <div><h3 class="text-sm font-semibold text-[var(--color-text)] mb-1">What to improve next</h3>${bulletList(f.improvements)}</div>
    </div>
    <p class="${HINT}">${f.stats.words} words · ${f.stats.sentences} sentences · ${f.stats.paragraphs} paragraphs · ${f.stats.avgSentenceWords} words per sentence</p>
  </div>`;
}

export function essayView(ctx: CoachCtx): HTMLElement {
  const root = html(`<div class="grid gap-4 lg:grid-cols-2">
    <form class="card p-4 space-y-3" data-form>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="font-semibold text-[var(--color-text)]">Essay feedback</h2>
        <div class="inline-flex rounded-lg bg-[var(--color-border)] p-1 text-sm" role="group" aria-label="Feedback type">
          <button type="button" class="px-3 py-1 rounded-md" data-variant="essay">Feedback</button>
          <button type="button" class="px-3 py-1 rounded-md" data-variant="rubric">Rubric helper</button>
        </div>
      </div>
      <p class="${HINT}" data-variant-hint></p>
      <div class="grid gap-3 sm:grid-cols-2">
        <label class="${LABEL}">Title (optional)<input name="title" maxlength="120" class="${FIELD}" /></label>
        <label class="${LABEL}">Type
          <select name="kind" class="${FIELD}">${ASSIGNMENT_KINDS.map(k => `<option value="${k.id}">${esc(k.label)}</option>`).join('')}</select>
        </label>
      </div>
      <label class="${LABEL} hidden" data-points-wrap>Points possible (optional)
        <input type="number" name="points" min="1" max="1000" placeholder="e.g. 40" class="${FIELD}" />
      </label>
      <label class="${LABEL}">Your text
        <textarea name="text" rows="12" class="${FIELD}" placeholder="Paste your essay, report or presentation script (at least ${MIN_ESSAY_WORDS} words)"></textarea>
      </label>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="${HINT}" data-count>0 words</span>
        <button type="submit" class="btn-primary"><i data-lucide="sparkles" class="w-4 h-4"></i>Get feedback</button>
      </div>
    </form>
    <div class="space-y-4">
      <div class="card p-4" data-output><p class="${HINT}">Feedback appears here. It works offline with rule-based checks and uses AI when it is on and reachable.</p></div>
      <div class="card p-4"><div class="flex items-center justify-between mb-2"><h2 class="font-semibold text-[var(--color-text)]">Feedback history</h2><button type="button" class="btn-ghost btn-sm" data-clear>Clear</button></div><div data-history></div></div>
    </div>
  </div>`);
  const form = root.querySelector<HTMLFormElement>('[data-form]')!;
  const out = root.querySelector<HTMLElement>('[data-output]')!;
  const historyEl = root.querySelector<HTMLElement>('[data-history]')!;
  const textarea = form.elements.namedItem('text') as HTMLTextAreaElement;
  const pointsWrap = root.querySelector<HTMLElement>('[data-points-wrap]')!;
  let variant: 'essay' | 'rubric' = 'essay';
  let history: EssayRecord[] = [];
  let controller: AbortController | null = null;

  function setVariant(v: 'essay' | 'rubric'): void {
    variant = v;
    root.querySelectorAll<HTMLElement>('[data-variant]').forEach(b => {
      const on = b.dataset.variant === v;
      b.className = `px-3 py-1 rounded-md ${on ? 'bg-[var(--color-accent)] text-white' : 'text-[var(--color-muted)]'}`;
      b.setAttribute('aria-pressed', String(on));
    });
    pointsWrap.classList.toggle('hidden', v !== 'rubric');
    root.querySelector('[data-variant-hint]')!.textContent =
      v === 'rubric' ? 'Scores your text against a weighted rubric for the chosen assignment type and estimates a grade.' : 'Checks thesis, structure, evidence and clarity, with concrete next steps.';
  }

  function renderHistory(): void {
    historyEl.innerHTML = history.length
      ? `<ul class="space-y-2 max-h-72 overflow-y-auto pr-1">${history
          .map(
            r => `<li class="flex items-center gap-2">
            <button type="button" class="flex-1 min-w-0 text-left rounded-lg border border-[var(--color-border)] p-2 hover:bg-[var(--color-accent-soft)]" data-open="${esc(r.id)}">
              <div class="text-sm font-medium text-[var(--color-text)] truncate">${esc(r.title)}</div>
              <div class="${HINT}">${esc(new Date(r.createdAt).toLocaleDateString())} · ${r.feedback.overall}/100 · ${r.variant === 'rubric' ? 'rubric' : 'feedback'} · ${r.mode === 'ai' ? 'AI' : 'on-device'}</div>
            </button>
            <button type="button" class="p-2 rounded-lg text-[var(--color-muted)] hover:bg-[var(--color-border)]" data-del="${esc(r.id)}" aria-label="Delete ${esc(r.title)}"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
          </li>`,
          )
          .join('')}</ul>`
      : emptyState('file-pen-line', 'No feedback saved yet', 'Each result is kept on this device so you can compare drafts.');
    root.querySelector<HTMLElement>('[data-clear]')!.hidden = !history.length;
    icons();
  }

  async function persist(): Promise<void> {
    try {
      await coachStore.saveEssays(history);
    } catch {
      toastError('Could not save the feedback history');
    }
  }

  textarea.addEventListener('input', () => {
    root.querySelector('[data-count]')!.textContent = `${wordCount(textarea.value)} words`;
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(form);
    const text = String(fd.get('text') ?? '').trim();
    if (wordCount(text) < MIN_ESSAY_WORDS) {
      toastInfo(`Add at least ${MIN_ESSAY_WORDS} words to get useful feedback.`);
      return;
    }
    const kind = (String(fd.get('kind')) as AssignmentKind) || 'essay';
    const title = String(fd.get('title') ?? '').trim();
    const points = parseFloat(String(fd.get('points') ?? ''));
    const pointsPossible = variant === 'rubric' && Number.isFinite(points) && points > 0 ? points : undefined;
    const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    const restore = busy(submit, 'Analysing...');
    controller?.abort();
    controller = new AbortController();
    try {
      const baseline = analyzeEssayHeuristic(text, kind);
      const result = await generateStructured<EssayFeedback>({
        useAI: ctx.useAI(),
        prompt: buildEssayPrompt(text.slice(0, MAX_ESSAY_CHARS), kind, { title }),
        parse: raw => parseEssayAI(raw, baseline, kind),
        fallback: () => baseline,
        signal: controller.signal,
      });
      const feedback = variant === 'rubric' ? applyRubric(result.value, kind, pointsPossible) : result.value;
      out.innerHTML = feedbackHtml(feedback, result.mode, result.note);
      history = pushEssayRecord(history, makeEssayRecord({ text, title, mode: result.mode, variant, feedback }));
      renderHistory();
      await persist();
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) toastError('Could not analyse the text');
    } finally {
      restore();
      icons();
    }
  });

  root.addEventListener('click', async e => {
    const el = e.target as HTMLElement;
    const v = el.closest<HTMLElement>('[data-variant]');
    if (v) return setVariant(v.dataset.variant as 'essay' | 'rubric');
    const open = el.closest<HTMLElement>('[data-open]');
    if (open) {
      const r = history.find(x => x.id === open.dataset.open);
      if (r) out.innerHTML = feedbackHtml(r.feedback, r.mode);
      return;
    }
    const del = el.closest<HTMLElement>('[data-del]');
    if (del) {
      history = history.filter(r => r.id !== del.dataset.del);
      renderHistory();
      return void persist();
    }
    if (el.closest('[data-clear]') && (await confirmDialog('Delete all saved feedback?', 'Delete all'))) {
      history = [];
      renderHistory();
      void persist();
    }
  });

  setVariant('essay');
  renderHistory();
  void coachStore
    .loadEssays()
    .then(list => {
      history = history.length ? history : list;
      renderHistory();
    })
    .catch(() => undefined);
  return root;
}
