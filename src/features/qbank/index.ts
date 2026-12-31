/**
 * Question Banks + Study Map.
 *  - Banks: curated exam banks (SAT, IB, GCSE, AP, A-Level, general) with practice + per-bank progress
 *  - Online: Open Trivia questions via the existing services/questionBank.ts
 *  - My banks: create, import (JSON/CSV paste) and export your own banks
 *  - Progress: per-bank results and weak questions
 *  - Study Map: directory of exam centres, libraries and study places
 * The curated data and the places data are dynamic imports, so they load only with this feature.
 */
import { icons, pageHeader, emptyState, toastError } from '../../ui/kit.js';
import { Tabs } from '../../ui/components/Tabs.js';
import { bankFromSeed, recordSession, type Bank, type ProgressMap } from './banks.js';
import { qbankStore } from './store.js';
import { runPractice, type PracticeSource } from './practice.js';
import { renderBrowse, renderMine, renderOnline, renderProgress, type Ctx } from './views.js';
import { renderMap } from './mapview.js';

type TabId = 'banks' | 'online' | 'mine' | 'progress' | 'map';

const TABS = [
  { id: 'banks', label: 'Banks', icon: 'library' },
  { id: 'online', label: 'Online', icon: 'globe' },
  { id: 'mine', label: 'My banks', icon: 'pencil' },
  { id: 'progress', label: 'Progress', icon: 'trending-up' },
  { id: 'map', label: 'Study map', icon: 'map-pin' },
];

export function qbankFeature(): HTMLElement {
  const root = document.createElement('div');
  root.id = 'qbank-feature';
  root.className = 'h-full overflow-y-auto';

  let tab: TabId = 'banks';
  let curated: Bank[] = [];
  let custom: Bank[] = [];
  let progressMap: ProgressMap = {};
  let loaded = false;
  let loadFailed = false;

  const ctx: Ctx = {
    get curated() { return curated; },
    get custom() { return custom; },
    get progress() { return progressMap; },
    practice: startPractice,
    saveCustom: async () => { await qbankStore.saveCustomBanks(custom); },
    saveProgress: async () => { await qbankStore.saveProgress(progressMap); },
    rerender: () => render(),
  };

  root.innerHTML = '<div class="p-4 sm:p-6 text-sm text-[var(--color-muted)]" role="status">Loading question banks...</div>';
  void load();
  return root;

  async function load(): Promise<void> {
    try {
      const [data, c, p] = await Promise.all([
        import('../../data/qbank-curated.js'),
        qbankStore.loadCustomBanks(),
        qbankStore.loadProgress(),
      ]);
      curated = data.CURATED_BANKS.map(bankFromSeed);
      custom = c;
      progressMap = p;
      loaded = true;
    } catch {
      loadFailed = true;
      toastError('Could not load the question banks');
    }
    render();
  }

  function render(): void {
    if (loadFailed) {
      root.innerHTML = `<div class="p-4 sm:p-6">${emptyState('alert-triangle', 'Could not load question banks', 'Reload the page and try again.')}</div>`;
      icons();
      return;
    }
    if (!loaded) return;
    root.innerHTML = `
      <div class="p-4 sm:p-6 space-y-4 max-w-6xl mx-auto">
        ${pageHeader('Question banks', 'Practise curated exam questions, your own banks and online trivia, and find places to study.')}
        <div data-tabs class="overflow-x-auto"></div>
        <div data-panel></div>
      </div>`;
    const tabsHost = root.querySelector<HTMLElement>('[data-tabs]')!;
    tabsHost.appendChild(
      Tabs({
        tabs: TABS,
        activeTab: tab,
        variant: 'segmented',
        onChange: id => {
          tab = id as TabId;
          render();
        },
      }),
    );
    const panel = root.querySelector<HTMLElement>('[data-panel]')!;
    switch (tab) {
      case 'banks': renderBrowse(panel, ctx); break;
      case 'online': renderOnline(panel, ctx); break;
      case 'mine': renderMine(panel, ctx); break;
      case 'progress': renderProgress(panel, ctx); break;
      case 'map':
        void renderMap(panel); // writes into `panel`; harmless if the user has already moved on
        break;
    }
    icons();
  }

  function startPractice(src: PracticeSource): void {
    root.innerHTML = '<div class="p-4 sm:p-6"><div data-session></div></div>';
    const host = root.querySelector<HTMLElement>('[data-session]')!;
    root.scrollTop = 0;
    runPractice(host, src, {
      onExit: () => render(),
      onFinished: async (outcomes, total, percent) => {
        if (!src.bankId) return;
        progressMap = { ...progressMap, [src.bankId]: recordSession(progressMap[src.bankId], outcomes, total, percent) };
        try {
          await qbankStore.saveProgress(progressMap);
        } catch {
          toastError('Could not save your progress');
        }
      },
    });
  }
}
