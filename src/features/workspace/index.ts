/**
 * Workspace tab shell - manages Pages, Calendar, Notes Board, Whiteboard, Habits & Focus views.
 * Lazy-mounts each view on first activation, remembers last section, supports ?view= param.
 */

import { html, icons } from '../../ui/kit.js';
import { progress } from '../../core/progress.js';
import { router } from '../../core/router.js';
import { keepView } from './keep.js';
import { boardView } from './board.js';
import { habitsView } from './habits.js';
import { pagesView } from './pages.js';
import { calendarView } from './calendar.js';

// ============================================================
// TYPES
// ============================================================

type WorkspaceView = 'pages' | 'calendar' | 'keep' | 'board' | 'habits';

interface ViewConfig {
  id: WorkspaceView;
  label: string;
  icon: string;
  loader: () => Promise<HTMLElement>;
}

const VIEWS: ViewConfig[] = [
  { id: 'pages', label: 'Pages', icon: 'file-text', loader: pagesView },
  { id: 'calendar', label: 'Calendar', icon: 'calendar', loader: calendarView },
  { id: 'keep', label: 'Notes Board', icon: 'sticky-note', loader: () => Promise.resolve(keepView()) },
  { id: 'board', label: 'Whiteboard', icon: 'whiteboard', loader: () => Promise.resolve(boardView()) },
  { id: 'habits', label: 'Habits & Focus', icon: 'target', loader: () => Promise.resolve(habitsView()) },
];

// ============================================================
// STATE
// ============================================================

let tabListEl: HTMLElement | null = null;
let contentEl: HTMLElement | null = null;
let mountedViews = new Map<WorkspaceView, HTMLElement>();
let currentView: WorkspaceView = 'pages';
let cleanupFns: (() => void)[] = [];

// ============================================================
// MAIN FEATURE EXPORT
// ============================================================

export function workspaceFeature(): HTMLElement {
  const root = html(`
    <div class="workspace-feature h-full flex flex-col" role="region" aria-label="Workspace">
      <!-- Tab Bar -->
      <div class="flex-shrink-0 border-b border-[var(--color-border)] bg-[var(--color-panel)]">
        <div role="tablist" id="workspace-tabs" class="flex overflow-x-auto px-2" aria-label="Workspace views"></div>
      </div>

      <!-- Content Area -->
      <main id="workspace-content" class="flex-1 overflow-hidden relative" role="tabpanel"></main>
    </div>
  `);

  tabListEl = root.querySelector('#workspace-tabs')!;
  contentEl = root.querySelector('#workspace-content')!;

  // Render tab bar
  renderTabBar();

  // Determine initial view from URL or saved preference
  const initialView = getInitialView();

  // Mount initial view
  switchView(initialView);

  // Setup keyboard navigation for tabs
  setupTabKeyboardNavigation();

  icons();
  return root;
}

// ============================================================
// TAB BAR RENDERING
// ============================================================

function renderTabBar(): void {
  if (!tabListEl) return;

  tabListEl.innerHTML = VIEWS.map(view => `
    <button role="tab"
      aria-selected="${view.id === currentView}"
      aria-controls="workspace-panel-${view.id}"
      id="workspace-tab-${view.id}"
      class="workspace-tab px-4 py-2.5 text-sm font-medium text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-card)] transition-colors whitespace-nowrap relative
        ${view.id === currentView ? 'text-[var(--color-accent)]' : ''}"
      data-view="${view.id}">
      <i data-lucide="${view.icon}" class="w-4 h-4 inline-block mr-2"></i>
      ${view.label}
      ${view.id === currentView ? '<span class="absolute bottom-0 left-4 right-4 h-0.5 bg-[var(--color-accent)] rounded-full"></span>' : ''}
    </button>
  `).join('');

  // Add click listeners
  tabListEl.querySelectorAll<HTMLElement>('.workspace-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      const viewId = tab.dataset.view as WorkspaceView;
      switchView(viewId);
    });
  });

  icons();
}

// ============================================================
// VIEW SWITCHING
// ============================================================

async function switchView(viewId: WorkspaceView): Promise<void> {
  if (viewId === currentView) return;

  // Run cleanup for previous view
  runCleanup();

  // Update tab bar
  tabListEl?.querySelectorAll<HTMLElement>('.workspace-tab').forEach(tab => {
    const isActive = tab.dataset.view === viewId;
    tab.setAttribute('aria-selected', isActive.toString());
    tab.classList.toggle('text-[var(--color-accent)]', isActive);
    tab.classList.toggle('text-[var(--color-muted)]', !isActive);

    // Update indicator
    let indicator = tab.querySelector('.tab-indicator');
    if (isActive && !indicator) {
      indicator = document.createElement('span');
      indicator.className = 'tab-indicator absolute bottom-0 left-4 right-4 h-0.5 bg-[var(--color-accent)] rounded-full';
      tab.appendChild(indicator);
    } else if (!isActive && indicator) {
      indicator.remove();
    }
  });

  // Lazy mount the new view
  let viewEl = mountedViews.get(viewId);
  if (!viewEl) {
    const viewConfig = VIEWS.find(v => v.id === viewId);
    if (viewConfig) {
      viewEl = await viewConfig.loader();
      viewEl.id = `workspace-panel-${viewId}`;
      viewEl.setAttribute('role', 'tabpanel');
      viewEl.setAttribute('aria-labelledby', `workspace-tab-${viewId}`);
      viewEl.className = 'h-full w-full overflow-auto';
      mountedViews.set(viewId, viewEl);
    }
  }

  // Swap content
  if (contentEl && viewEl) {
    contentEl.innerHTML = '';
    contentEl.appendChild(viewEl);
  }

  currentView = viewId;

  // Save preference
  progress.moduleSet('workspace_last_view', viewId);

  // Update URL without triggering navigation
  updateURL(viewId);

  icons();
}

function runCleanup(): void {
  for (const fn of cleanupFns) {
    try { fn(); } catch {}
  }
  cleanupFns = [];
}

// ============================================================
// INITIAL VIEW DETERMINATION
// ============================================================

function getInitialView(): WorkspaceView {
  // 1. Check URL params
  const params = router.getCurrentParams();
  if (params.view && VIEWS.some(v => v.id === params.view)) {
    return params.view as WorkspaceView;
  }

  // 2. Check saved preference
  const saved = progress.moduleGet('workspace_last_view', 'pages') as string;
  if (VIEWS.some(v => v.id === saved)) {
    return saved as WorkspaceView;
  }

  return 'pages';
}

function updateURL(viewId: WorkspaceView): void {
  const currentParams = router.getCurrentParams();
  const newParams = { ...currentParams, view: viewId };
  const hash = `#/workspace?${new URLSearchParams(newParams).toString()}`;
  if (window.location.hash !== hash) {
    // Use replaceState to avoid adding to history
    history.replaceState(null, '', hash);
  }
}

// ============================================================
// KEYBOARD NAVIGATION
// ============================================================

function setupTabKeyboardNavigation(): void {
  tabListEl?.addEventListener('keydown', (e) => {
    const tabs = Array.from(tabListEl!.querySelectorAll<HTMLElement>('.workspace-tab')) as HTMLElement[];
    const currentIndex = tabs.findIndex(t => t.dataset.view === currentView);

    let newIndex = currentIndex;
    switch (e.key) {
      case 'ArrowRight':
        e.preventDefault();
        newIndex = (currentIndex + 1) % tabs.length;
        break;
      case 'ArrowLeft':
        e.preventDefault();
        newIndex = (currentIndex - 1 + tabs.length) % tabs.length;
        break;
      case 'Home':
        e.preventDefault();
        newIndex = 0;
        break;
      case 'End':
        e.preventDefault();
        newIndex = tabs.length - 1;
        break;
      default:
        return;
    }

    const newView = tabs[newIndex].dataset.view as WorkspaceView;
    switchView(newView);
    tabs[newIndex].focus();
  });
}

// ============================================================
// CLEANUP REGISTRATION (for views to register cleanup)
// ============================================================

/** Register a cleanup function to be called when the view is unmounted */
export function registerWorkspaceCleanup(fn: () => void): void {
  cleanupFns.push(fn);
}

/** Get the currently active workspace view */
export function getCurrentWorkspaceView(): WorkspaceView {
  return currentView;
}