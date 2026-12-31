/**
 * Library Home View — grid/list of sets with search, filter, sort, mastery rings, due counts.
 */
import { library, type StudySet, CONTENT_TYPES } from '../../core/library.js';
import { mastery } from '../../core/mastery.js';
import { router } from '../../core/router.js';
import { html, icons, emptyState, pageHeader, openDialog, confirmDialog, toastSuccess, toastError, toastInfo } from '../../ui/kit.js';
import { exportAnki } from './ankiExport.js';
import { debounce } from '../../core/util.js';
import { sortSets, filterSetsByType, searchSets, setCardHtml, setListItemHtml, type SortMode } from './helpers.js';

let unsubscribe: (() => void) | null = null;
let currentView: 'grid' | 'list' = 'grid';
let currentSort: SortMode = 'recent';
let currentFilter: 'all' | StudySet['type'] = 'all';
let searchQuery = '';
let masteryCache = new Map<string, { percent: number; due: number }>();

async function computeMasteryForSets(sets: StudySet[]): Promise<void> {
  for (const set of sets) {
    if (!masteryCache.has(set.id)) {
      const recs = await mastery.load(set.id);
      const summary = mastery.summary(set, recs);
      masteryCache.set(set.id, { percent: summary.percent, due: summary.due });
    }
  }
}

function getMastery(setId: string): { percent: number; due: number } {
  return masteryCache.get(setId) ?? { percent: 0, due: 0 };
}

async function renderSets(root: HTMLElement, sets: StudySet[]): Promise<void> {
  const container = root.querySelector('[data-sets-container]') as HTMLElement;
  if (!container) return;

  if (sets.length === 0) {
    const hasFilters = currentFilter !== 'all' || searchQuery.trim();
    container.innerHTML = emptyState(
      'library',
      hasFilters ? 'No matching sets' : 'Your library is empty',
      hasFilters
        ? 'Try adjusting your search or filters.'
        : 'Create your first study set, import from a file, or try one of the starter sets below.',
      hasFilters
        ? ''
        : `<div class="flex flex-wrap gap-2 justify-center">
            <button type="button" class="btn-primary" data-action="new"><i data-lucide="plus" class="w-4 h-4"></i>New Set</button>
            <button type="button" class="btn-secondary" data-action="import"><i data-lucide="upload" class="w-4 h-4"></i>Import</button>
            <button type="button" class="btn-secondary" data-action="starter"><i data-lucide="sparkles" class="w-4 h-4"></i>Starter Sets</button>
          </div>`
    );
    return;
  }

  await computeMasteryForSets(sets);

  if (currentView === 'grid') {
    container.innerHTML = sets.map(set => {
      const m = getMastery(set.id);
      return setCardHtml(set, m.percent, m.due);
    }).join('');
  } else {
    container.innerHTML = sets.map(set => {
      const m = getMastery(set.id);
      return setListItemHtml(set, m.percent, m.due);
    }).join('');
  }

  icons();
  attachSetActions(container);
}

function attachSetActions(container: HTMLElement): void {
  // Grid action buttons
  container.querySelectorAll<HTMLElement>('[data-action]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const target = e.currentTarget as HTMLElement;
      const action = target.dataset.action!;
      const setCard = target.closest('[data-set-id]') as HTMLElement;
      if (!setCard) return;
      const setId = setCard.dataset.setId!;
      handleSetAction(action, setId);
    });
  });

  // List item clicks (navigate to editor)
  container.querySelectorAll<HTMLElement>('[data-set-id]').forEach(item => {
    if (item.matches('button')) {
      item.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('[data-action]')) return;
        const setId = item.dataset.setId!;
        router.navigate('library', { set: setId });
      });
    }
  });
}

function handleSetAction(action: string, setId: string): void {
  switch (action) {
    case 'study':
      router.navigate('learn', { set: setId });
      break;
    case 'mastery':
      router.navigate('mastery', { set: setId });
      break;
    case 'arcade':
      router.navigate('arcade', { set: setId });
      break;
    case 'speak':
      router.navigate('speak', { set: setId });
      break;
    case 'edit':
      router.navigate('library', { set: setId });
      break;
    case 'duplicate':
      duplicateSet(setId);
      break;
    case 'export':
      exportSet(setId);
      break;
    case 'delete':
      confirmDeleteSet(setId);
      break;
    case 'new':
      router.navigate('library', { set: 'new' });
      break;
    case 'import':
      openImportDialog();
      break;
    case 'starter':
      ensureStarterSets();
      break;
  }
}

async function duplicateSet(setId: string): Promise<void> {
  try {
    const copy = await library.duplicate(setId);
    if (copy) {
      toastSuccess(`Duplicated "${copy.title}"`);
      refresh();
    }
  } catch {
    toastError('Failed to duplicate set');
  }
}

async function exportSet(setId: string): Promise<void> {
  const set = await library.get(setId);
  if (!set) return;

  const d = openDialog('Export Set', { wide: true });
  d.body.innerHTML = `
    <div class="space-y-3">
      <p class="text-sm text-[var(--color-muted)]">Choose format. Images are not embedded (they stay on this device).</p>
      <div class="grid gap-2 sm:grid-cols-2">
        <button type="button" class="btn-secondary" data-fmt="csv"><i data-lucide="file-spreadsheet" class="w-4 h-4"></i>CSV</button>
        <button type="button" class="btn-secondary" data-fmt="tsv"><i data-lucide="file-spreadsheet" class="w-4 h-4"></i>TSV</button>
        <button type="button" class="btn-secondary" data-fmt="json"><i data-lucide="file-json" class="w-4 h-4"></i>Study Hub JSON</button>
      <button type="button" class="btn-secondary" data-fmt="apkg"><i data-lucide="layers" class="w-4 h-4"></i>Anki (.apkg)</button>
      </div>
    </div>
  `;
  icons();

  d.body.querySelectorAll<HTMLElement>('[data-fmt]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const fmt = btn.dataset.fmt!;
      if (fmt === 'apkg') {
        await exportAnki(set);
        d.close();
        return;
      }
      let content: string;
      let filename: string;
      let mime: string;

      const { toCSV, toTSV, toJSON } = await import('../../core/importers.js');

      switch (fmt) {
        case 'csv':
          content = toCSV(set);
          filename = `${sanitizeFilename(set.title)}.csv`;
          mime = 'text/csv';
          break;
        case 'tsv':
          content = toTSV(set);
          filename = `${sanitizeFilename(set.title)}.tsv`;
          mime = 'text/tab-separated-values';
          break;
        case 'json':
          content = toJSON(set);
          filename = `${sanitizeFilename(set.title)}.json`;
          mime = 'application/json';
          break;
        default:
          return;
      }

      downloadBlob(content, filename, mime);
      toastSuccess(`Exported as ${fmt.toUpperCase()}`);
      d.close();
    });
  });
}

function sanitizeFilename(name: string): string {
  return name.replace(/[^a-z0-9_-]/gi, '_').slice(0, 100);
}

function downloadBlob(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function confirmDeleteSet(setId: string): Promise<void> {
  const set = await library.get(setId);
  if (!set) return;

  const confirmed = await confirmDialog(
    `Delete "${set.title}"? This also removes its mastery progress and images.`,
    'Delete'
  );
  if (!confirmed) return;

  try {
    await library.remove(setId);
    mastery.invalidate(setId);
    masteryCache.delete(setId);
    toastSuccess('Set deleted');
    refresh();
  } catch {
    toastError('Failed to delete set');
  }
}

async function ensureStarterSets(): Promise<void> {
  try {
    // The seed runs automatically, but force a re-check
    await library.ensureSeed();
    toastInfo('Starter sets are ready');
    refresh();
  } catch {
    toastError('Failed to load starter sets');
  }
}

function refresh(): void {
  loadAndRender();
}

async function loadAndRender(): Promise<void> {
  try {
    const allSets = await library.list();
    const filtered = filterSetsByType(searchSets(sortSets(allSets, currentSort), searchQuery), currentFilter);
    const root = document.getElementById('library-home');
    if (root) void renderSets(root, filtered);
  } catch (e) {
    console.error('Failed to load sets:', e);
  }
}

function handleSearch(query: string): void {
  searchQuery = query;
  loadAndRender();
}

function handleSort(mode: SortMode): void {
  currentSort = mode;
  loadAndRender();
}

function handleFilter(type: 'all' | StudySet['type']): void {
  currentFilter = type;
  loadAndRender();
}

function handleView(view: 'grid' | 'list'): void {
  currentView = view;
  const root = document.getElementById('library-home');
  if (root) loadAndRender();
}

export function homeView(): HTMLElement {
  const root = html(`
    <section id="library-home" class="space-y-6 animate-fade-in">
      ${pageHeader('Library', 'Your content hub — create, import, and organize study sets for every mode')}

      <!-- Toolbar -->
      <div class="card p-4">
        <div class="flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between">
          <div class="flex flex-wrap items-center gap-3">
            <button type="button" class="btn-primary" data-action="new"><i data-lucide="plus" class="w-4 h-4"></i>New Set</button>
            <button type="button" class="btn-secondary" data-action="import"><i data-lucide="upload" class="w-4 h-4"></i>Import</button>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <div class="relative">
              <i data-lucide="search" class="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--color-muted)]"></i>
              <input type="search" id="search-input" class="pl-10 pr-4 py-2 w-64 sm:w-80 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] text-sm focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]" placeholder="Search sets, items..." aria-label="Search sets" />
            </div>

            <select id="filter-select" class="px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] text-sm focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]" aria-label="Filter by type">
              <option value="all">All Types</option>
              ${CONTENT_TYPES.map(t => `<option value="${t.id}">${t.label}</option>`).join('')}
            </select>

            <select id="sort-select" class="px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] text-sm focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]" aria-label="Sort order">
              <option value="recent">Recent</option>
              <option value="az">A–Z</option>
              <option value="size">Size</option>
            </select>

            <div class="flex items-center gap-1 bg-[var(--color-panel)] rounded-lg p-1 border border-[var(--color-border)]" role="group" aria-label="View mode">
              <button type="button" data-view="grid" class="p-2 rounded transition-colors" aria-label="Grid view" title="Grid"><i data-lucide="layout-grid" class="w-4 h-4"></i></button>
              <button type="button" data-view="list" class="p-2 rounded transition-colors" aria-label="List view" title="List"><i data-lucide="list" class="w-4 h-4"></i></button>
            </div>
          </div>
        </div>
      </div>

      <!-- Sets Container -->
      <div data-sets-container class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" role="list" aria-label="Study sets"></div>
    </section>
  `);

  // Set up event listeners
  const searchInput = root.querySelector('#search-input') as HTMLInputElement;
  const filterSelect = root.querySelector('#filter-select') as HTMLSelectElement;
  const sortSelect = root.querySelector('#sort-select') as HTMLSelectElement;

  const debouncedSearch = debounce(handleSearch, 200);
  searchInput.addEventListener('input', e => debouncedSearch((e.target as HTMLInputElement).value));

  filterSelect.addEventListener('change', e => handleFilter((e.target as HTMLSelectElement).value as 'all' | StudySet['type']));
  sortSelect.addEventListener('change', e => handleSort((e.target as HTMLSelectElement).value as SortMode));

  root.querySelectorAll<HTMLElement>('[data-view]').forEach(btn => {
    btn.addEventListener('click', () => {
      root.querySelectorAll<HTMLElement>('[data-view]').forEach(b => b.classList.remove('bg-[var(--color-accent)]', 'text-white'));
      btn.classList.add('bg-[var(--color-accent)]', 'text-white');
      handleView(btn.dataset.view as 'grid' | 'list');
    });
  });

  // Set initial active view button
  const activeViewBtn = root.querySelector(`[data-view="${currentView}"]`) as HTMLElement;
  if (activeViewBtn) activeViewBtn.classList.add('bg-[var(--color-accent)]', 'text-white');

  root.querySelector('[data-action="new"]')?.addEventListener('click', () => router.navigate('library', { set: 'new' }));
  root.querySelector('[data-action="import"]')?.addEventListener('click', openImportDialog);

  // Subscribe to library changes
  unsubscribe?.();
  unsubscribe = library.subscribe(() => {
    if (document.getElementById('library-home')) loadAndRender();
  });

  // Initial load
  loadAndRender();

  return root;
}

// Import the import dialog dynamically to avoid circular deps
async function openImportDialog(): Promise<void> {
  const { importDialog } = await import('./importDialog.js');
  importDialog();
}