/**
 * Coach: daily reflection, essay feedback, performance insights, study guide
 * and planner generators, session log and a PDF coach. Every generator has a
 * deterministic on-device fallback; AI is used only when enabled and reachable,
 * and each result says which one produced it.
 */
import { html, icons, pageHeader, toastError } from '../../ui/kit.js';
import { Tabs, type Tab } from '../../ui/components/Tabs.js';
import { essayView } from './essayView.js';
import { guideView } from './guideView.js';
import { insightsView } from './insightsView.js';
import { pdfView } from './pdfView.js';
import { reflectionView } from './reflectionView.js';
import type { Reflection } from './reflection.js';
import { sessionsView } from './sessionsView.js';
import { coachStore } from './store.js';
import { aiAllowed, type CoachCtx } from './ui.js';

const TAB_LIST: Tab[] = [
  { id: 'insights', label: 'Performance', icon: 'trending-up' },
  { id: 'sessions', label: 'Sessions', icon: 'clock' },
  { id: 'reflect', label: 'Reflection', icon: 'book-heart' },
  { id: 'essay', label: 'Essay', icon: 'file-pen-line' },
  { id: 'guide', label: 'Guide & planner', icon: 'wand-2' },
  { id: 'pdf', label: 'PDF coach', icon: 'file-text' },
];

export function coachFeature(): HTMLElement {
  const root = html(`<section id="coach-feature" class="space-y-4">
    ${pageHeader(
      'Coach',
      'Reflect, get feedback on your writing, build study guides and plans, and see what your sessions say about how you study.',
      `<label class="inline-flex items-center gap-2 text-sm text-[var(--color-text)] cursor-pointer">
        <input type="checkbox" data-ai class="accent-[var(--color-accent)]" checked />Use AI when available
      </label>`,
    )}
    <div class="overflow-x-auto pb-1" data-tabs></div>
    <div data-panels></div>
  </section>`);
  const tabsEl = root.querySelector<HTMLElement>('[data-tabs]')!;
  const panelsEl = root.querySelector<HTMLElement>('[data-panels]')!;
  const aiToggle = root.querySelector<HTMLInputElement>('[data-ai]')!;

  let aiPref = true;
  let reflections: Reflection[] = [];
  const listeners = new Set<(list: Reflection[]) => void>();

  const ctx: CoachCtx = {
    useAI: () => aiAllowed(aiPref),
    getReflections: () => reflections,
    setReflections(list) {
      reflections = list;
      listeners.forEach(cb => cb(list));
    },
    onReflections(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };

  const builders: Record<string, () => HTMLElement> = {
    insights: () => insightsView(ctx),
    sessions: () => sessionsView(),
    reflect: () => reflectionView(ctx),
    essay: () => essayView(ctx),
    guide: () => guideView(ctx),
    pdf: () => pdfView(ctx),
  };
  const panels = new Map<string, HTMLElement>();
  let active = 'insights';

  /** Panels are built on first visit and then only hidden, so typed text and results survive tab switches. */
  function show(id: string): void {
    active = id;
    if (!panels.has(id)) {
      const panel = builders[id]();
      panel.setAttribute('role', 'tabpanel');
      panel.id = `panel-${id}`;
      panels.set(id, panel);
      panelsEl.appendChild(panel);
    }
    panels.forEach((el, key) => (el.hidden = key !== id));
    // Tabs keeps no state of its own: rebuild it with the new active tab.
    tabsEl.replaceChildren(Tabs({ tabs: TAB_LIST, activeTab: active, onChange: show, variant: 'pills', className: 'min-w-max' }));
    icons();
  }

  aiToggle.addEventListener('change', () => {
    aiPref = aiToggle.checked;
    coachStore.savePrefs({ useAI: aiPref }).catch(() => toastError('Could not save the AI preference'));
  });

  show(active);

  // Saved preferences and reflections load asynchronously; panels pick them up via ctx.
  void coachStore
    .loadPrefs()
    .then(p => {
      aiPref = p.useAI;
      aiToggle.checked = aiPref;
    })
    .catch(() => undefined);
  void coachStore
    .loadReflections()
    .then(list => {
      // Keep anything saved while the load was in flight.
      ctx.setReflections(reflections.length ? reflections : list);
    })
    .catch(() => undefined);

  return root;
}
