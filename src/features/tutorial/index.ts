/**
 * First-run Quick Tips: a short, dismissible step dialog. Shown once after
 * onboarding (the 'seen' flag lives in the 'misc' db collection) and
 * re-openable from the keyboard shortcuts dialog.
 */
import { state } from '../../core/state.js';
import { router } from '../../core/router.js';
import { esc } from '../../core/util.js';
import { openDialog } from '../../ui/kit.js';
import { createIcons } from '../../ui/icons.js';
import { TUTORIAL_STEPS, clampStep, hasSeenTutorial, markTutorialSeen } from './steps.js';

let active = false;

/** Open the tour from the first step. Closing it (finish, skip, Esc, backdrop) marks it as seen. */
export function openTutorial(): void {
  if (active) return;
  active = true;
  let i = 0;
  const d = openDialog('Quick tips', {
    onClose: () => {
      active = false;
      void markTutorialSeen();
    },
  });

  function render(): void {
    const step = TUTORIAL_STEPS[i];
    const last = i === TUTORIAL_STEPS.length - 1;
    d.body.innerHTML = `
      <div class="flex items-start gap-3">
        <div class="w-10 h-10 rounded-xl bg-[var(--color-accent-soft)] flex items-center justify-center shrink-0">
          <i data-lucide="${esc(step.icon)}" class="w-5 h-5 text-[var(--color-accent)]"></i>
        </div>
        <div class="min-w-0">
          <h3 class="font-semibold text-[var(--color-text)]">${esc(step.title)}</h3>
          <p class="text-sm text-[var(--color-muted)] mt-1">${esc(step.body)}</p>
          ${step.go ? `<button type="button" class="btn-ghost btn-sm mt-2" data-go>${esc(step.go.label)}</button>` : ''}
        </div>
      </div>
      <div class="flex items-center justify-between gap-2 mt-5 pt-4 border-t border-[var(--color-border)]">
        <span class="text-xs text-[var(--color-muted)]" aria-live="polite">${i + 1} of ${TUTORIAL_STEPS.length}</span>
        <div class="flex flex-wrap justify-end gap-2">
          ${last ? '' : '<button type="button" class="btn-ghost btn-sm" data-skip>Skip</button>'}
          ${i > 0 ? '<button type="button" class="btn-secondary btn-sm" data-back>Back</button>' : ''}
          <button type="button" class="btn-primary btn-sm" data-next data-autofocus>${last ? 'Done' : 'Next'}</button>
        </div>
      </div>`;
    createIcons();
    d.body.querySelector('[data-skip]')?.addEventListener('click', () => d.close());
    d.body.querySelector('[data-back]')?.addEventListener('click', () => {
      i = clampStep(i - 1);
      render();
    });
    d.body.querySelector('[data-next]')?.addEventListener('click', () => {
      if (last) return d.close();
      i = clampStep(i + 1);
      render();
    });
    d.body.querySelector('[data-go]')?.addEventListener('click', () => {
      const tab = step.go!.tab;
      d.close();
      router.navigate(tab);
    });
    (d.body.querySelector('[data-next]') as HTMLElement | null)?.focus();
  }
  render();
}

/** Show the tour once, after onboarding is finished. Safe to call on every Today render. */
export async function maybeStartTutorial(): Promise<void> {
  if (active || state.getState().onboardingStep < 3) return;
  if (await hasSeenTutorial()) return;
  openTutorial();
}
