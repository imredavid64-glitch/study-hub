/** Log Study Session + Session History, backed by the shared state.sessions. */
import { state } from '../../core/state.js';
import { esc } from '../../core/util.js';
import { emptyState, html, icons, toastError, toastSuccess } from '../../ui/kit.js';
import { SESSION_METHODS, buildSessionPayload, filterSessions, methodLabel, subjectsOf, totalsOf } from './sessions.js';
import { FIELD, HINT, LABEL, formatMinutes, rangeField, wireRanges } from './ui.js';

export function sessionsView(): HTMLElement {
  const root = html(`<div class="grid gap-4 lg:grid-cols-2">
    <form class="card p-4 space-y-3" data-form novalidate>
      <h2 class="font-semibold text-[var(--color-text)]">Log study session</h2>
      <div class="grid gap-3 sm:grid-cols-2">
        <label class="${LABEL}">Subject<input name="subject" maxlength="80" list="coach-subjects" class="${FIELD}" placeholder="e.g. Biology" /><span class="text-xs text-[var(--color-danger)]" data-err="subject"></span></label>
        <label class="${LABEL}">Topic (optional)<input name="topic" maxlength="120" class="${FIELD}" placeholder="e.g. Cell division" /></label>
      </div>
      <datalist id="coach-subjects" data-subjects></datalist>
      <div class="grid gap-3 sm:grid-cols-2">
        <label class="${LABEL}">Method<select name="method" class="${FIELD}">${SESSION_METHODS.map(m => `<option value="${m.id}">${esc(m.label)}</option>`).join('')}</select></label>
        <label class="${LABEL}">Minutes<input type="number" name="minutes" min="1" max="720" value="30" class="${FIELD}" /><span class="text-xs text-[var(--color-danger)]" data-err="minutes"></span></label>
      </div>
      ${rangeField('quality', 'Focus / quality', 7)}
      <label class="${LABEL}">Notes (optional)<textarea name="notes" rows="2" maxlength="500" class="${FIELD}" placeholder="What did you cover? What was hard?"></textarea></label>
      <div class="flex justify-end"><button type="submit" class="btn-primary"><i data-lucide="plus" class="w-4 h-4"></i>Log session</button></div>
    </form>
    <div class="card p-4">
      <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 class="font-semibold text-[var(--color-text)]">Session history</h2>
        <select class="${FIELD} !mt-0 !w-auto" data-filter aria-label="Filter by subject"></select>
      </div>
      <p class="${HINT} mb-2" data-totals></p>
      <div data-list></div>
    </div>
  </div>`);
  const form = root.querySelector<HTMLFormElement>('[data-form]')!;
  const filterEl = root.querySelector<HTMLSelectElement>('[data-filter]')!;
  wireRanges(root);

  function render(): void {
    const all = state.getState().sessions;
    const subjects = subjectsOf(all);
    const current = filterEl.value || 'all';
    filterEl.innerHTML = `<option value="all">All subjects</option>${subjects.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}`;
    filterEl.value = subjects.includes(current) ? current : 'all';
    root.querySelector('[data-subjects]')!.innerHTML = subjects.map(s => `<option value="${esc(s)}"></option>`).join('');

    const list = filterSessions(all, filterEl.value);
    const t = totalsOf(list);
    root.querySelector('[data-totals]')!.textContent = list.length ? `${t.count} session${t.count === 1 ? '' : 's'} · ${formatMinutes(t.minutes)} · average focus ${t.avgQuality}/10` : '';
    root.querySelector<HTMLElement>('[data-list]')!.innerHTML = list.length
      ? `<ul class="space-y-2 max-h-[30rem] overflow-y-auto pr-1">${list
          .slice(0, 100)
          .map(
            s => `<li class="rounded-lg border border-[var(--color-border)] p-3">
              <div class="flex flex-wrap items-center justify-between gap-1">
                <span class="text-sm font-medium text-[var(--color-text)]">${esc(s.subject)}${s.topic ? ` <span class="${HINT}">· ${esc(s.topic)}</span>` : ''}</span>
                <span class="${HINT}">${esc(new Date(s.startedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</span>
              </div>
              <div class="${HINT}">${formatMinutes(s.actualMinutes)} · ${esc(methodLabel(s.mode))} · focus ${s.quality}/10</div>
              ${s.notes ? `<p class="text-sm text-[var(--color-text)] mt-1">${esc(s.notes)}</p>` : ''}
            </li>`,
          )
          .join('')}</ul>`
      : emptyState('clock', all.length ? 'No sessions for this subject' : 'No sessions logged yet', 'Log what you studied and the Performance Coach turns it into advice.');
    icons();
  }

  form.addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(form);
    const result = buildSessionPayload({
      subject: String(fd.get('subject') ?? ''),
      topic: String(fd.get('topic') ?? ''),
      method: String(fd.get('method') ?? ''),
      minutes: Number(fd.get('minutes')),
      quality: Number(fd.get('quality')),
      notes: String(fd.get('notes') ?? ''),
    });
    for (const k of ['subject', 'minutes'] as const) root.querySelector(`[data-err="${k}"]`)!.textContent = result.errors[k] ?? '';
    if (!result.ok || !result.payload) return;
    try {
      state.addStudySession(result.payload);
      toastSuccess(`Logged ${result.payload.actualMinutes} min of ${result.payload.subject}`);
      form.querySelector<HTMLTextAreaElement>('[name="notes"]')!.value = '';
      form.querySelector<HTMLInputElement>('[name="topic"]')!.value = '';
    } catch {
      toastError('Could not log the session');
    }
  });
  filterEl.addEventListener('change', render);

  render();
  // Re-render on any state change; detached roots (user left the page) unsubscribe themselves.
  let attached = false;
  const off = state.subscribe(() => {
    if (root.isConnected) {
      attached = true;
      render();
    } else if (attached) off();
  });
  return root;
}
