import { db } from '../../core/db.js';
import { esc, uid } from '../../core/util.js';
import { Tabs } from '../../ui/components/Tabs.js';
import { html, icons, pageHeader, emptyState, progressBar, openDialog, confirmDialog, toastSuccess, toastError } from '../../ui/kit.js';
import {
  COURSEWORK_DOC_ID,
  PLACE_TYPES,
  STATUSES,
  currentGrade,
  daysUntil,
  dueLabel,
  emptyData,
  filterResources,
  gradeBand,
  highPriority,
  isGraded,
  knownSubjects,
  overallAverage,
  parseClassroomExport,
  percentOf,
  pointsFor,
  sanitizeData,
  sortAssignments,
  subjectForecasts,
  subjectKey,
  validateAssignment,
  validatePlace,
  validateResource,
  type Assignment,
  type CourseworkData,
  type Place,
  type Resource,
  type SubjectForecast,
} from './model.js';

type TabId = 'assignments' | 'forecast' | 'library' | 'places';

const INPUT =
  'w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]';

const pct = (n: number): string => `${Math.round(n * 10) / 10}%`;

function field(label: string, control: string, hint = ''): string {
  return `<label class="block text-sm"><span class="block mb-1 font-medium text-[var(--color-text)]">${esc(label)}</span>${control}${
    hint ? `<span class="block mt-1 text-xs text-[var(--color-muted)]">${esc(hint)}</span>` : ''
  }</label>`;
}

function formActions(submitLabel: string): string {
  return `<p data-error role="alert" class="text-sm text-[var(--color-danger)] min-h-[1.25rem]"></p>
    <div class="flex justify-end gap-2"><button type="button" class="btn-secondary" data-cancel>Cancel</button><button type="submit" class="btn-primary">${esc(submitLabel)}</button></div>`;
}

export function courseworkFeature(): HTMLElement {
  const root = html(`<div class="animate-fade-in" id="coursework-feature"></div>`);

  // null until the stored document has loaded; actions are only possible after that.
  let data: CourseworkData | null = null;
  let tab: TabId = 'assignments';
  let resourceQuery = '';
  let resourceSubject = '';

  async function load(): Promise<void> {
    try {
      data = sanitizeData(await db.get<unknown>('misc', COURSEWORK_DOC_ID));
    } catch {
      data = emptyData();
    }
    render();
  }

  async function save(): Promise<void> {
    if (!data) return;
    try {
      await db.put('misc', COURSEWORK_DOC_ID, data);
    } catch {
      toastError('Could not save your changes. Storage may be full or blocked.');
    }
  }

  /** Mutate, persist, then re-render. */
  function commit(mutate: (d: CourseworkData) => void): void {
    if (!data) return;
    mutate(data);
    void save();
    render();
  }

  function render(): void {
    root.innerHTML = pageHeader('Coursework', 'Track assignments, forecast your grades, and keep your study resources together');
    if (!data) {
      root.insertAdjacentHTML('beforeend', `<p class="text-sm text-[var(--color-muted)]" role="status">Loading your coursework…</p>`);
      return;
    }
    const tabsHost = html(`<div class="mb-4 overflow-x-auto"></div>`);
    tabsHost.appendChild(
      Tabs({
        tabs: [
          { id: 'assignments', label: 'Assignments', icon: 'clipboard-list' },
          { id: 'forecast', label: 'Forecast', icon: 'trending-up' },
          { id: 'library', label: 'Library', icon: 'bookmark' },
          { id: 'places', label: 'Places', icon: 'map-pin' },
        ],
        activeTab: tab,
        variant: 'pills',
        onChange: id => {
          tab = id as TabId;
          render();
        },
      }),
    );
    root.appendChild(tabsHost);
    const panel = html(`<div role="tabpanel" id="panel-${tab}" aria-labelledby="tab-${tab}"></div>`);
    root.appendChild(panel);
    if (tab === 'assignments') renderAssignments(panel, data);
    else if (tab === 'forecast') renderForecast(panel, data);
    else if (tab === 'library') renderLibrary(panel, data);
    else renderPlaces(panel, data);
    icons();
  }

  // ---------------------------------------------------------------- assignments

  async function importClassroom(file: File): Promise<void> {
    if (!data) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      toastError('That file is not valid JSON. Export your Google Classroom data as JSON and try again.');
      return;
    }
    const r = parseClassroomExport(parsed, data.assignments);
    if (!r.added.length) {
      toastError(r.duplicates ? 'Everything in that file is already in your tracker.' : 'No assignments found in that file.');
      return;
    }
    const now = Date.now();
    commit(d => d.assignments.push(...r.added.map(a => ({ ...a, id: uid('as'), createdAt: now }))));
    const extra = [r.duplicates ? `${r.duplicates} already there` : '', r.invalid ? `${r.invalid} skipped` : ''].filter(Boolean).join(', ');
    toastSuccess(`Imported ${r.added.length} assignment${r.added.length === 1 ? '' : 's'}${extra ? ` (${extra})` : ''}`);
  }

  function renderAssignments(panel: HTMLElement, d: CourseworkData): void {
    const grade = currentGrade(d.assignments);
    const urgent = highPriority(d.assignments);
    const open = d.assignments.filter(a => !isGraded(a)).length;
    const band = grade.percent === null ? null : gradeBand(grade.percent);

    panel.innerHTML = `
      <div class="grid gap-3 grid-cols-1 sm:grid-cols-3 mb-4">
        <div class="card p-4"><div class="text-xs text-[var(--color-muted)]">Current grade</div>
          <div class="text-2xl font-semibold text-[var(--color-text)]">${grade.percent === null ? '–' : esc(pct(grade.percent))}</div>
          <div class="text-xs text-[var(--color-muted)]">${band ? `${esc(band.letter)} · GPA ${band.gpa.toFixed(1)} · ` : ''}${grade.gradedCount} graded</div></div>
        <div class="card p-4"><div class="text-xs text-[var(--color-muted)]">Still open</div>
          <div class="text-2xl font-semibold text-[var(--color-text)]">${open}</div>
          <div class="text-xs text-[var(--color-muted)]">assignment${open === 1 ? '' : 's'} not graded yet</div></div>
        <div class="card p-4"><div class="text-xs text-[var(--color-muted)]">Needs attention</div>
          <div class="text-2xl font-semibold ${urgent.length ? 'text-[var(--color-warning)]' : 'text-[var(--color-text)]'}">${urgent.length}</div>
          <div class="text-xs text-[var(--color-muted)]">overdue or due within 7 days</div></div>
      </div>

      ${urgent.length ? `
        <section class="card p-4 mb-4" aria-label="High priority work">
          <h2 class="font-semibold text-[var(--color-text)] mb-2">High priority</h2>
          <ul class="space-y-1">${urgent
            .map(a => {
              const days = daysUntil(a.due);
              return `<li class="flex flex-wrap items-baseline justify-between gap-x-3 text-sm"><span class="text-[var(--color-text)] min-w-0 break-words">${esc(a.title)} <span class="text-[var(--color-muted)]">· ${esc(a.subject)}</span></span><span class="${days !== null && days < 0 ? 'text-[var(--color-danger)]' : 'text-[var(--color-muted)]'}">${esc(dueLabel(days))}</span></li>`;
            })
            .join('')}</ul>
        </section>` : ''}

      <section aria-label="Assignment tracker">
        <div class="flex items-center justify-between gap-3 mb-3">
          <h2 class="font-semibold text-[var(--color-text)]">Assignment tracker</h2>
          <div class="flex items-center gap-2">
            <button class="btn-ghost btn-sm" data-classroom title="Import a Google Classroom JSON export"><i data-lucide="upload" class="w-4 h-4"></i> Import Classroom</button>
            <input type="file" accept=".json,application/json" data-classroom-file class="hidden" aria-label="Google Classroom JSON export" />
            <button class="btn-primary btn-sm" data-add><i data-lucide="plus" class="w-4 h-4"></i> Add assignment</button>
          </div>
        </div>
        <div data-list class="space-y-2"></div>
      </section>

      <p class="mt-4 text-xs text-[var(--color-muted)] flex items-start gap-2"><i data-lucide="info" class="w-4 h-4 shrink-0 mt-px"></i><span>Add assignments by hand, or import a Google Classroom JSON export. Live Classroom sync needs a Google sign-in and is not available.</span></p>`;

    panel.querySelector('[data-add]')!.addEventListener('click', () => openAssignmentDialog());
    const classroomFile = panel.querySelector<HTMLInputElement>('[data-classroom-file]')!;
    panel.querySelector('[data-classroom]')!.addEventListener('click', () => classroomFile.click());
    classroomFile.addEventListener('change', () => {
      const file = classroomFile.files?.[0];
      if (file) void importClassroom(file);
    });
    const list = panel.querySelector<HTMLElement>('[data-list]')!;
    if (!d.assignments.length) {
      list.innerHTML = emptyState('clipboard-list', 'No assignments yet', 'Add your first assignment to start tracking due dates and grades.', '<button class="btn-primary" data-add-empty>Add assignment</button>');
      list.querySelector('[data-add-empty]')!.addEventListener('click', () => openAssignmentDialog());
      return;
    }
    list.innerHTML = sortAssignments(d.assignments).map(assignmentRow).join('');
    list.querySelectorAll<HTMLElement>('[data-edit]').forEach(b =>
      b.addEventListener('click', () => {
        const a = d.assignments.find(x => x.id === b.dataset.edit);
        if (a) openAssignmentDialog(a);
      }),
    );
    list.querySelectorAll<HTMLElement>('[data-del]').forEach(b =>
      b.addEventListener('click', async () => {
        const a = d.assignments.find(x => x.id === b.dataset.del);
        if (!a || !(await confirmDialog(`Delete "${a.title}"? This cannot be undone.`, 'Delete'))) return;
        commit(x => (x.assignments = x.assignments.filter(y => y.id !== a.id)));
        toastSuccess('Assignment deleted');
      }),
    );
  }

  function assignmentRow(a: Assignment): string {
    const days = daysUntil(a.due);
    const p = percentOf(a);
    const overdue = !isGraded(a) && days !== null && days < 0 && a.status !== 'submitted';
    const status = STATUSES.find(s => s.id === a.status)?.label ?? a.status;
    return `<div class="card p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3">
      <div class="min-w-0 flex-1 basis-56">
        <div class="flex flex-wrap items-center gap-2">
          <h3 class="font-medium text-[var(--color-text)] break-words">${esc(a.title)}</h3>
          <span class="badge badge-accent">${esc(a.subject)}</span>
          <span class="badge ${a.status === 'graded' ? 'badge-success' : ''}">${esc(status)}</span>
        </div>
        <p class="text-xs mt-1 ${overdue ? 'text-[var(--color-danger)]' : 'text-[var(--color-muted)]'}">${esc(a.due)} · ${esc(isGraded(a) ? 'Done' : dueLabel(days))} · weight ${a.weight}%</p>
      </div>
      <div class="text-right shrink-0">
        <div class="font-semibold text-[var(--color-text)]">${p === null ? '–' : esc(pct(p))}</div>
        <div class="text-xs text-[var(--color-muted)]">${isGraded(a) ? `${a.earned} / ${a.max}` : `out of ${a.max}`}</div>
      </div>
      <div class="flex gap-1 shrink-0">
        <button class="btn-ghost btn-sm" data-edit="${esc(a.id)}" aria-label="Edit ${esc(a.title)}"><i data-lucide="pencil" class="w-4 h-4"></i></button>
        <button class="btn-ghost btn-sm" data-del="${esc(a.id)}" aria-label="Delete ${esc(a.title)}"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
      </div>
    </div>`;
  }

  function subjectDatalist(id: string): string {
    const subjects = data ? knownSubjects(data) : [];
    return `<datalist id="${id}">${subjects.map(s => `<option value="${esc(s)}"></option>`).join('')}</datalist>`;
  }

  function openAssignmentDialog(existing?: Assignment): void {
    const dlg = openDialog(existing ? 'Edit assignment' : 'Add assignment');
    const val = (v: string | number | null | undefined): string => (v === null || v === undefined ? '' : esc(v));
    dlg.body.innerHTML = `<form class="space-y-3" novalidate>
      ${field('Title', `<input name="title" class="${INPUT}" maxlength="200" required value="${val(existing?.title)}" placeholder="e.g. Lab report 3" />`)}
      ${field('Subject', `<input name="subject" class="${INPUT}" maxlength="80" list="cw-subjects" value="${val(existing?.subject)}" placeholder="e.g. Physics" />${subjectDatalist('cw-subjects')}`)}
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        ${field('Due date', `<input name="due" type="date" class="${INPUT}" required value="${val(existing?.due)}" />`)}
        ${field('Status', `<select name="status" class="${INPUT}">${STATUSES.map(s => `<option value="${s.id}" ${(existing?.status ?? 'todo') === s.id ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}</select>`, 'Entering a score marks it graded.')}
        ${field('Weight (% of course grade)', `<input name="weight" type="number" inputmode="decimal" min="0" max="100" step="any" class="${INPUT}" required value="${val(existing?.weight ?? 10)}" />`)}
        ${field('Points possible', `<input name="max" type="number" inputmode="decimal" min="0" step="any" class="${INPUT}" required value="${val(existing?.max ?? 100)}" />`)}
      </div>
      ${field('Score earned (optional)', `<input name="earned" type="number" inputmode="decimal" min="0" step="any" class="${INPUT}" value="${val(existing?.earned)}" placeholder="Leave blank until graded" />`)}
      ${formActions(existing ? 'Save changes' : 'Add assignment')}
    </form>`;
    const form = dlg.body.querySelector('form')!;
    form.querySelector('[data-cancel]')!.addEventListener('click', dlg.close);
    form.addEventListener('submit', e => {
      e.preventDefault();
      const f = new FormData(form);
      const get = (k: string): string => String(f.get(k) ?? '');
      const r = validateAssignment({
        title: get('title'),
        subject: get('subject'),
        due: get('due'),
        weight: get('weight'),
        earned: get('earned'),
        max: get('max'),
        status: get('status') as Assignment['status'],
      });
      if (!r.ok) {
        form.querySelector('[data-error]')!.textContent = r.error;
        return;
      }
      commit(d => {
        if (existing) d.assignments = d.assignments.map(a => (a.id === existing.id ? { ...a, ...r.value } : a));
        else d.assignments.push({ id: uid('as'), createdAt: Date.now(), ...r.value });
      });
      dlg.close();
      toastSuccess(existing ? 'Assignment updated' : 'Assignment tracked');
    });
  }

  // ------------------------------------------------------------------- forecast

  function renderForecast(panel: HTMLElement, d: CourseworkData): void {
    const forecasts = subjectForecasts(d.assignments, d.targets);
    if (!forecasts.length) {
      panel.innerHTML = emptyState('trending-up', 'Nothing to forecast yet', 'Add assignments with weights, then enter scores as they are graded to see where you stand.');
      return;
    }
    const overall = overallAverage(forecasts);
    const band = overall === null ? null : gradeBand(overall);
    panel.innerHTML = `
      <div class="card p-4 mb-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div class="text-xs text-[var(--color-muted)]">Overall average across subjects</div>
          <div class="text-2xl font-semibold text-[var(--color-text)]">${overall === null ? 'No graded work yet' : esc(pct(overall))}</div>
          ${band ? `<div class="text-xs text-[var(--color-muted)]">${esc(band.letter)} · GPA ${band.gpa.toFixed(1)}</div>` : ''}
        </div>
        <label class="text-sm text-[var(--color-text)] flex items-center gap-2">Default target
          <input type="number" min="0" max="100" step="any" inputmode="decimal" data-default-target class="${INPUT} w-24" value="${d.targets['*'] ?? 90}" aria-label="Default target grade in percent" /> %</label>
      </div>
      <div class="grid gap-4 grid-cols-1 lg:grid-cols-2">${forecasts.map(f => forecastCard(f, d)).join('')}</div>
      <p class="mt-4 text-xs text-[var(--color-muted)]">Forecasts treat the weights you enter as the whole course: grade = sum(score % × weight) ÷ sum(weight). Zero-weight work is ignored.</p>`;

    const setTarget = (key: string, raw: string): void => {
      const n = Number(raw);
      if (raw.trim() === '' || !Number.isFinite(n)) return;
      commit(x => (x.targets[key] = Math.min(100, Math.max(0, n))));
    };
    panel.querySelector<HTMLInputElement>('[data-default-target]')!.addEventListener('change', e => setTarget('*', (e.target as HTMLInputElement).value));
    panel.querySelectorAll<HTMLInputElement>('[data-target]').forEach(inp =>
      inp.addEventListener('change', () => setTarget(inp.dataset.target!, inp.value)),
    );
  }

  function forecastCard(f: SubjectForecast, d: CourseworkData): string {
    const { current, needed, target } = f;
    const band = current.percent === null ? null : gradeBand(current.percent);
    const remaining = d.assignments.filter(a => subjectKey(a.subject) === f.key && a.weight > 0 && !isGraded(a));
    let message: string;
    switch (needed.status) {
      case 'reachable': {
        const lines = remaining
          .slice(0, 5)
          .map(a => `<li>${esc(a.title)}: about ${pointsFor(needed.needed!, a.max)} / ${a.max}</li>`)
          .join('');
        message = `<p class="text-sm text-[var(--color-text)]">To finish on <strong>${esc(pct(target))}</strong>, average <strong>${esc(pct(needed.needed!))}</strong> across the ${needed.remainingCount} remaining assignment${needed.remainingCount === 1 ? '' : 's'} (${esc(pct(needed.remainingWeight))} of the weight).</p>
          <ul class="mt-2 text-xs text-[var(--color-muted)] list-disc pl-5 space-y-0.5">${lines}${remaining.length > 5 ? `<li>and ${remaining.length - 5} more</li>` : ''}</ul>`;
        break;
      }
      case 'secured':
        message = `<p class="text-sm text-[var(--color-success)]">Target secured. Even a zero on the remaining work keeps you at ${esc(pct(needed.minPossible!))}, above ${esc(pct(target))}.</p>`;
        break;
      case 'unreachable':
        message = `<p class="text-sm text-[var(--color-danger)]">Out of reach: full marks on everything left would give ${esc(pct(needed.maxPossible!))}, below your ${esc(pct(target))} target (you would need ${esc(pct(needed.needed!))}).</p>`;
        break;
      default:
        message =
          needed.maxPossible === null
            ? `<p class="text-sm text-[var(--color-muted)]">Give these assignments a weight above 0 to forecast this subject.</p>`
            : `<p class="text-sm text-[var(--color-text)]">All weighted work is graded. You finished on <strong>${esc(pct(needed.maxPossible))}</strong>, ${needed.maxPossible >= target ? 'meeting' : 'below'} your ${esc(pct(target))} target.</p>`;
    }
    return `<article class="card p-4 space-y-3" aria-label="${esc(f.subject)} forecast">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0"><h3 class="font-semibold text-[var(--color-text)] break-words">${esc(f.subject)}</h3>
          <p class="text-xs text-[var(--color-muted)]">${current.gradedCount} of ${f.total} graded</p></div>
        <div class="text-right shrink-0"><div class="text-xl font-semibold text-[var(--color-text)]">${current.percent === null ? '–' : esc(pct(current.percent))}</div>
          ${band ? `<div class="text-xs text-[var(--color-muted)]">${esc(band.letter)} · GPA ${band.gpa.toFixed(1)}</div>` : ''}</div>
      </div>
      ${current.percent === null ? '' : progressBar(current.percent, `${f.subject} current grade`)}
      <label class="text-sm text-[var(--color-text)] flex items-center gap-2">Target
        <input type="number" min="0" max="100" step="any" inputmode="decimal" data-target="${esc(f.key)}" class="${INPUT} w-24" value="${target}" aria-label="Target grade for ${esc(f.subject)} in percent" /> %</label>
      ${message}
      ${needed.weightsOff ? `<p class="text-xs text-[var(--color-warning)]">Weights add up to ${esc(pct(needed.totalWeight))}, not 100%. The forecast treats them as the whole course.</p>` : ''}
    </article>`;
  }

  // -------------------------------------------------------------------- library

  function renderLibrary(panel: HTMLElement, d: CourseworkData): void {
    const subjects = knownSubjects(d);
    // A deleted subject must not leave the filter stuck on nothing.
    if (resourceSubject && !subjects.some(s => subjectKey(s) === subjectKey(resourceSubject))) resourceSubject = '';
    panel.innerHTML = `
      <section aria-label="My resource library">
        <div class="flex flex-wrap items-center justify-between gap-3 mb-3">
          <h2 class="font-semibold text-[var(--color-text)]">My resource library</h2>
          <button class="btn-primary btn-sm" data-add><i data-lucide="plus" class="w-4 h-4"></i> Add resource</button>
        </div>
        <div class="flex flex-wrap gap-2 mb-3">
          <input type="search" data-q class="${INPUT} flex-1 basis-48" placeholder="Search saved links and notes" aria-label="Search resources" value="${esc(resourceQuery)}" />
          <select data-subject class="${INPUT} sm:w-48" aria-label="Filter by subject"><option value="">All subjects</option>${subjects
            .map(s => `<option value="${esc(s)}" ${subjectKey(s) === subjectKey(resourceSubject) && resourceSubject ? 'selected' : ''}>${esc(s)}</option>`)
            .join('')}</select>
        </div>
        <div data-list class="grid gap-3 grid-cols-1 md:grid-cols-2"></div>
      </section>`;
    panel.querySelector('[data-add]')!.addEventListener('click', () => openResourceDialog());
    const list = panel.querySelector<HTMLElement>('[data-list]')!;

    // Only the list is redrawn while typing, so the search box keeps focus.
    const draw = (): void => {
      const items = filterResources(d.resources, resourceQuery, resourceSubject);
      if (!items.length) {
        list.innerHTML = `<div class="md:col-span-2">${
          d.resources.length
            ? emptyState('search', 'No matches', 'Try a different search or subject filter.')
            : emptyState('bookmark', 'No resources yet', 'Save links and notes for each subject so they are one tap away.', '<button class="btn-primary" data-add-empty>Add resource</button>')
        }</div>`;
        list.querySelector('[data-add-empty]')?.addEventListener('click', () => openResourceDialog());
        icons();
        return;
      }
      list.innerHTML = items.map(resourceCard).join('');
      list.querySelectorAll<HTMLElement>('[data-view]').forEach(b => b.addEventListener('click', () => viewResource(d.resources.find(r => r.id === b.dataset.view))));
      list.querySelectorAll<HTMLElement>('[data-edit]').forEach(b => b.addEventListener('click', () => openResourceDialog(d.resources.find(r => r.id === b.dataset.edit))));
      list.querySelectorAll<HTMLElement>('[data-del]').forEach(b =>
        b.addEventListener('click', async () => {
          const r = d.resources.find(x => x.id === b.dataset.del);
          if (!r || !(await confirmDialog(`Delete "${r.title}" from your library?`, 'Delete'))) return;
          commit(x => (x.resources = x.resources.filter(y => y.id !== r.id)));
          toastSuccess('Resource deleted');
        }),
      );
      icons();
    };
    draw();
    panel.querySelector<HTMLInputElement>('[data-q]')!.addEventListener('input', e => {
      resourceQuery = (e.target as HTMLInputElement).value;
      draw();
    });
    panel.querySelector<HTMLSelectElement>('[data-subject]')!.addEventListener('change', e => {
      resourceSubject = (e.target as HTMLSelectElement).value;
      draw();
    });
  }

  function resourceCard(r: Resource): string {
    const preview = r.kind === 'link' ? r.url : r.content;
    return `<article class="card p-4 flex flex-col gap-2">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0"><h3 class="font-medium text-[var(--color-text)] break-words">${esc(r.title)}</h3>
          <div class="flex flex-wrap gap-1.5 mt-1"><span class="badge badge-accent">${esc(r.subject)}</span><span class="badge">${r.kind === 'link' ? 'Link' : 'Note'}</span></div></div>
        <div class="flex gap-1 shrink-0">
          <button class="btn-ghost btn-sm" data-edit="${esc(r.id)}" aria-label="Edit ${esc(r.title)}"><i data-lucide="pencil" class="w-4 h-4"></i></button>
          <button class="btn-ghost btn-sm" data-del="${esc(r.id)}" aria-label="Delete ${esc(r.title)}"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
        </div>
      </div>
      <p class="text-sm text-[var(--color-muted)] line-clamp-3 break-words">${esc(preview)}</p>
      <div class="flex gap-2 mt-auto">
        ${r.url ? `<a class="btn-secondary btn-sm" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer"><i data-lucide="external-link" class="w-4 h-4"></i> Open</a>` : ''}
        ${r.kind === 'note' ? `<button class="btn-secondary btn-sm" data-view="${esc(r.id)}">Read</button>` : ''}
      </div>
    </article>`;
  }

  function viewResource(r: Resource | undefined): void {
    if (!r) return;
    const dlg = openDialog(r.title);
    dlg.body.innerHTML = `<p class="text-xs text-[var(--color-muted)] mb-2">${esc(r.subject)}</p><pre class="whitespace-pre-wrap break-words text-sm text-[var(--color-text)] font-sans">${esc(r.content)}</pre>`;
  }

  function openResourceDialog(existing?: Resource): void {
    const dlg = openDialog(existing ? 'Edit resource' : 'Add resource');
    dlg.body.innerHTML = `<form class="space-y-3" novalidate>
      ${field('Title', `<input name="title" class="${INPUT}" maxlength="200" required value="${esc(existing?.title)}" placeholder="e.g. Chapter 5 notes" />`)}
      ${field('Subject', `<input name="subject" class="${INPUT}" maxlength="80" list="cw-res-subjects" value="${esc(existing?.subject)}" placeholder="e.g. Biology" />${subjectDatalist('cw-res-subjects')}`)}
      ${field('Link or note', `<textarea name="content" rows="5" class="${INPUT}" required placeholder="Paste a https:// link, or write a note">${esc(existing ? existing.url || existing.content : '')}</textarea>`, 'A single http(s) link is saved as a link; anything else is saved as a note.')}
      ${formActions(existing ? 'Save changes' : 'Save resource')}
    </form>`;
    const form = dlg.body.querySelector('form')!;
    form.querySelector('[data-cancel]')!.addEventListener('click', dlg.close);
    form.addEventListener('submit', e => {
      e.preventDefault();
      const f = new FormData(form);
      const r = validateResource({ title: String(f.get('title') ?? ''), subject: String(f.get('subject') ?? ''), content: String(f.get('content') ?? '') });
      if (!r.ok) {
        form.querySelector('[data-error]')!.textContent = r.error;
        return;
      }
      commit(d => {
        if (existing) d.resources = d.resources.map(x => (x.id === existing.id ? { ...x, ...r.value } : x));
        else d.resources.push({ id: uid('res'), createdAt: Date.now(), ...r.value });
      });
      dlg.close();
      toastSuccess(existing ? 'Resource updated' : 'Resource saved');
    });
  }

  // --------------------------------------------------------------------- places

  function renderPlaces(panel: HTMLElement, d: CourseworkData): void {
    panel.innerHTML = `
      <section aria-label="Study places">
        <div class="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div><h2 class="font-semibold text-[var(--color-text)]">Study places</h2><p class="text-sm text-[var(--color-muted)]">Your favourite spots to get work done</p></div>
          <button class="btn-primary btn-sm" data-add><i data-lucide="plus" class="w-4 h-4"></i> Add place</button>
        </div>
        <div data-list class="grid gap-3 grid-cols-1 md:grid-cols-2"></div>
      </section>`;
    panel.querySelector('[data-add]')!.addEventListener('click', () => openPlaceDialog());
    const list = panel.querySelector<HTMLElement>('[data-list]')!;
    if (!d.places.length) {
      list.innerHTML = `<div class="md:col-span-2">${emptyState('map-pin', 'No places saved', 'Add a library, cafe or quiet corner you like to study in.', '<button class="btn-primary" data-add-empty>Add place</button>')}</div>`;
      list.querySelector('[data-add-empty]')!.addEventListener('click', () => openPlaceDialog());
      return;
    }
    list.innerHTML = [...d.places].sort((a, b) => b.createdAt - a.createdAt).map(placeCard).join('');
    list.querySelectorAll<HTMLElement>('[data-edit]').forEach(b => b.addEventListener('click', () => openPlaceDialog(d.places.find(p => p.id === b.dataset.edit))));
    list.querySelectorAll<HTMLElement>('[data-del]').forEach(b =>
      b.addEventListener('click', async () => {
        const p = d.places.find(x => x.id === b.dataset.del);
        if (!p || !(await confirmDialog(`Remove "${p.name}" from your places?`, 'Remove'))) return;
        commit(x => (x.places = x.places.filter(y => y.id !== p.id)));
        toastSuccess('Place removed');
      }),
    );
  }

  function placeCard(p: Place): string {
    return `<article class="card p-4 space-y-2">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0"><h3 class="font-medium text-[var(--color-text)] break-words">${esc(p.name)}</h3><span class="badge badge-accent mt-1">${esc(p.type)}</span></div>
        <div class="flex gap-1 shrink-0">
          <button class="btn-ghost btn-sm" data-edit="${esc(p.id)}" aria-label="Edit ${esc(p.name)}"><i data-lucide="pencil" class="w-4 h-4"></i></button>
          <button class="btn-ghost btn-sm" data-del="${esc(p.id)}" aria-label="Remove ${esc(p.name)}"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
        </div>
      </div>
      ${p.address ? `<p class="text-sm text-[var(--color-text)] break-words flex items-start gap-2"><i data-lucide="map-pin" class="w-4 h-4 shrink-0 mt-0.5 text-[var(--color-muted)]"></i>${esc(p.address)}</p>` : ''}
      ${p.notes ? `<p class="text-sm text-[var(--color-muted)] break-words">${esc(p.notes)}</p>` : ''}
      ${p.url ? `<a class="btn-secondary btn-sm" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer"><i data-lucide="external-link" class="w-4 h-4"></i> Open link</a>` : ''}
    </article>`;
  }

  function openPlaceDialog(existing?: Place): void {
    const dlg = openDialog(existing ? 'Edit place' : 'Add place');
    const types = existing && !(PLACE_TYPES as readonly string[]).includes(existing.type) ? [...PLACE_TYPES, existing.type] : [...PLACE_TYPES];
    dlg.body.innerHTML = `<form class="space-y-3" novalidate>
      ${field('Name', `<input name="name" class="${INPUT}" maxlength="120" required value="${esc(existing?.name)}" placeholder="e.g. Central Library, floor 3" />`)}
      ${field('Type', `<select name="type" class="${INPUT}">${types.map(t => `<option ${(existing?.type ?? 'Library') === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`)}
      ${field('Address (optional)', `<input name="address" class="${INPUT}" maxlength="300" value="${esc(existing?.address)}" />`)}
      ${field('Notes (optional)', `<textarea name="notes" rows="3" class="${INPUT}" maxlength="1000" placeholder="Opening hours, noise level, Wi-Fi…">${esc(existing?.notes)}</textarea>`)}
      ${field('Link (optional)', `<input name="url" type="url" class="${INPUT}" value="${esc(existing?.url)}" placeholder="https://" />`)}
      ${formActions(existing ? 'Save changes' : 'Add place')}
    </form>`;
    const form = dlg.body.querySelector('form')!;
    form.querySelector('[data-cancel]')!.addEventListener('click', dlg.close);
    form.addEventListener('submit', e => {
      e.preventDefault();
      const f = new FormData(form);
      const get = (k: string): string => String(f.get(k) ?? '');
      const r = validatePlace({ name: get('name'), type: get('type'), address: get('address'), notes: get('notes'), url: get('url') });
      if (!r.ok) {
        form.querySelector('[data-error]')!.textContent = r.error;
        return;
      }
      commit(d => {
        if (existing) d.places = d.places.map(x => (x.id === existing.id ? { ...x, ...r.value } : x));
        else d.places.push({ id: uid('pl'), createdAt: Date.now(), ...r.value });
      });
      dlg.close();
      toastSuccess(existing ? 'Place updated' : 'Place added');
    });
  }

  render();
  void load();
  return root;
}
