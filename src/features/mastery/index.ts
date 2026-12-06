/**
 * Mastery feature — Membean-inspired adaptive mastery trainer for ANY content.
 * Dashboard: ring/percent, stage counts, due count, 7-day forecast, leeches, item list.
 * Session loop: intro → rotating question types → self-rating → requeue on wrong → summary.
 */
import {
  library,
  type StudySet,
  type StudyItem,
  contentInfo,
  canMultipleChoice,
} from '../../core/library.js';
import {
  mastery,
  type MasteryRecord,
  type MasterySummary,
  MASTERED_BOX,
} from '../../core/mastery.js';
import { progress } from '../../core/progress.js';
import { media, blobImg } from '../../core/media.js';
import { router } from '../../core/router.js';
import {
  icons,
  pageHeader,
  emptyState,
  progressBar,
  openDialog,
  confirmDialog,
  toastSuccess,
  toastError,
  toastInfo,
  sfx,
  confetti,
  speak,
  canSpeak,
  go,
  SetPicker,
} from '../../ui/kit.js';
import { esc, formatDuration, todayKey, DAY_MS } from '../../core/util.js';
import {
  selectQuestionType,
  buildQuestion,
  gradeAnswer,
  isEasyAnswer,
  detectLeeches,
  buildForecast,
  getMemoryStrength,
  createSessionQueue,
  getCurrentItemId,
  advanceSession,
  type SessionQuestion,
  type GradeResult,
  type LeechItem,
  type ForecastBucket,
  type SessionQueueState,
  type SessionConfig,
} from './logic.js';

// -----------------------------------------------------------------------------
// Types & Constants
// -----------------------------------------------------------------------------

const SESSION_SIZES = [10, 20, 30] as const;
const DAILY_GOAL_KEY = 'mastery_daily_goal';
const DEFAULT_DAILY_GOAL = 20;

interface DashboardState {
  set: StudySet | null;
  summary: MasterySummary | null;
  records: Map<string, MasteryRecord>;
  leeches: LeechItem[];
  forecast: ForecastBucket[];
  searchQuery: string;
  sortBy: 'strength' | 'stage' | 'prompt' | 'due';
  sortDir: 'asc' | 'desc';
  sessionSize: number;
}

interface SessionState {
  config: SessionConfig;
  queueState: SessionQueueState;
  currentQuestion: SessionQuestion | null;
  awaitingRating: boolean;
  introRating: 'know' | 'unsure' | 'new' | null;
  showExplanation: boolean;
  lastGrade: GradeResult | null;
  sessionStartTime: number;
  itemStartTime: number;
  answeredInSession: Map<string, { correct: boolean; ms: number; easy: boolean }>;
}

// -----------------------------------------------------------------------------
// Main Feature Entry
// -----------------------------------------------------------------------------

export function masteryFeature(): HTMLElement {
  const root = document.createElement('div');
  root.className = 'space-y-6 animate-fade-in h-full';
  root.id = 'mastery-feature';

  // Module state
  const dashState: DashboardState = {
    set: null,
    summary: null,
    records: new Map(),
    leeches: [],
    forecast: [],
    searchQuery: '',
    sortBy: 'strength',
    sortDir: 'desc',
    sessionSize: DEFAULT_DAILY_GOAL,
  };

  let sessionState: SessionState | null = null;
  let abortController = new AbortController();
  let sessionTimer: number | null = null;

  // Cleanup on unmount
  const observer = new MutationObserver(() => {
    if (!root.isConnected) {
      cleanup();
      observer.disconnect();
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  function cleanup(): void {
    abortController.abort();
    abortController = new AbortController();
    if (sessionTimer) {
      clearInterval(sessionTimer);
      sessionTimer = null;
    }
    sessionState = null;
  }

  // ---------------------------------------------------------------------------
  // Render: Main Layout
  // ---------------------------------------------------------------------------

  function render(): void {
    const params = router.getCurrentParams();
    const setId = params.set;

    root.innerHTML = `
      <div id="mastery-dashboard" class="space-y-6">
        ${pageHeader(
          'Mastery',
          'Adaptive spaced-repetition trainer for any content type',
          `
            <button id="pick-set-btn" class="btn-secondary btn-sm" data-lucide="library">
              <i data-lucide="library" class="w-4 h-4 mr-1"></i>Change Set
            </button>
          `
        )}
        <div id="dashboard-content">
          ${setId
            ? `<div class="flex justify-center py-12">${emptyState('loader-2', 'Loading set…', '')}</div>`
            : emptyState('target', 'Choose a study set', 'Pick a set from your library to start mastering its content.', '<button id="pick-set-empty-btn" class="btn-primary" data-lucide="library">Browse Sets</button>')
          }
        </div>
      </div>

      <div id="mastery-session" class="hidden space-y-6"></div>
    `;

    icons();
    bindDashboardEvents();

    if (setId) {
      loadSet(setId).catch(err => {
        console.error('Failed to load set:', err);
        toastError('Failed to load set');
        render();
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Dashboard: Load & Render
  // ---------------------------------------------------------------------------

  async function loadSet(setId: string): Promise<void> {
    const set = await library.get(setId);
    if (!set) {
      toastError('Set not found');
      router.navigate('mastery');
      return;
    }

    const records = await mastery.load(setId);
    const summary = mastery.summary(set, records);
    const leeches = detectLeeches(set, records);
    const forecast = buildForecast(set, records);

    dashState.set = set;
    dashState.summary = summary;
    dashState.records = records;
    dashState.leeches = leeches;
    dashState.forecast = forecast;

    await renderDashboard();
  }

  async function renderDashboard(): Promise<void> {
    const content = root.querySelector('#dashboard-content') as HTMLElement;
    if (!dashState.set || !dashState.summary) return;

    const { set, summary, records, leeches, forecast } = dashState;
    const percent = summary.percent;
    const dueCount = summary.due;
    const dailyGoal = progress.moduleGet(DAILY_GOAL_KEY, DEFAULT_DAILY_GOAL);
    const todayActivity = progress.today();
    const todayMasteryXp = todayActivity.byModule.mastery ?? 0;
    const goalProgress = Math.min(100, Math.round((todayMasteryXp / (dailyGoal * 2)) * 100)); // 2 XP per correct

    // Stage counts for badges
    const stageLabels = {
      new: { label: 'New', count: summary.new, color: 'bg-gray-500' },
      learning: { label: 'Learning', count: summary.learning, color: 'bg-amber-500' },
      reviewing: { label: 'Reviewing', count: summary.reviewing, color: 'bg-blue-500' },
      mastered: { label: 'Mastered', count: summary.mastered, color: 'bg-emerald-500' },
    };

    // Forecast chart bars
    const maxForecast = Math.max(...forecast.map(f => f.count), 1);
    const forecastBars = forecast.map(f => {
      const h = Math.max(4, Math.round((f.count / maxForecast) * 80));
      const isToday = f.date === todayKey();
      return `
        <div class="flex flex-col items-center gap-1" title="${f.count} due ${f.date}" style="width: 14%;">
          <div class="w-full bg-[var(--color-border)] rounded-t transition-all hover:bg-[var(--color-accent)]" style="height: ${h}px; background: ${isToday ? 'var(--color-accent)' : 'var(--color-border)'};"></div>
          <span class="text-[10px] text-[var(--color-muted)]">${new Date(f.date).toLocaleDateString(undefined, { weekday: 'short' })}</span>
          <span class="text-[10px] font-medium ${isToday ? 'text-[var(--color-accent)]' : 'text-[var(--color-muted)]'}">${f.count}</span>
        </div>
      `;
    }).join('');

    // Searchable item list
    const filteredItems = getFilteredItems();
    const itemRows = filteredItems.map(item => {
      const rec = records.get(item.id);
      const strength = getMemoryStrength(rec);
      const stage = mastery.stage(rec);
      const due = rec && rec.seen > 0 ? new Date(rec.due).toLocaleDateString() : '—';
      const accuracy = rec && rec.seen > 0 ? Math.round((rec.correct / rec.seen) * 100) : 0;
      const stageColors: Record<string, string> = {
        new: 'badge',
        learning: 'badge-warning',
        reviewing: 'badge-accent',
        mastered: 'badge-success',
      };
      const imageHtml = item.imageId ? blobImg(item.imageId, 'w-10 h-10 rounded-lg object-cover', esc(item.answer)) : '';
      return `
        <tr class="border-t border-[var(--color-border)] hover:bg-[var(--color-panel)]">
          <td class="px-3 py-2">${imageHtml}</td>
          <td class="px-3 py-2 max-w-xs truncate font-medium text-[var(--color-text)]">${esc(item.prompt || '—')}</td>
          <td class="px-3 py-2 max-w-xs truncate text-sm text-[var(--color-muted)]">${esc(item.answer)}</td>
          <td class="px-3 py-2"><span class="badge ${stageColors[stage] || 'badge'}">${stage}</span></td>
          <td class="px-3 py-2 text-right text-sm font-mono text-[var(--color-muted)]">${strength}%</td>
          <td class="px-3 py-2 text-right text-sm text-[var(--color-muted)]">${accuracy}%</td>
          <td class="px-3 py-2 text-right text-sm text-[var(--color-muted)]">${due}</td>
        </tr>
      `;
    }).join('');

    content.innerHTML = `
      <!-- Mastery Ring & Key Stats -->
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div class="card p-6 sm:col-span-2 lg:col-span-1 flex flex-col items-center justify-center min-h-[160px]">
          <div class="relative w-32 h-32 sm:w-40 sm:h-40">
            <svg class="w-full h-full transform -rotate-90" viewBox="0 0 100 100">
              <circle cx="50" cy="50" r="45" fill="none" stroke="var(--color-border)" stroke-width="8"/>
              <circle cx="50" cy="50" r="45" fill="none" stroke="var(--color-accent)" stroke-width="8"
                stroke-dasharray="${percent * 2.83} ${283 - percent * 2.83}"
                stroke-linecap="round"
                class="transition-all duration-1000"/>
            </svg>
            <div class="absolute inset-0 flex flex-col items-center justify-center">
              <span class="text-3xl sm:text-4xl font-bold text-[var(--color-text)]">${percent}%</span>
              <span class="text-xs text-[var(--color-muted)]">Mastery</span>
            </div>
          </div>
        </div>

        <div class="card p-4 flex flex-col justify-center">
          <div class="text-2xl font-bold text-[var(--color-text)]">${summary.total}</div>
          <div class="text-sm text-[var(--color-muted)]">Total Items</div>
        </div>
        <div class="card p-4 flex flex-col justify-center">
          <div class="text-2xl font-bold text-[var(--color-danger)]">${dueCount}</div>
          <div class="text-sm text-[var(--color-muted)]">Due Now</div>
        </div>

        <!-- Stage Counts -->
        <div class="card p-4 sm:col-span-2 lg:col-span-3">
          <div class="font-medium text-[var(--color-text)] mb-3 flex items-center gap-2">
            <i data-lucide="layers" class="w-5 h-5 text-[var(--color-accent)]"></i>
            Stage Distribution
          </div>
          <div class="flex flex-wrap gap-2">
            ${Object.entries(stageLabels).map(([, v]) => `
              <div class="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[var(--color-panel)] border border-[var(--color-border)]">
                <span class="w-2 h-2 rounded-full ${v.color}"></span>
                <span class="text-sm font-medium text-[var(--color-text)]">${v.label}</span>
                <span class="text-lg font-bold text-[var(--color-text)]">${v.count}</span>
              </div>
            `).join('')}
          </div>
        </div>

        <!-- Daily Goal -->
        <div class="card p-4">
          <div class="font-medium text-[var(--color-text)] mb-3 flex items-center gap-2">
            <i data-lucide="target" class="w-5 h-5 text-[var(--color-accent)]"></i>
            Daily Goal
          </div>
          ${progressBar(goalProgress, `${todayMasteryXp} / ${dailyGoal * 2} XP`)}
          <div class="text-xs text-[var(--color-muted)] mt-1">${dailyGoal} items target (${goalProgress}% today)</div>
        </div>

        <!-- 7-Day Forecast -->
        <div class="card p-4 sm:col-span-2 lg:col-span-2">
          <div class="font-medium text-[var(--color-text)] mb-3 flex items-center gap-2">
            <i data-lucide="calendar-days" class="w-5 h-5 text-[var(--color-accent)]"></i>
            7-Day Review Forecast
          </div>
          <div class="flex items-end justify-center gap-1 h-24 px-2" role="img" aria-label="Review forecast for next 7 days">
            ${forecastBars}
          </div>
        </div>

        <!-- Tricky Items (Leeches) -->
        <div class="card p-4 sm:col-span-2 lg:col-span-2">
          <div class="font-medium text-[var(--color-text)] mb-3 flex items-center gap-2">
            <i data-lucide="zap" class="w-5 h-5 text-amber-500"></i>
            Tricky Items (${leeches.length})
            ${leeches.length ? `<button id="practice-tricky-btn" class="btn-primary btn-sm ml-auto" data-lucide="repeat">Practice</button>` : ''}
          </div>
          ${leeches.length === 0
            ? `<p class="text-sm text-[var(--color-muted)] text-center py-4">No tricky items detected yet. Keep studying!</p>`
            : `
              <div class="space-y-2 max-h-48 overflow-y-auto">
                ${leeches.slice(0, 8).map(l => {
                  const item = set.items.find(i => i.id === l.itemId);
                  return `
                    <div class="flex items-center justify-between p-2 rounded-lg bg-[var(--color-panel)] border border-[var(--color-border)]">
                      <div class="flex items-center gap-2 min-w-0">
                        ${item?.imageId ? blobImg(item.imageId, 'w-8 h-8 rounded object-cover', esc(item.answer)) : '<div class="w-8 h-8 rounded bg-[var(--color-border)]"></div>'}
                        <div class="min-w-0">
                          <div class="text-sm font-medium text-[var(--color-text)] truncate">${esc(item?.prompt || item?.answer || 'Item')}</div>
                          <div class="text-[11px] text-[var(--color-muted)]">${l.lapses} lapses · ${Math.round(l.accuracy * 100)}% acc</div>
                        </div>
                      </div>
                      <span class="badge ${l.stage === 'mastered' ? 'badge-success' : l.stage === 'reviewing' ? 'badge-accent' : 'badge-warning'}">${l.stage}</span>
                    </div>
                  `;
                }).join('')}
              </div>
            `}
        </div>

        <!-- Item List with Search -->
        <div class="card p-4 lg:col-span-4">
          <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div class="font-medium text-[var(--color-text)] flex items-center gap-2">
              <i data-lucide="list" class="w-5 h-5 text-[var(--color-accent)]"></i>
              All Items (${filteredItems.length} / ${set.items.length})
            </div>
            <div class="flex items-center gap-2">
              <input
                id="item-search"
                type="search"
                placeholder="Search prompt/answer…"
                value="${esc(dashState.searchQuery)}"
                class="px-3 py-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-sm text-[var(--color-text)] w-64 focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]"
                aria-label="Search items"
              />
              <select
                id="item-sort"
                class="px-2 py-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-sm text-[var(--color-text)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]"
              >
                <option value="strength" ${dashState.sortBy === 'strength' ? 'selected' : ''}>Memory Strength</option>
                <option value="stage" ${dashState.sortBy === 'stage' ? 'selected' : ''}>Stage</option>
                <option value="prompt" ${dashState.sortBy === 'prompt' ? 'selected' : ''}>Prompt (A-Z)</option>
                <option value="due" ${dashState.sortBy === 'due' ? 'selected' : ''}>Due Date</option>
              </select>
              <button id="sort-dir-btn" class="btn-ghost btn-sm" aria-label="Toggle sort direction" title="Sort direction">
                <i data-lucide="${dashState.sortDir === 'asc' ? 'arrow-up' : 'arrow-down'}" class="w-4 h-4"></i>
              </button>
            </div>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-sm" role="table">
              <thead>
                <tr class="text-left text-[var(--color-muted)] border-b border-[var(--color-border)]">
                  <th class="px-3 py-2 w-12"></th>
                  <th class="px-3 py-2">Prompt</th>
                  <th class="px-3 py-2">Answer</th>
                  <th class="px-3 py-2">Stage</th>
                  <th class="px-3 py-2 text-right">Strength</th>
                  <th class="px-3 py-2 text-right">Accuracy</th>
                  <th class="px-3 py-2 text-right">Due</th>
                </tr>
              </thead>
              <tbody id="item-list-body">
                ${itemRows || '<tr><td colspan="7" class="px-3 py-8 text-center text-[var(--color-muted)]">No items match your search.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- Session Controls -->
      <div class="card p-4 border-t-2 border-[var(--color-accent)]">
        <div class="font-medium text-[var(--color-text)] mb-3 flex items-center gap-2">
          <i data-lucide="play-circle" class="w-5 h-5 text-[var(--color-accent)]"></i>
          Start Session
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <span class="text-sm text-[var(--color-muted)]">Size:</span>
          ${SESSION_SIZES.map(s => `
            <button data-size="${s}" class="btn-${dashState.sessionSize === s ? 'primary' : 'secondary'} btn-sm">${s}</button>
          `).join('')}
          <button id="start-session-btn" class="btn-primary ml-2" data-lucide="play">
            <i data-lucide="play" class="w-4 h-4 mr-1"></i>Start
          </button>
          <button id="review-due-btn" class="btn-secondary" data-lucide="clock">
            <i data-lucide="clock" class="w-4 h-4 mr-1"></i>Review Due Only
          </button>
          ${leeches.length ? `<button id="practice-tricky-btn-2" class="btn-secondary" data-lucide="zap"><i data-lucide="zap" class="w-4 h-4 mr-1"></i>Practice Tricky</button>` : ''}
          <button id="reset-progress-btn" class="btn-danger ml-auto" data-lucide="rotate-ccw">
            <i data-lucide="rotate-ccw" class="w-4 h-4 mr-1"></i>Reset Progress
          </button>
        </div>
      </div>
    `;

    icons();
    await media.hydrate(content);
    bindDashboardEvents();
  }

  // ---------------------------------------------------------------------------
  // Dashboard Event Bindings
  // ---------------------------------------------------------------------------

  function bindDashboardEvents(): void {
    const content = root.querySelector('#dashboard-content') as HTMLElement;
    if (!content) return;

    // Change set button
    content.querySelector('#pick-set-btn')?.addEventListener('click', () => openSetPicker());
    content.querySelector('#pick-set-empty-btn')?.addEventListener('click', () => openSetPicker());

    // Search
    const searchInput = content.querySelector('#item-search') as HTMLInputElement;
    searchInput?.addEventListener('input', debounce(() => {
      dashState.searchQuery = searchInput.value;
      renderDashboard();
    }, 150));

    // Sort
    content.querySelector('#item-sort')?.addEventListener('change', (e) => {
      dashState.sortBy = (e.target as HTMLSelectElement).value as DashboardState['sortBy'];
      renderDashboard();
    });
    content.querySelector('#sort-dir-btn')?.addEventListener('click', () => {
      dashState.sortDir = dashState.sortDir === 'asc' ? 'desc' : 'asc';
      renderDashboard();
    });

    // Session size buttons
    content.querySelectorAll<HTMLElement>('[data-size]').forEach(btn => {
      btn.addEventListener('click', () => {
        dashState.sessionSize = parseInt(btn.getAttribute('data-size')!);
        renderDashboard();
      });
    });

    // Start session
    content.querySelector('#start-session-btn')?.addEventListener('click', () => startSession({ size: dashState.sessionSize }));
    content.querySelector('#review-due-btn')?.addEventListener('click', () => startSession({ size: dashState.sessionSize, reviewOnly: true }));
    content.querySelector('#practice-tricky-btn')?.addEventListener('click', () => startSession({ size: dashState.sessionSize, trickyOnly: true }));
    content.querySelector('#practice-tricky-btn-2')?.addEventListener('click', () => startSession({ size: dashState.sessionSize, trickyOnly: true }));

    // Reset progress
    content.querySelector('#reset-progress-btn')?.addEventListener('click', async () => {
      const confirmed = await confirmDialog('Reset all mastery progress for this set? This cannot be undone.', 'Reset');
      if (confirmed && dashState.set) {
        await mastery.reset(dashState.set.id);
        toastSuccess('Mastery progress reset');
        loadSet(dashState.set.id);
      }
    });
  }

  function openSetPicker(): void {
    const dialog = openDialog('Choose a Set', { wide: true });
    dialog.body.appendChild(SetPicker({
      title: 'Select a set to master',
      minItems: 1,
      onPick: (set) => {
        dialog.close();
        router.navigate('mastery', { set: set.id });
      },
    }));
  }

  // ---------------------------------------------------------------------------
  // Item List Filtering/Sorting
  // ---------------------------------------------------------------------------

  function getFilteredItems(): StudyItem[] {
    if (!dashState.set) return [];
    let items = [...dashState.set.items];

    // Search
    if (dashState.searchQuery.trim()) {
      const q = dashState.searchQuery.toLowerCase();
      items = items.filter(i =>
        i.prompt.toLowerCase().includes(q) ||
        i.answer.toLowerCase().includes(q) ||
        i.example?.toLowerCase().includes(q) ||
        i.hint?.toLowerCase().includes(q)
      );
    }

    // Sort
    items.sort((a, b) => {
      const recA = dashState.records.get(a.id);
      const recB = dashState.records.get(b.id);
      let cmp = 0;

      switch (dashState.sortBy) {
        case 'strength':
          cmp = getMemoryStrength(recB) - getMemoryStrength(recA);
          break;
        case 'stage': {
          const stageOrder = { new: 0, learning: 1, reviewing: 2, mastered: 3 };
          cmp = stageOrder[mastery.stage(recA)] - stageOrder[mastery.stage(recB)];
          break;
        }
        case 'prompt':
          cmp = a.prompt.localeCompare(b.prompt);
          break;
        case 'due':
          cmp = (recA?.due ?? Infinity) - (recB?.due ?? Infinity);
          break;
      }

      return dashState.sortDir === 'asc' ? cmp : -cmp;
    });

    return items;
  }

  // ---------------------------------------------------------------------------
  // Session Loop
  // ---------------------------------------------------------------------------

  async function startSession(partial: Partial<SessionConfig> & Pick<SessionConfig, 'size'>): Promise<void> {
    if (!dashState.set || !dashState.summary) return;

    const config: SessionConfig = { maxNew: 5, reviewOnly: false, trickyOnly: false, ...partial };
    const { set, records } = dashState;

    // Build queue using mastery.queue
    const queue = mastery.queue(set, records, config.size, {
      maxNew: config.maxNew,
      includeFuture: !config.reviewOnly,
    });

    if (config.trickyOnly) {
      const trickyIds = dashState.leeches.map(l => l.itemId);
      const trickyQueue = queue.filter(id => trickyIds.includes(id));
      if (trickyQueue.length === 0) {
        toastInfo('No tricky items in the current queue');
        return;
      }
      sessionState = {
        config: { ...config, size: trickyQueue.length },
        queueState: createSessionQueue(trickyQueue),
        currentQuestion: null,
        awaitingRating: false,
        introRating: null,
        showExplanation: false,
        lastGrade: null,
        sessionStartTime: Date.now(),
        itemStartTime: Date.now(),
        answeredInSession: new Map(),
      };
    } else {
      sessionState = {
        config,
        queueState: createSessionQueue(queue),
        currentQuestion: null,
        awaitingRating: false,
        introRating: null,
        showExplanation: false,
        lastGrade: null,
        sessionStartTime: Date.now(),
        itemStartTime: Date.now(),
        answeredInSession: new Map(),
      };
    }

    if (sessionState.queueState.queue.length === 0) {
      toastInfo('No items to study right now');
      return;
    }

    showSessionView();
    await nextQuestion();
  }

  function showSessionView(): void {
    const dashboard = root.querySelector('#mastery-dashboard') as HTMLElement;
    const session = root.querySelector('#mastery-session') as HTMLElement;
    dashboard.classList.add('hidden');
    session.classList.remove('hidden');
    renderSession();
  }

  function hideSessionView(): void {
    const dashboard = root.querySelector('#mastery-dashboard') as HTMLElement;
    const session = root.querySelector('#mastery-session') as HTMLElement;
    session.classList.add('hidden');
    dashboard.classList.remove('hidden');
    sessionState = null;
    if (sessionTimer) {
      clearInterval(sessionTimer);
      sessionTimer = null;
    }
  }

  async function renderSession(): Promise<void> {
    const sessionEl = root.querySelector('#mastery-session') as HTMLElement;
    if (!sessionState || !dashState.set) return;

    const { queueState, currentQuestion, awaitingRating, showExplanation, lastGrade } = sessionState;
    const currentId = getCurrentItemId(queueState);
    const progress = queueState.queue.length > 0
      ? Math.round(((queueState.currentIndex) / queueState.queue.length) * 100)
      : 100;
    const streak = queueState.correct;
    const elapsed = Date.now() - queueState.startTime;

    if (!currentQuestion && !currentId) {
      // Session complete
      renderSessionSummary();
      return;
    }

    if (!currentQuestion && currentId) {
      await nextQuestion();
      return;
    }

    const q = currentQuestion!;
    const rec = dashState.records.get(q.itemId);
    const stage = mastery.stage(rec);
    const info = contentInfo(dashState.set.type);

    sessionEl.innerHTML = `
      <div class="card p-6 space-y-6 animate-slide-up">
        <!-- Header with progress -->
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-xl bg-[var(--color-accent-soft)] flex items-center justify-center">
              <i data-lucide="${info.icon}" class="w-5 h-5 text-[var(--color-accent)]"></i>
            </div>
            <div>
              <div class="font-semibold text-[var(--color-text)]">${esc(dashState.set.title)}</div>
              <div class="text-sm text-[var(--color-muted)]">${queueState.currentIndex + 1} of ${queueState.queue.length} · ${formatDuration(elapsed)}</div>
            </div>
          </div>
          <div class="flex items-center gap-2">
            <span class="badge ${stage === 'mastered' ? 'badge-success' : stage === 'reviewing' ? 'badge-accent' : stage === 'learning' ? 'badge-warning' : 'badge'}">${stage}</span>
            <button id="exit-session-btn" class="btn-ghost btn-sm" data-lucide="x" aria-label="Exit session"></button>
          </div>
        </div>

        ${progressBar(progress, `Question ${queueState.currentIndex + 1} of ${queueState.queue.length}`)}

        ${streak > 0 ? `<div class="text-center text-sm text-[var(--color-accent)]">🔥 Streak: ${streak}</div>` : ''}

        <!-- Question Content -->
        <div id="question-area" class="space-y-4" role="region" aria-live="polite">
          ${renderQuestion(q, showExplanation, lastGrade)}
        </div>

        <!-- Answer Input / Controls -->
        <div id="answer-area" class="space-y-4">
          ${renderAnswerControls(q, awaitingRating, showExplanation)}
        </div>

        ${showExplanation && lastGrade ? `
          <div class="p-4 rounded-xl ${lastGrade.correct ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-rose-500/10 border-rose-500/30'} border">
            <div class="font-medium ${lastGrade.correct ? 'text-emerald-500' : 'text-rose-500'}">
              ${lastGrade.correct ? 'Correct!' : 'Not quite'}
            </div>
            ${lastGrade.showExact ? `<div class="text-sm mt-1 text-[var(--color-muted)]">Exact: <code class="font-mono">${esc(lastGrade.showExact)}</code></div>` : ''}
            ${lastGrade.explanation ? `<div class="text-sm mt-2 text-[var(--color-text)]">${esc(lastGrade.explanation)}</div>` : ''}
            ${lastGrade.correctAnswer && lastGrade.correctAnswer !== lastGrade.showExact ? `<div class="text-sm mt-1 text-[var(--color-muted)]">Answer: ${esc(lastGrade.correctAnswer)}</div>` : ''}
            ${!lastGrade.correct && currentItemOrigin() ? '<div data-nb-origin class="mt-3 pt-3 border-t border-[var(--color-border)]"></div>' : ''}
          </div>
        ` : ''}
      </div>
    `;

    icons();
    await media.hydrate(sessionEl);
    bindSessionEvents();
    startItemTimer();
    void hydrateNotebookOrigin(sessionEl);
  }

  /** The current question's study item, if it was generated from a notebook. */
  function currentItem() {
    const id = sessionState?.currentQuestion?.itemId;
    return id ? dashState.set?.items.find(i => i.id === id) : undefined;
  }
  function currentItemOrigin() {
    return currentItem()?.origin;
  }

  /** On a miss, show the source passage the item came from, with an on-demand grounded explanation. */
  async function hydrateNotebookOrigin(sessionEl: HTMLElement): Promise<void> {
    const slot = sessionEl.querySelector<HTMLElement>('[data-nb-origin]');
    const item = currentItem();
    if (!slot || !item?.origin) return;
    const itemId = item.id;
    const stillHere = () => slot.isConnected && currentItem()?.id === itemId;
    try {
      const { getOriginPassage, explainMiss } = await import('../notebooks/masteryLink.js');
      const found = await getOriginPassage(item);
      if (!stillHere()) return;
      if (!found) {
        slot.innerHTML = '<div class="text-xs text-[var(--color-muted)]">This card came from a notebook that no longer has a matching passage.</div>';
        return;
      }
      const text = found.chunk.text.length > 600 ? `${found.chunk.text.slice(0, 600).trimEnd()}…` : found.chunk.text;
      slot.innerHTML = `
        <div class="text-xs font-medium text-[var(--color-muted)] flex items-center gap-1.5"><i data-lucide="book-open-text" class="w-3.5 h-3.5"></i>Closest passage in your sources — ${esc(found.sourceTitle)}${found.chunk.page ? `, p. ${found.chunk.page}` : ''}</div>
        <blockquote class="mt-2 text-sm text-[var(--color-text)] border-l-2 border-[var(--color-accent)] pl-3 whitespace-pre-wrap break-words">${esc(text)}</blockquote>
        <div class="mt-3 flex flex-wrap gap-2">
          <button type="button" data-nb-explain class="btn-secondary btn-sm"><i data-lucide="sparkles" class="w-4 h-4"></i>Explain from my sources</button>
          <button type="button" data-nb-open class="btn-ghost btn-sm"><i data-lucide="external-link" class="w-4 h-4"></i>Open ${esc(found.notebookTitle)}</button>
        </div>
        <div data-nb-explanation class="mt-3 text-sm text-[var(--color-text)] whitespace-pre-wrap break-words" aria-live="polite"></div>`;
      icons();
      slot.querySelector('[data-nb-open]')?.addEventListener('click', () => router.navigate('notebooks', { nb: found.notebookId }));
      const out = slot.querySelector<HTMLElement>('[data-nb-explanation]')!;
      const btn = slot.querySelector<HTMLButtonElement>('[data-nb-explain]')!;
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        out.textContent = 'Thinking…';
        try {
          let streamed = '';
          const res = await explainMiss(item, {
            onToken: d => {
              streamed += d;
              if (stillHere()) out.textContent = streamed;
            },
          });
          if (!stillHere()) return;
          // retrieval-only results already list the passages above; keep the notice short
          out.textContent = res.retrievalOnly
            ? 'The AI assistant is not available, so the passage above is the best match from your sources.'
            : res.text.replace(/\s*\[\d+\]/g, '');
        } catch (e) {
          if (stillHere()) out.textContent = e instanceof Error ? e.message : 'Could not explain this one.';
        } finally {
          btn.disabled = false;
        }
      });
    } catch {
      if (stillHere()) slot.innerHTML = '';
    }
  }

  function renderQuestion(
    q: SessionQuestion,
    showExplanation: boolean,
    lastGrade: GradeResult | null
  ): string {
    const item = dashState.set!.items.find(i => i.id === q.itemId);
    const showImage = q.imageId && !showExplanation;

    let promptHtml = '';
    switch (q.type) {
      case 'intro':
        promptHtml = `
          <div class="space-y-4">
            ${q.prompt ? `<div class="text-2xl font-medium text-[var(--color-text)]">${esc(q.prompt)}</div>` : ''}
            ${showImage ? `<div class="text-center">${blobImg(q.imageId, 'max-w-xs h-auto rounded-xl shadow-lg', esc(q.answer))}</div>` : ''}
            <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)]">
              <div class="font-medium text-[var(--color-text)] mb-2">Meaning:</div>
              <div class="text-lg text-[var(--color-text)]">${esc(q.answer)}</div>
            </div>
            ${item?.example ? `<div class="text-sm text-[var(--color-muted)] italic">"${esc(item.example)}"</div>` : ''}
            ${q.hint ? `<div class="text-sm text-[var(--color-accent)]"><i data-lucide="lightbulb" class="w-3 h-3 inline"></i> ${esc(q.hint)}</div>` : ''}
          </div>
        `;
        break;

      case 'multipleChoice':
        const options = q.answer as string[];
        promptHtml = `
          <div class="space-y-3">
            <div class="text-lg font-medium text-[var(--color-text)]">${esc(q.prompt)}</div>
            ${showImage ? `<div class="text-center">${blobImg(q.imageId, 'max-w-xs h-auto rounded-xl shadow-lg', esc(q.answer))}</div>` : ''}
            <div class="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Choose the correct answer">
              ${options.map((opt, i) => `
                <button
                  type="button"
                  data-choice="${i}"
                  class="choice-btn p-4 rounded-xl border-2 border-[var(--color-border)] bg-[var(--color-panel)] text-left text-[var(--color-text)] hover:border-[var(--color-accent)] hover:bg-[var(--color-accent-soft)] transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] ${showExplanation && i === q.correctIndex ? 'border-emerald-500 bg-emerald-500/10' : showExplanation && lastGrade && !lastGrade.correct && i === lastGrade.selectedIndex ? 'border-rose-500 bg-rose-500/10' : ''}"
                  ${showExplanation ? 'disabled' : ''}
                >
                  <span class="font-mono text-[var(--color-accent)] mr-2">${String.fromCharCode(65 + i)}.</span>
                  ${esc(opt)}
                </button>
              `).join('')}
            </div>
          </div>
        `;
        break;

      case 'reverse':
        promptHtml = `
          <div class="space-y-3">
            <div class="text-sm text-[var(--color-muted)]">Translate to ${dashState.set!.promptLang || 'source language'}:</div>
            <div class="text-2xl font-medium text-[var(--color-text)]">${esc(q.prompt)}</div>
            ${showImage ? `<div class="text-center">${blobImg(q.imageId, 'max-w-xs h-auto rounded-xl shadow-lg', esc(q.answer))}</div>` : ''}
          </div>
        `;
        break;

      case 'typedRecall':
      case 'fillBlank':
        promptHtml = `
          <div class="space-y-3">
            <div class="text-lg font-medium text-[var(--color-text)]">${esc(q.blankSentence || q.prompt)}</div>
            ${showImage ? `<div class="text-center">${blobImg(q.imageId, 'max-w-xs h-auto rounded-xl shadow-lg', esc(q.answer))}</div>` : ''}
          </div>
        `;
        break;

      case 'imageIdentify':
        promptHtml = `
          <div class="space-y-3 text-center">
            <div class="text-sm text-[var(--color-muted)]">What is this?</div>
            ${blobImg(q.imageId, 'max-w-md h-auto rounded-xl shadow-xl', 'Image')}
          </div>
        `;
        break;

      case 'trueFalse':
        promptHtml = `
          <div class="space-y-3 text-center">
            <div class="text-sm text-[var(--color-muted)]">True or False?</div>
            <div class="text-2xl font-medium text-[var(--color-text)] p-6 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)]">${esc(q.prompt)}</div>
            ${showImage ? `<div class="text-center">${blobImg(q.imageId, 'max-w-xs h-auto rounded-xl shadow-lg', esc(q.answer))}</div>` : ''}
          </div>
        `;
        break;

      case 'codeOutput':
        promptHtml = `
          <div class="space-y-3">
            <div class="text-sm text-[var(--color-muted)]">What does this code output?</div>
            <pre class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)] overflow-x-auto"><code class="font-mono text-sm">${esc(q.prompt)}</code></pre>
            ${showImage ? `<div class="text-center">${blobImg(q.imageId, 'max-w-xs h-auto rounded-xl shadow-lg', esc(q.answer))}</div>` : ''}
          </div>
        `;
        break;
    }

    return promptHtml;
  }

  function renderAnswerControls(
    q: SessionQuestion,
    awaitingRating: boolean,
    showExplanation: boolean
  ): string {
    if (q.type === 'intro') {
      if (awaitingRating) {
        return `
          <div class="space-y-3">
            <p class="text-sm text-[var(--color-muted)]">How well did you know this?</p>
            <div class="grid gap-2 sm:grid-cols-3">
              <button data-rating="know" class="btn-primary py-3" data-lucide="check-circle"><i data-lucide="check-circle" class="w-4 h-4 mr-1"></i>I know this</button>
              <button data-rating="unsure" class="btn-secondary py-3" data-lucide="help-circle"><i data-lucide="help-circle" class="w-4 h-4 mr-1"></i>Not sure</button>
              <button data-rating="new" class="btn-secondary py-3" data-lucide="sparkles"><i data-lucide="sparkles" class="w-4 h-4 mr-1"></i>New to me</button>
            </div>
          </div>
        `;
      }
      return `
        <div class="text-center">
          <button id="intro-continue" class="btn-primary px-8 py-3 text-lg" data-lucide="arrow-right"><i data-lucide="arrow-right" class="w-5 h-5 mr-1"></i>Continue</button>
        </div>
      `;
    }

    if (showExplanation) {
      return `
        <div class="flex gap-2 justify-center">
          <button id="next-question-btn" class="btn-primary px-6" data-lucide="arrow-right"><i data-lucide="arrow-right" class="w-4 h-4 mr-1"></i>Next</button>
        </div>
      `;
    }

    switch (q.type) {
      case 'multipleChoice':
        return `
          <div class="text-center text-sm text-[var(--color-muted)]">
            Press 1-${Math.min(4, (q.answer as string[]).length)} to select, Enter to confirm
          </div>
        `;

      case 'reverse':
      case 'typedRecall':
      case 'fillBlank':
      case 'imageIdentify':
      case 'codeOutput':
        return `
          <div class="space-y-3">
            <input
              id="typed-answer"
              type="text"
              placeholder="Type your answer…"
              autocomplete="off"
              autocorrect="off"
              autocapitalize="off"
              spellcheck="false"
              class="w-full px-4 py-3 rounded-xl border-2 border-[var(--color-border)] bg-[var(--color-panel)] text-lg text-[var(--color-text)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] focus:border-[var(--color-accent)] ${q.contentType === 'math' || q.contentType === 'code' ? 'font-mono' : ''}"
              aria-label="Your answer"
            />
            <div class="flex gap-2 justify-end">
              ${canSpeak() && q.answerLang ? `<button id="speak-answer-btn" class="btn-ghost btn-sm" data-lucide="volume-2"><i data-lucide="volume-2" class="w-4 h-4 mr-1"></i>Hear Answer</button>` : ''}
              <button id="submit-typed-btn" class="btn-primary px-6" data-lucide="check"><i data-lucide="check" class="w-4 h-4 mr-1"></i>Submit</button>
            </div>
            <div class="text-center text-sm text-[var(--color-muted)]">Press Enter to submit</div>
          </div>
        `;

      case 'trueFalse':
        return `
          <div class="grid gap-3 sm:grid-cols-2">
            <button id="tf-true" class="btn-primary py-4 text-lg" data-lucide="check-circle"><i data-lucide="check-circle" class="w-5 h-5 mr-1"></i>True</button>
            <button id="tf-false" class="btn-secondary py-4 text-lg" data-lucide="x-circle"><i data-lucide="x-circle" class="w-5 h-5 mr-1"></i>False</button>
          </div>
        `;
    }
  }

  async function nextQuestion(): Promise<void> {
    if (!sessionState || !dashState.set) return;

    const currentId = getCurrentItemId(sessionState.queueState);
    if (!currentId) {
      renderSessionSummary();
      return;
    }

    const item = dashState.set.items.find(i => i.id === currentId);
    if (!item) {
      sessionState.queueState.currentIndex++;
      await nextQuestion();
      return;
    }

    const rec = dashState.records.get(currentId);
    const canMC = canMultipleChoice(dashState.set);
    const type = selectQuestionType(rec, dashState.set, canMC);
    const question = buildQuestion(item, type, dashState.set, rec, canMC);

    sessionState.currentQuestion = question;
    sessionState.awaitingRating = question.type === 'intro';
    sessionState.introRating = null;
    sessionState.showExplanation = false;
    sessionState.lastGrade = null;
    sessionState.itemStartTime = Date.now();

    renderSession();
  }

  function bindSessionEvents(): void {
    const sessionEl = root.querySelector('#mastery-session') as HTMLElement;
    if (!sessionEl || !sessionState) return;

    const { currentQuestion, awaitingRating, showExplanation } = sessionState;
    const q = currentQuestion;

    if (!q) return;

    // Exit session
    sessionEl.querySelector('#exit-session-btn')?.addEventListener('click', () => {
      hideSessionView();
      renderDashboard();
    });

    if (q.type === 'intro') {
      if (awaitingRating) {
        sessionEl.querySelectorAll<HTMLElement>('[data-rating]').forEach(btn => {
          btn.addEventListener('click', () => handleIntroRating(btn.getAttribute('data-rating') as 'know' | 'unsure' | 'new'));
        });
      } else {
        sessionEl.querySelector('#intro-continue')?.addEventListener('click', () => {
          // Verify with a harder question if "I know this"
          if (sessionState!.introRating === 'know') {
            sessionState!.awaitingRating = false;
            // The next question will be a harder type
            renderSession();
          } else {
            advanceToNext();
          }
        });
      }
    } else if (q.type === 'multipleChoice') {
      if (!showExplanation) {
        sessionEl.querySelectorAll<HTMLElement>('.choice-btn').forEach(btn => {
          btn.addEventListener('click', () => handleChoice(parseInt(btn.getAttribute('data-choice')!)));
        });
      } else {
        sessionEl.querySelector('#next-question-btn')?.addEventListener('click', advanceToNext);
      }
    } else if (q.type === 'trueFalse') {
      if (!showExplanation) {
        sessionEl.querySelector('#tf-true')?.addEventListener('click', () => handleTrueFalse(true));
        sessionEl.querySelector('#tf-false')?.addEventListener('click', () => handleTrueFalse(false));
      } else {
        sessionEl.querySelector('#next-question-btn')?.addEventListener('click', advanceToNext);
      }
    } else {
      // Typed recall, fill blank, image identify, code output, reverse
      if (!showExplanation) {
        const input = sessionEl.querySelector('#typed-answer') as HTMLInputElement;
        input?.focus();

        sessionEl.querySelector('#submit-typed-btn')?.addEventListener('click', () => handleTypedSubmit(input?.value ?? ''));
        sessionEl.querySelector('#speak-answer-btn')?.addEventListener('click', () => speak(q.answer as string, q.answerLang));

        input?.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') handleTypedSubmit(input.value);
        });
      } else {
        sessionEl.querySelector('#next-question-btn')?.addEventListener('click', advanceToNext);
      }
    }

    // Keyboard shortcuts for multiple choice
    if (q.type === 'multipleChoice' && !showExplanation) {
      const handleKey = (e: KeyboardEvent) => {
        if (e.key >= '1' && e.key <= '4') {
          const idx = parseInt(e.key) - 1;
          const options = q.answer as string[];
          if (idx < options.length) handleChoice(idx);
        }
      };
      document.addEventListener('keydown', handleKey);
      sessionEl.dataset.keyHandler = 'true';
    }

    // Clean up previous key handler
    const prevHandler = sessionEl.dataset.prevKeyHandler;
    if (prevHandler) {
      // The previous handler was from a different question, we can't easily remove it
      // but we only add one per question type change
    }
  }

  function handleIntroRating(rating: 'know' | 'unsure' | 'new'): void {
    if (!sessionState) return;
    sessionState.introRating = rating;
    sessionState.awaitingRating = false;

    if (rating === 'know') {
      // Will show a harder verification question
      const item = dashState.set!.items.find(i => i.id === sessionState!.currentQuestion!.itemId);
      const rec = dashState.records.get(item!.id);
      const canMC = canMultipleChoice(dashState.set!);
      // Force a non-intro, harder question type
      let hardType = selectQuestionType(rec, dashState.set!, canMC, () => 0); // deterministic
      // A brand-new card always selects 'intro', which made "I know this" → Continue loop on the same card forever.
      if (hardType === 'intro') hardType = canMC ? 'multipleChoice' : 'typedRecall';
      const question = buildQuestion(item!, hardType, dashState.set!, rec, canMC);
      sessionState.currentQuestion = question;
    }
    renderSession();
  }

  function handleChoice(selectedIdx: number): void {
    if (!sessionState || !sessionState.currentQuestion) return;
    const q = sessionState.currentQuestion;
    const ms = Date.now() - sessionState.itemStartTime;
    const grade = gradeAnswer(q, selectedIdx);
    const easy = isEasyAnswer(grade.correct, ms);
    recordAnswer(q.itemId, grade, ms, easy);
    showExplanationAndContinue(grade);
  }

  function handleTrueFalse(response: boolean): void {
    if (!sessionState || !sessionState.currentQuestion) return;
    const q = sessionState.currentQuestion;
    const ms = Date.now() - sessionState.itemStartTime;
    const grade = gradeAnswer(q, response);
    const easy = isEasyAnswer(grade.correct, ms);
    recordAnswer(q.itemId, grade, ms, easy);
    showExplanationAndContinue(grade);
  }

  function handleTypedSubmit(response: string): void {
    if (!sessionState || !sessionState.currentQuestion) return;
    const q = sessionState.currentQuestion;
    const ms = Date.now() - sessionState.itemStartTime;
    const grade = gradeAnswer(q, response);
    const easy = isEasyAnswer(grade.correct, ms);
    recordAnswer(q.itemId, grade, ms, easy);
    showExplanationAndContinue(grade);
  }

  async function recordAnswer(itemId: string, grade: GradeResult, ms: number, easy: boolean): Promise<void> {
    if (!sessionState || !dashState.set) return;

    // Record in mastery engine
    await mastery.record(dashState.set.id, itemId, { correct: grade.correct, ms, easy });

    // Update local records cache
    const rec = await mastery.load(dashState.set.id);
    dashState.records = rec;

    // Track for session summary
    sessionState.answeredInSession.set(itemId, { correct: grade.correct, ms, easy });
    if (grade.correct) sessionState.queueState.correct++;
    else sessionState.queueState.wrong++;
  }

  function showExplanationAndContinue(grade: GradeResult): void {
    if (!sessionState) return;
    sessionState.showExplanation = true;
    sessionState.lastGrade = grade;

    // Play sound
    sfx.play(grade.correct ? 'correct' : 'wrong');

    renderSession();
  }

  function advanceToNext(): void {
    if (!sessionState) return;

    const q = sessionState.currentQuestion;
    if (!q) return;

    const { itemId, requeued } = advanceSession(sessionState.queueState, sessionState.lastGrade?.correct ?? false);

    if (requeued) {
      // Item was requeued, will be asked again shortly
      sessionState.currentQuestion = null;
      sessionState.awaitingRating = false;
      sessionState.introRating = null;
      sessionState.showExplanation = false;
      sessionState.lastGrade = null;
      nextQuestion();
    } else if (itemId) {
      sessionState.currentQuestion = null;
      sessionState.awaitingRating = false;
      sessionState.introRating = null;
      sessionState.showExplanation = false;
      sessionState.lastGrade = null;
      nextQuestion();
    } else {
      // Session complete
      renderSessionSummary();
    }
  }

  let itemTimerInterval: number | null = null;
  function startItemTimer(): void {
    if (itemTimerInterval) clearInterval(itemTimerInterval);
    itemTimerInterval = window.setInterval(() => {
      if (!sessionState || sessionState.showExplanation) return;
      // Could update a live timer display here if desired
    }, 1000);
  }

  // ---------------------------------------------------------------------------
  // Session Summary
  // ---------------------------------------------------------------------------

  async function renderSessionSummary(): Promise<void> {
    if (!sessionState || !dashState.set) return;

    const { answeredInSession, sessionStartTime, config } = sessionState;
    const elapsed = Date.now() - sessionStartTime;

    // Compute stats
    let correct = 0;
    let totalSeen = 0;
    const itemResults = new Map<string, { correct: number; total: number }>();

    for (const [itemId, result] of answeredInSession) {
      totalSeen++;
      if (result.correct) correct++;
      const existing = itemResults.get(itemId) || { correct: 0, total: 0 };
      existing.total++;
      if (result.correct) existing.correct++;
      itemResults.set(itemId, existing);
    }

    const accuracy = totalSeen > 0 ? Math.round((correct / totalSeen) * 100) : 0;

    // Find newly mastered items
    const newlyMastered: string[] = [];
    for (const [itemId] of answeredInSession) {
      const rec = dashState.records.get(itemId);
      if (rec && rec.box >= MASTERED_BOX) {
        // This is approximate; in reality we'd track box before/after
        newlyMastered.push(itemId);
      }
    }

    // Weakest items this session
    const weakest = [...itemResults.entries()]
      .filter(([, v]) => v.total > 0 && v.correct / v.total < 0.7)
      .sort((a, b) => (a[1].correct / a[1].total) - (b[1].correct / b[1].total))
      .slice(0, 5)
      .map(([id]) => id);

    // Next review times
    const nextReviews = new Map<string, number>();
    for (const [itemId] of answeredInSession) {
      const rec = dashState.records.get(itemId);
      if (rec) nextReviews.set(itemId, rec.due);
    }

    // Log time
    progress.minutes(elapsed / 60_000);

    const sessionEl = root.querySelector('#mastery-session') as HTMLElement;
    sessionEl.innerHTML = `
      <div class="card p-6 space-y-6 animate-slide-up max-w-2xl mx-auto">
        <div class="text-center">
          <div class="text-4xl font-bold text-[var(--color-accent)] mb-2">${accuracy}%</div>
          <p class="text-[var(--color-muted)]">Session Complete</p>
        </div>

        <div class="grid gap-4 sm:grid-cols-3 text-center">
          <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)]">
            <div class="text-2xl font-bold text-[var(--color-text)]">${correct}/${totalSeen}</div>
            <div class="text-sm text-[var(--color-muted)]">Correct</div>
          </div>
          <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)]">
            <div class="text-2xl font-bold text-[var(--color-text)]">${formatDuration(elapsed)}</div>
            <div class="text-sm text-[var(--color-muted)]">Time</div>
          </div>
          <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)]">
            <div class="text-2xl font-bold text-[var(--color-text)]">${newlyMastered.length}</div>
            <div class="text-sm text-[var(--color-muted)]">Newly Mastered</div>
          </div>
        </div>

        ${newlyMastered.length > 0 ? `
          <div class="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
            <div class="font-medium text-emerald-500 flex items-center gap-2">
              <i data-lucide="award" class="w-5 h-5"></i>
              Newly Mastered
            </div>
            <div class="text-sm mt-2 flex flex-wrap gap-2">
              ${newlyMastered.map(id => {
                const item = dashState.set!.items.find(i => i.id === id);
                return `<span class="badge badge-success">${esc(item?.prompt || item?.answer || id)}</span>`;
              }).join('')}
            </div>
          </div>
        ` : ''}

        ${weakest.length > 0 ? `
          <div class="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30">
            <div class="font-medium text-rose-500 flex items-center gap-2">
              <i data-lucide="alert-triangle" class="w-5 h-5"></i>
              Weakest This Session
            </div>
            <div class="text-sm mt-2 flex flex-wrap gap-2">
              ${weakest.map(id => {
                const item = dashState.set!.items.find(i => i.id === id);
                const rec = dashState.records.get(id);
                const acc = rec ? Math.round((rec.correct / rec.seen) * 100) : 0;
                return `<span class="badge badge-warning">${esc(item?.prompt || item?.answer || id)} (${acc}%)</span>`;
              }).join('')}
            </div>
          </div>
        ` : ''}

        <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)]">
          <div class="font-medium text-[var(--color-text)] flex items-center gap-2">
            <i data-lucide="calendar-clock" class="w-5 h-5 text-[var(--color-accent)]"></i>
            Next Reviews
          </div>
          <div class="text-sm mt-2 flex flex-wrap gap-2">
            ${[...nextReviews.entries()]
              .sort((a, b) => a[1] - b[1])
              .slice(0, 8)
              .map(([id, due]) => {
                const item = dashState.set!.items.find(i => i.id === id);
                const days = Math.ceil((due - Date.now()) / DAY_MS);
                const label = days <= 0 ? 'Today' : days === 1 ? 'Tomorrow' : `${days}d`;
                return `<span class="badge">${esc(item?.prompt || item?.answer || id)}: ${label}</span>`;
              }).join('') || '<span class="text-[var(--color-muted)]">All caught up!</span>'}
          </div>
        </div>

        <div class="flex flex-wrap gap-3 justify-center">
          <button id="summary-restart-btn" class="btn-primary" data-lucide="repeat"><i data-lucide="repeat" class="w-4 h-4 mr-1"></i>Study Again</button>
          <button id="summary-tricky-btn" class="btn-secondary" data-lucide="zap"><i data-lucide="zap" class="w-4 h-4 mr-1"></i>Review Tricky</button>
          ${weakest.length > 0 ? `
            <button id="summary-library-btn" class="btn-secondary" data-lucide="book-open"><i data-lucide="book-open" class="w-4 h-4 mr-1"></i>Open in Library</button>
          ` : ''}
          <button id="summary-done-btn" class="btn-ghost" data-lucide="check"><i data-lucide="check" class="w-4 h-4 mr-1"></i>Done</button>
        </div>
      </div>
    `;

    icons();

    // Celebration
    if (accuracy >= 80) {
      confetti(50);
      sfx.play('win');
    }

    // Event bindings
    sessionEl.querySelector('#summary-restart-btn')?.addEventListener('click', () => startSession(config));
    sessionEl.querySelector('#summary-tricky-btn')?.addEventListener('click', () => startSession({ ...config, trickyOnly: true }));
    sessionEl.querySelector('#summary-library-btn')?.addEventListener('click', () => {
      hideSessionView();
      go('library', { set: dashState.set!.id });
    });
    sessionEl.querySelector('#summary-done-btn')?.addEventListener('click', () => {
      hideSessionView();
      renderDashboard();
    });
  }

  // ---------------------------------------------------------------------------
  // Initial Render
  // ---------------------------------------------------------------------------

  render();
  return root;
}

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

function debounce<T extends (...args: unknown[]) => void>(fn: T, ms: number): T {
  let timeout: number | undefined;
  return ((...args: unknown[]) => {
    window.clearTimeout(timeout);
    timeout = window.setTimeout(() => fn(...args), ms);
  }) as T;
}
