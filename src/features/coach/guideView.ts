/** Study Guide Generator and Study Planner Generator, both with Markdown export. */
import { esc, todayKey } from '../../core/util.js';
import { html, icons, toastError, toastInfo, toastSuccess } from '../../ui/kit.js';
import { generateStructured, type GenMode } from './generate.js';
import {
  DEPTHS,
  INTENSITIES,
  MAX_PLAN_DAYS,
  buildGuidePrompt,
  buildPlanPrompt,
  generateStudyGuideHeuristic,
  generateStudyPlanHeuristic,
  parseStudyGuideAI,
  parseStudyPlanAI,
  parseTopics,
  studyGuideToMarkdown,
  studyPlanToMarkdown,
  type Depth,
  type GuideInput,
  type Intensity,
  type PlanInput,
  type StudyGuide,
  type StudyPlan,
} from './guide.js';
import { markdownFilename } from './markdown.js';
import { FIELD, HINT, LABEL, bulletList, busy, downloadText, modeBadge, type CoachCtx } from './ui.js';

const PHASE_STYLE: Record<string, string> = {
  learn: 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]',
  practice: 'bg-[var(--color-border)] text-[var(--color-text)]',
  review: 'bg-[var(--color-border)] text-[var(--color-text)]',
  mock: 'bg-[var(--color-accent)] text-white',
};

function guideHtml(g: StudyGuide, mode: GenMode, note?: string): string {
  return `<div class="space-y-4" data-result>
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div class="min-w-0"><h3 class="text-lg font-semibold text-[var(--color-text)]">${esc(g.topic)}</h3>${g.subject ? `<div class="${HINT}">${esc(g.subject)}</div>` : ''}</div>
      <button type="button" class="btn-secondary btn-sm" data-export><i data-lucide="download" class="w-4 h-4"></i>Export .md</button>
    </div>
    <div>${modeBadge(mode, note)}</div>
    ${g.overview ? `<p class="text-sm text-[var(--color-text)]">${esc(g.overview)}</p>` : ''}
    ${g.outline.length ? `<div><h4 class="text-sm font-semibold text-[var(--color-text)] mb-2">Outline</h4><div class="space-y-3">${g.outline
      .map(s => `<div><div class="text-sm font-medium text-[var(--color-text)]">${esc(s.heading)}</div>${bulletList(s.points)}</div>`)
      .join('')}</div></div>` : ''}
    ${g.keyTerms.length ? `<div><h4 class="text-sm font-semibold text-[var(--color-text)] mb-2">Key terms</h4><dl class="space-y-1.5 text-sm">${g.keyTerms
      .map(t => `<div><dt class="inline font-medium text-[var(--color-text)]">${esc(t.term)}:</dt> <dd class="inline text-[var(--color-muted)]">${esc(t.definition)}</dd></div>`)
      .join('')}</dl></div>` : ''}
    ${g.practiceQuestions.length ? `<div><h4 class="text-sm font-semibold text-[var(--color-text)] mb-2">Practice questions</h4><ol class="list-decimal pl-5 space-y-2 text-sm">${g.practiceQuestions
      .map(q => `<li class="text-[var(--color-text)]">${esc(q.question)}<details class="mt-1"><summary class="cursor-pointer text-[var(--color-accent)]">Show answer</summary><p class="mt-1 text-[var(--color-muted)]">${esc(q.answer)}</p></details></li>`)
      .join('')}</ol></div>` : ''}
    ${g.tips.length ? `<div><h4 class="text-sm font-semibold text-[var(--color-text)] mb-1">Study tips</h4>${bulletList(g.tips)}</div>` : ''}
  </div>`;
}

function planHtml(p: StudyPlan, mode: GenMode, note?: string): string {
  return `<div class="space-y-4" data-result>
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div><h3 class="text-lg font-semibold text-[var(--color-text)]">${esc(p.subject)} plan</h3><div class="${HINT}">${p.days.length} day${p.days.length === 1 ? '' : 's'} · about ${p.totalHours} hours</div></div>
      <button type="button" class="btn-secondary btn-sm" data-export><i data-lucide="download" class="w-4 h-4"></i>Export .md</button>
    </div>
    <div>${modeBadge(mode, note)}</div>
    <ol class="space-y-2">${p.days
      .map(
        d => `<li class="rounded-lg border border-[var(--color-border)] p-3">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-sm font-semibold text-[var(--color-text)]">Day ${d.day}${d.date ? ` · ${esc(d.date)}` : ''}</span>
            <span class="px-2 py-0.5 rounded-full text-xs ${PHASE_STYLE[d.phase] ?? PHASE_STYLE.review}">${esc(d.phase)}</span>
            <span class="${HINT} ml-auto">${d.minutes} min</span>
          </div>
          <div class="text-sm font-medium text-[var(--color-text)] mt-1">${esc(d.title)}</div>
          <p class="${HINT}">${esc(d.focus)}</p>
          <ul class="list-disc pl-5 mt-1 text-sm text-[var(--color-text)] space-y-0.5">${d.activities.map(a => `<li>${esc(a.label)} <span class="${HINT}">(${a.minutes} min)</span></li>`).join('')}</ul>
        </li>`,
      )
      .join('')}</ol>
    ${p.tips.length ? `<div><h4 class="text-sm font-semibold text-[var(--color-text)] mb-1">Tips</h4>${bulletList(p.tips)}</div>` : ''}
  </div>`;
}

export function guideView(ctx: CoachCtx): HTMLElement {
  const root = html(`<div class="grid gap-4 lg:grid-cols-2">
    <div class="space-y-4">
      <form class="card p-4 space-y-3" data-guide-form>
        <h2 class="font-semibold text-[var(--color-text)]">Study guide generator</h2>
        <div class="grid gap-3 sm:grid-cols-2">
          <label class="${LABEL}">Topic<input name="topic" maxlength="120" class="${FIELD}" placeholder="e.g. Photosynthesis" /></label>
          <label class="${LABEL}">Subject (optional)<input name="subject" maxlength="80" class="${FIELD}" placeholder="e.g. Biology" /></label>
        </div>
        <label class="${LABEL}">Your notes (optional)
          <textarea name="notes" rows="7" class="${FIELD}" placeholder="Paste notes to build the guide from your own material. Leave empty for a topic framework."></textarea>
        </label>
        <div class="flex flex-wrap items-end justify-between gap-2">
          <label class="${LABEL}">Depth<select name="depth" class="${FIELD}">${DEPTHS.map(d => `<option value="${d.id}"${d.id === 'standard' ? ' selected' : ''}>${esc(d.label)}</option>`).join('')}</select></label>
          <button type="submit" class="btn-primary"><i data-lucide="wand-2" class="w-4 h-4"></i>Generate guide</button>
        </div>
      </form>
      <form class="card p-4 space-y-3" data-plan-form>
        <h2 class="font-semibold text-[var(--color-text)]">Study planner generator</h2>
        <label class="${LABEL}">Subject<input name="subject" maxlength="80" required class="${FIELD}" placeholder="e.g. Chemistry exam" /></label>
        <label class="${LABEL}">Topics (comma or line separated)
          <textarea name="topics" rows="3" class="${FIELD}" placeholder="Acids and bases, Rates of reaction, Organic chemistry"></textarea>
        </label>
        <div class="grid gap-3 grid-cols-2 sm:grid-cols-4">
          <label class="${LABEL}">Days<input type="number" name="days" min="1" max="${MAX_PLAN_DAYS}" value="7" class="${FIELD}" /></label>
          <label class="${LABEL}">Hours/day<input type="number" name="hours" min="0.25" max="12" step="0.25" value="1.5" class="${FIELD}" /></label>
          <label class="${LABEL}">Intensity<select name="intensity" class="${FIELD}">${INTENSITIES.map(i => `<option value="${i.id}"${i.id === 'moderate' ? ' selected' : ''}>${esc(i.label)}</option>`).join('')}</select></label>
          <label class="${LABEL}">Start<input type="date" name="start" value="${esc(todayKey())}" class="${FIELD}" /></label>
        </div>
        <div class="flex justify-end"><button type="submit" class="btn-primary"><i data-lucide="calendar-range" class="w-4 h-4"></i>Generate plan</button></div>
      </form>
    </div>
    <div class="card p-4" data-output><p class="${HINT}">Your guide or plan appears here. Both work offline; AI is used only when it is on and reachable, and every result is labelled.</p></div>
  </div>`);
  const out = root.querySelector<HTMLElement>('[data-output]')!;
  let exportFn: (() => void) | null = null;
  let controller: AbortController | null = null;

  const signal = (): AbortSignal => {
    controller?.abort();
    controller = new AbortController();
    return controller.signal;
  };

  root.querySelector<HTMLFormElement>('[data-guide-form]')!.addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    const fd = new FormData(form);
    const input: GuideInput = {
      topic: String(fd.get('topic') ?? '').trim(),
      subject: String(fd.get('subject') ?? '').trim(),
      notes: String(fd.get('notes') ?? ''),
      depth: String(fd.get('depth')) as Depth,
    };
    if (!input.topic && !input.notes?.trim()) return void toastInfo('Enter a topic or paste some notes.');
    const restore = busy(form.querySelector<HTMLButtonElement>('button[type="submit"]')!, 'Generating...');
    try {
      const r = await generateStructured<StudyGuide>({
        useAI: ctx.useAI(),
        prompt: buildGuidePrompt(input),
        parse: raw => parseStudyGuideAI(raw, input),
        fallback: () => generateStudyGuideHeuristic(input),
        maxTokens: 3000,
        signal: signal(),
      });
      out.innerHTML = guideHtml(r.value, r.mode, r.note);
      exportFn = () => downloadText(markdownFilename(r.value.topic), studyGuideToMarkdown(r.value));
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) toastError('Could not generate the guide');
    } finally {
      restore();
      icons();
    }
  });

  root.querySelector<HTMLFormElement>('[data-plan-form]')!.addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    const fd = new FormData(form);
    const input: PlanInput = {
      subject: String(fd.get('subject') ?? '').trim(),
      topics: parseTopics(String(fd.get('topics') ?? '')),
      days: parseInt(String(fd.get('days')), 10) || 7,
      hoursPerDay: parseFloat(String(fd.get('hours'))) || 1,
      intensity: String(fd.get('intensity')) as Intensity,
      startDate: String(fd.get('start') ?? '') || undefined,
    };
    if (!input.subject) return void toastInfo('Enter a subject.');
    const restore = busy(form.querySelector<HTMLButtonElement>('button[type="submit"]')!, 'Generating...');
    try {
      const r = await generateStructured<StudyPlan>({
        useAI: ctx.useAI(),
        prompt: buildPlanPrompt(input),
        parse: raw => parseStudyPlanAI(raw, input),
        fallback: () => generateStudyPlanHeuristic(input),
        maxTokens: 4000,
        signal: signal(),
      });
      out.innerHTML = planHtml(r.value, r.mode, r.note);
      exportFn = () => downloadText(markdownFilename(`${r.value.subject}-plan`, 'study-plan'), studyPlanToMarkdown(r.value));
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) toastError('Could not generate the plan');
    } finally {
      restore();
      icons();
    }
  });

  out.addEventListener('click', e => {
    if (!(e.target as HTMLElement).closest('[data-export]') || !exportFn) return;
    try {
      exportFn();
      toastSuccess('Markdown file saved');
    } catch {
      toastError('Could not export the file');
    }
  });
  return root;
}
