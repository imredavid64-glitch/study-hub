/** Daily Reflection form + Reflection Log (with a short well-being summary). */
import { esc, todayKey } from '../../core/util.js';
import { confirmDialog, emptyState, html, icons, toastError, toastSuccess } from '../../ui/kit.js';
import { describeMood, reflectionAdvice, removeReflection, summarizeReflections, upsertReflection, type Reflection } from './reflection.js';
import { coachStore } from './store.js';
import { FIELD, HINT, LABEL, bulletList, rangeField, wireRanges, type CoachCtx } from './ui.js';

export function reflectionView(ctx: CoachCtx): HTMLElement {
  const root = html(`<div class="grid gap-4 lg:grid-cols-2">
    <form class="card p-4 space-y-4" data-form>
      <div>
        <h2 class="font-semibold text-[var(--color-text)]">Daily reflection</h2>
        <p class="${HINT}" data-today></p>
      </div>
      <div class="grid gap-4 sm:grid-cols-2">
        ${rangeField('mood', 'Mood', 6)}
        ${rangeField('confidence', 'Confidence in your material', 5)}
        ${rangeField('energy', 'Energy', 6)}
        ${rangeField('stress', 'Stress', 4)}
      </div>
      <label class="${LABEL}">Hours of sleep last night
        <input type="number" name="sleepHours" min="0" max="14" step="0.5" value="7" class="${FIELD}" />
      </label>
      <label class="${LABEL}">What went well today?
        <textarea name="wentWell" rows="3" maxlength="1500" class="${FIELD}" placeholder="e.g. Finished the chapter 4 questions without notes"></textarea>
      </label>
      <label class="${LABEL}">What do you want to fix or improve?
        <textarea name="toFix" rows="3" maxlength="1500" class="${FIELD}" placeholder="e.g. Start earlier; stop checking my phone"></textarea>
      </label>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="${HINT}">One reflection per day. Saving again today updates it.</span>
        <button type="submit" class="btn-primary"><i data-lucide="save" class="w-4 h-4"></i>Save reflection</button>
      </div>
    </form>
    <div class="space-y-4">
      <div class="card p-4" data-summary></div>
      <div class="card p-4"><h2 class="font-semibold text-[var(--color-text)] mb-3">Reflection log</h2><div data-log></div></div>
    </div>
  </div>`);
  const form = root.querySelector<HTMLFormElement>('[data-form]')!;
  const summaryEl = root.querySelector<HTMLElement>('[data-summary]')!;
  const logEl = root.querySelector<HTMLElement>('[data-log]')!;
  wireRanges(root);

  const today = (): string => todayKey();
  const setToday = (): void => {
    root.querySelector('[data-today]')!.textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  };

  /** Fill the form from today's saved entry, if there is one. */
  function loadToday(list: Reflection[]): void {
    const entry = list.find(r => r.date === today());
    if (!entry) return;
    for (const k of ['mood', 'confidence', 'energy', 'stress', 'sleepHours', 'wentWell', 'toFix'] as const) {
      const el = form.elements.namedItem(k) as HTMLInputElement | HTMLTextAreaElement | null;
      if (!el) continue;
      el.value = String(entry[k]);
      const out = root.querySelector<HTMLElement>(`[data-out="${k}"]`);
      if (out) out.textContent = String(entry[k]);
    }
  }

  function render(list: Reflection[]): void {
    const s = summarizeReflections(list, 7);
    summaryEl.innerHTML = list.length
      ? `<h2 class="font-semibold text-[var(--color-text)] mb-2">Last ${s.count} day${s.count === 1 ? '' : 's'}</h2>
         <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center mb-3">
           ${[['Mood', s.avgMood], ['Confidence', s.avgConfidence], ['Energy', s.avgEnergy], ['Stress', s.avgStress]]
             .map(([l, v]) => `<div class="rounded-lg bg-[var(--color-panel)] border border-[var(--color-border)] p-2"><div class="text-lg font-semibold text-[var(--color-text)]">${v}</div><div class="${HINT}">${l}</div></div>`)
             .join('')}
         </div>
         ${bulletList(reflectionAdvice(s))}`
      : `<h2 class="font-semibold text-[var(--color-text)] mb-1">Well-being summary</h2><p class="${HINT}">Save your first reflection to see trends and advice.</p>`;

    logEl.innerHTML = list.length
      ? `<ul class="space-y-2 max-h-[28rem] overflow-y-auto pr-1">${list
          .slice(0, 60)
          .map(
            r => `<li class="rounded-lg border border-[var(--color-border)] p-3">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <div class="text-sm font-medium text-[var(--color-text)]">${esc(new Date(r.date + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }))}
                    <span class="${HINT}">mood ${r.mood}/10 (${esc(describeMood(r.mood))}) · confidence ${r.confidence}/10 · stress ${r.stress}/10 · ${r.sleepHours}h sleep</span></div>
                  ${r.wentWell ? `<p class="text-sm mt-1 text-[var(--color-text)]"><span class="font-medium">Went well:</span> ${esc(r.wentWell)}</p>` : ''}
                  ${r.toFix ? `<p class="text-sm mt-1 text-[var(--color-text)]"><span class="font-medium">To fix:</span> ${esc(r.toFix)}</p>` : ''}
                </div>
                <button type="button" class="p-2 rounded-lg text-[var(--color-muted)] hover:bg-[var(--color-border)] shrink-0" data-delete="${esc(r.id)}" aria-label="Delete reflection from ${esc(r.date)}"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
              </div>
            </li>`,
          )
          .join('')}</ul>`
      : emptyState('book-heart', 'No reflections yet', 'A minute at the end of the day helps you spot what works.');
    icons();
  }

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(form);
    const n = (k: string, d: number): number => {
      const v = parseFloat(String(fd.get(k)));
      return Number.isFinite(v) ? v : d;
    };
    const { list, updated } = upsertReflection(ctx.getReflections(), {
      mood: n('mood', 5),
      confidence: n('confidence', 5),
      energy: n('energy', 5),
      stress: n('stress', 5),
      sleepHours: n('sleepHours', 0),
      wentWell: String(fd.get('wentWell') ?? '').trim(),
      toFix: String(fd.get('toFix') ?? '').trim(),
    });
    try {
      await coachStore.saveReflections(list);
      ctx.setReflections(list);
      toastSuccess(updated ? 'Today\'s reflection updated' : 'Reflection saved');
    } catch {
      toastError('Could not save the reflection');
    }
  });

  root.addEventListener('click', async e => {
    const del = (e.target as HTMLElement).closest<HTMLElement>('[data-delete]');
    if (!del || !(await confirmDialog('Delete this reflection? This cannot be undone.', 'Delete'))) return;
    const list = removeReflection(ctx.getReflections(), del.dataset.delete!);
    try {
      await coachStore.saveReflections(list);
      ctx.setReflections(list);
    } catch {
      toastError('Could not delete the reflection');
    }
  });

  setToday();
  render(ctx.getReflections());
  loadToday(ctx.getReflections());
  // Re-render on any change (save, delete, or the initial async load finishing).
  // The form is only pre-filled from today's entry when the data first arrives.
  let prefilled = ctx.getReflections().length > 0;
  ctx.onReflections(list => {
    render(list);
    if (!prefilled) {
      loadToday(list);
      prefilled = true;
    }
  });
  return root;
}
