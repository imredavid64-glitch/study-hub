/** Performance Coach: insights computed from state.sessions (+ reflections). Always on-device. */
import { state } from '../../core/state.js';
import { esc } from '../../core/util.js';
import { emptyState, html, icons } from '../../ui/kit.js';
import { computeInsights } from './insights.js';
import { HINT, formatMinutes, type CoachCtx } from './ui.js';

const stat = (label: string, value: string): string =>
  `<div class="rounded-lg bg-[var(--color-panel)] border border-[var(--color-border)] p-3 text-center"><div class="text-xl font-semibold text-[var(--color-text)]">${esc(value)}</div><div class="${HINT}">${esc(label)}</div></div>`;

export function insightsView(ctx: CoachCtx): HTMLElement {
  const root = html(`<div class="space-y-4"></div>`);

  function render(): void {
    const sessions = state.getState().sessions;
    const i = computeInsights(sessions, { reflections: ctx.getReflections() });
    if (!i.totalSessions) {
      root.innerHTML = `<div class="card p-4">${emptyState('line-chart', 'No sessions to analyse yet', 'Log a study session in the Sessions tab and the coach will find your best time of day, subject balance and next steps.')}</div>`;
      icons();
      return;
    }
    const maxBucket = Math.max(1, ...i.buckets.map(b => b.avgQuality));
    root.innerHTML = `
      <div class="grid grid-cols-2 md:grid-cols-5 gap-2">
        ${stat('Sessions', String(i.totalSessions))}
        ${stat('Total study time', formatMinutes(i.totalMinutes))}
        ${stat('Avg focus', `${i.avgQuality}/10`)}
        ${stat('Current streak', `${i.currentStreak} day${i.currentStreak === 1 ? '' : 's'}`)}
        ${stat('Longest streak', `${i.longestStreak} day${i.longestStreak === 1 ? '' : 's'}`)}
      </div>
      <div class="card p-4">
        <h2 class="font-semibold text-[var(--color-text)] mb-2">Next actions</h2>
        <ol class="list-decimal pl-5 space-y-1.5 text-sm text-[var(--color-text)]">${i.nextActions.map(a => `<li>${esc(a)}</li>`).join('')}</ol>
        <p class="${HINT} mt-2">Calculated on your device from your logged sessions${ctx.getReflections().length ? ' and reflections' : ''}. No AI involved.</p>
      </div>
      <div class="grid gap-4 md:grid-cols-2">
        <div class="card p-4">
          <h2 class="font-semibold text-[var(--color-text)] mb-1">Best time of day</h2>
          <p class="${HINT} mb-3">${i.bestBucket ? `You focus best in the ${esc(i.bestBucket.bucket)}.` : 'Needs at least 2 sessions in the same part of the day.'}</p>
          <div class="space-y-2">${i.buckets
            .map(
              b => `<div><div class="flex justify-between text-sm"><span class="text-[var(--color-text)]">${esc(b.label)}</span><span class="${HINT}">${b.sessions ? `${b.avgQuality}/10 · ${b.sessions} session${b.sessions === 1 ? '' : 's'} · ${formatMinutes(b.minutes)}` : 'no sessions'}</span></div>
              <div class="h-2 rounded-full bg-[var(--color-border)] overflow-hidden mt-1"><div class="h-full rounded-full bg-[var(--color-accent)]" style="width:${Math.round((b.avgQuality / maxBucket) * 100)}%"></div></div></div>`,
            )
            .join('')}</div>
        </div>
        <div class="card p-4">
          <h2 class="font-semibold text-[var(--color-text)] mb-1">Subject balance</h2>
          <p class="${HINT} mb-3">Last 7 days: ${formatMinutes(i.minutesLast7)}${i.minutesPrev7 ? ` (the week before: ${formatMinutes(i.minutesPrev7)})` : ''}</p>
          <div class="space-y-2">${i.subjects
            .slice(0, 8)
            .map(
              s => `<div><div class="flex justify-between text-sm"><span class="text-[var(--color-text)] truncate pr-2">${esc(s.subject)}</span><span class="${HINT} shrink-0">${s.share}% · ${formatMinutes(s.minutes)} · ${s.daysSince === 0 ? 'today' : `${s.daysSince}d ago`}</span></div>
              <div class="h-2 rounded-full bg-[var(--color-border)] overflow-hidden mt-1"><div class="h-full rounded-full bg-[var(--color-accent)]" style="width:${s.share}%"></div></div></div>`,
            )
            .join('')}</div>
        </div>
      </div>`;
    icons();
  }

  render();
  // Panels stay in the DOM (just hidden) while the page is open, so a detached
  // root means the user left the page: drop the subscription then.
  let attached = false;
  const off = state.subscribe(() => {
    if (root.isConnected) {
      attached = true;
      render();
    } else if (attached) off();
  });
  ctx.onReflections(() => render());
  return root;
}
