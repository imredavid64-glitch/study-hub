/**
 * Habits & Focus (Self-management inspired).
 * Habit tracker with heatmap, Eisenhower matrix, weekly review wizard, time-block planner.
 */
import { db } from '../../core/db.js';
import { progress } from '../../core/progress.js';
import { state } from '../../core/state.js';
import { router } from '../../core/router.js';
import { esc, todayKey } from '../../core/util.js';
import { toast, toastSuccess, toastError, confirmDialog, openDialog, icons, pageHeader, emptyState, progressBar } from '../../ui/kit.js';
import {
  newHabit,
  normalizeHabit,
  currentStreak,
  bestStreak,
  heatmapData,
  checkIn,
  checkedThisWeek,
  weeklyTarget,
  moveItemToQuadrant,
  toggleMatrixItem,
  deleteMatrixItem,
  importTasksAsMatrixItems,
  newWeeklyReview,
  prefillReviewFromStats,
  newTimeBlock,
  newMatrixItem,
  blocksOverlap,
  overlappingBlocks,
  sortBlocks,
  snapTo30,
  formatTime,
  parseTime,
  type Habit,
  type MatrixItem,
  type WeeklyReview,
  type TimeBlock,
  type Quadrant,
  HABIT_COLORS,
  QUADRANT_LABELS,
} from './habits-model.js';

const HABITS_KEY = 'habit:habits';
const MATRIX_KEY = 'habit:matrix';
const REVIEWS_KEY = 'habit:reviews';
const BLOCKS_KEY = 'habit:blocks';

function loadHabits(): Promise<Habit[]> {
  return db.get<Habit[]>('workspace', HABITS_KEY).then(arr => (arr ?? []).map(normalizeHabit));
}
async function saveHabits(habits: Habit[]): Promise<void> { await db.put('workspace', HABITS_KEY, habits); }

function loadMatrix(): Promise<MatrixItem[]> {
  return db.get<MatrixItem[]>('workspace', MATRIX_KEY).then(arr => arr ?? []);
}
async function saveMatrix(items: MatrixItem[]): Promise<void> { await db.put('workspace', MATRIX_KEY, items); }

function loadReviews(): Promise<WeeklyReview[]> {
  return db.get<WeeklyReview[]>('workspace', REVIEWS_KEY).then(arr => arr ?? []);
}
async function saveReviews(reviews: WeeklyReview[]): Promise<void> { await db.put('workspace', REVIEWS_KEY, reviews); }

function loadBlocks(): Promise<TimeBlock[]> {
  return db.get<TimeBlock[]>('workspace', BLOCKS_KEY).then(arr => arr ?? []);
}
async function saveBlocks(blocks: TimeBlock[]): Promise<void> { await db.put('workspace', BLOCKS_KEY, blocks); }

function weekStartKey(d = new Date()): string {
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return todayKey(d);
}

function weekLabel(weekStart: string): string {
  const d = new Date(weekStart + 'T12:00');
  const end = new Date(d);
  end.setDate(end.getDate() + 6);
  return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${end.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
}

function habitCardHtml(habit: Habit): string {
  const today = todayKey();
  const checked = habit.history.includes(today);
  const streak = currentStreak(habit);
  const best = bestStreak(habit);
  const thisWeek = checkedThisWeek(habit);
  const target = weeklyTarget(habit);
  const pct = target > 0 ? Math.round((thisWeek / target) * 100) : 0;
  const heatmap = heatmapData(habit, 12);

  return `
    <article class="card p-4" data-habit="${esc(habit.id)}">
      <div class="flex items-start justify-between gap-3">
        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-2 mb-2">
            <div class="w-3 h-3 rounded-full flex-shrink-0" style="background:${habit.color}"></div>
            <h3 class="font-medium text-[var(--color-text)] truncate">${esc(habit.title)}</h3>
            ${habit.archived ? '<span class="badge badge-ghost badge-sm">Archived</span>' : ''}
          </div>
          <div class="flex items-center gap-4 text-sm text-[var(--color-muted)]">
            <span class="flex items-center gap-1"><i data-lucide="fire" class="w-3 h-3"></i>${streak} day streak</span>
            <span class="flex items-center gap-1"><i data-lucide="trophy" class="w-3 h-3"></i>Best: ${best}</span>
            <span class="flex items-center gap-1"><i data-lucide="target" class="w-3 h-3"></i>${thisWeek}/${target} this week</span>
          </div>
          ${pct > 0 ? progressBar(pct, `${thisWeek}/${target}`) : ''}
        </div>
        <div class="flex flex-col items-end gap-2">
          <button type="button" class="${checked ? 'btn-success' : 'btn-primary'} w-20 h-20 rounded-full flex items-center justify-center text-2xl transition" data-checkin ${habit.archived ? 'disabled' : ''}>
            ${checked ? '<i data-lucide="check" class="w-8 h-8"></i>' : '+'}
          </button>
          <div class="flex items-center gap-1">
            <button type="button" class="btn-ghost btn-sm p-1" data-edit-habit aria-label="Edit"><i data-lucide="edit-2" class="w-4 h-4"></i></button>
            <button type="button" class="btn-ghost btn-sm p-1 ${habit.archived ? 'text-[var(--color-accent)]' : ''}" data-archive-habit aria-label="${habit.archived ? 'Unarchive' : 'Archive'}"><i data-lucide="${habit.archived ? 'archive-restore' : 'archive'}" class="w-4 h-4"></i></button>
            <button type="button" class="btn-ghost btn-sm p-1 text-[var(--color-danger)]" data-delete-habit aria-label="Delete"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
          </div>
        </div>
      </div>

      <!-- Heatmap -->
      <div class="mt-4" data-heatmap>
        <div class="flex items-center gap-2 overflow-x-auto pb-2">
          ${heatmap.map(w => `
            <div class="flex flex-col items-center gap-1 flex-shrink-0" style="width: 52px" title="${weekLabel(w.week)} (${w.count}/${weeklyTarget(habit)})">
              <span class="text-xs text-[var(--color-muted)]">${new Date(w.week + 'T12:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
              <div class="flex flex-col gap-1">
                ${w.days.map(d => `
                  <div class="w-6 h-6 rounded ${d.scheduled ? (d.checked ? 'bg-emerald-500' : 'bg-[var(--color-border)]') : 'bg-transparent border border-[var(--color-border)]'} ${d.date === today ? 'ring-2 ring-[var(--color-accent)]' : ''}" title="${d.date}: ${d.scheduled ? (d.checked ? 'Done' : 'Scheduled') : 'Not scheduled'}"></div>
                `).join('')}
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    </article>`;
}

function matrixHtml(items: MatrixItem[]): string {
  return `
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      ${([0, 1, 2, 3] as Quadrant[]).map(q => {
        const qItems = items.filter(i => i.quadrant === q && !i.done);
        const doneItems = items.filter(i => i.quadrant === q && i.done);
        const label = QUADRANT_LABELS[q];
        return `
          <div class="card p-4 flex flex-col" style="border-left: 4px solid ${label.color}" data-quadrant="${q}">
            <div class="flex items-center justify-between mb-3">
              <div class="flex items-center gap-2">
                <i data-lucide="${label.icon}" class="w-5 h-5" style="color:${label.color}"></i>
                <h3 class="font-semibold">${label.title}</h3>
              </div>
              <span class="badge badge-sm" style="background:${label.color}22;color:${label.color}">${qItems.length}</span>
            </div>
            <div class="flex-1 overflow-y-auto space-y-2 min-h-[200px]" data-quadrant-items="${q}">
              ${qItems.map(item => `
                <div class="matrix-item p-3 rounded-lg bg-[var(--color-card)] border border-[var(--color-border)] flex items-center gap-2 group" data-item="${esc(item.id)}" draggable="true">
                  <input type="checkbox" class="w-4 h-4 accent-[var(--color-accent)]" ${item.done ? 'checked' : ''} data-toggle-done />
                  <span class="flex-1 text-[var(--color-text)] break-all">${esc(item.title)}</span>
                  ${item.dueDate ? `<span class="badge badge-sm badge-ghost">${new Date(item.dueDate).toLocaleDateString()}</span>` : ''}
                  <div class="opacity-0 group-hover:opacity-100 flex items-center gap-1">
                    <button type="button" class="btn-ghost btn-sm p-1" data-move-q data-q="${(q + 1) % 4}" title="Move right" aria-label="Move to ${QUADRANT_LABELS[((q + 1) % 4) as Quadrant].title}"><i data-lucide="chevron-right" class="w-4 h-4"></i></button>
                    <button type="button" class="btn-ghost btn-sm p-1" data-move-q data-q="${(q + 3) % 4}" title="Move left" aria-label="Move to ${QUADRANT_LABELS[((q + 3) % 4) as Quadrant].title}"><i data-lucide="chevron-left" class="w-4 h-4"></i></button>
                    <button type="button" class="btn-ghost btn-sm p-1 text-[var(--color-danger)]" data-delete-item aria-label="Delete"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
                  </div>
                </div>
              `).join('')}
              ${qItems.length === 0 ? `<p class="text-sm text-[var(--color-muted)] text-center py-8">Drop tasks here or click +</p>` : ''}
            </div>
            ${doneItems.length ? `
              <details class="mt-2">
                <summary class="text-sm text-[var(--color-muted)] cursor-pointer">Done (${doneItems.length})</summary>
                <div class="space-y-1 mt-2">
                  ${doneItems.map(item => `
                    <div class="matrix-item p-2 rounded bg-[var(--color-card)]/50 flex items-center gap-2 opacity-60" data-item="${esc(item.id)}">
                      <input type="checkbox" class="w-4 h-4 accent-[var(--color-accent)]" checked data-toggle-done />
                      <span class="flex-1 text-[var(--color-text)] line-through break-all">${esc(item.title)}</span>
                    </div>
                  `).join('')}
                </div>
              </details>
            ` : ''}
            <button type="button" class="btn-ghost btn-sm w-full justify-start mt-2" data-add-item-q="${q}"><i data-lucide="plus" class="w-4 h-4 mr-1"></i>Add item</button>
          </div>
        `;
      }).join('')}
    </div>`;
}

function reviewWizardHtml(review: WeeklyReview, stats: ReturnType<typeof prefillReviewFromStats>): string {
  return `
    <div class="space-y-6 max-w-2xl mx-auto">
      <div class="text-center mb-4">
        <h3 class="text-lg font-semibold">Weekly Review: ${weekLabel(review.week)}</h3>
        <p class="text-sm text-[var(--color-muted)]">Reflect on your week and plan ahead</p>
      </div>

      ${stats.actualHours !== undefined ? `
        <div class="card p-4 bg-[var(--color-accent-soft)] border-[var(--color-accent)]">
          <h4 class="font-medium mb-2">This week's stats</h4>
          <div class="grid grid-cols-3 gap-4 text-center">
            <div><div class="text-2xl font-bold">${stats.actualHours}h</div><div class="text-sm text-[var(--color-muted)]">Studied</div></div>
            <div><div class="text-2xl font-bold">${stats.xpEarned}</div><div class="text-sm text-[var(--color-muted)]">XP earned</div></div>
            <div><div class="text-2xl font-bold">${stats.streakAtWeekEnd}</div><div class="text-sm text-[var(--color-muted)]">Streak</div></div>
          </div>
        </div>
      ` : ''}

      <div class="space-y-4">
        <div>
          <label class="block text-sm font-medium mb-1">What went well? (Wins)</label>
          <textarea class="w-full input min-h-[80px] resize-y" data-wins>${esc(review.wins)}</textarea>
        </div>
        <div>
          <label class="block text-sm font-medium mb-1">What was challenging? (Struggles)</label>
          <textarea class="w-full input min-h-[80px] resize-y" data-struggles>${esc(review.struggles)}</textarea>
        </div>
        <div>
          <label class="block text-sm font-medium mb-1">Top 3 priorities for next week</label>
          <textarea class="w-full input min-h-[80px] resize-y" data-next-week>${esc(review.nextWeekTop3)}</textarea>
        </div>
        <div>
          <label class="block text-sm font-medium mb-1">Target study hours for next week</label>
          <input type="number" class="w-full input" min="0" max="100" step="0.5" value="${review.hoursTarget}" data-hours-target />
        </div>
      </div>

      <div class="flex justify-end gap-2 pt-4 border-t border-[var(--color-border)]">
        <button type="button" class="btn-secondary" data-cancel-review>Cancel</button>
        <button type="button" class="btn-primary" data-save-review>Save Review</button>
      </div>
    </div>`;
}

function timeBlockHtml(block: TimeBlock, blocks: TimeBlock[]): string {
  const conflicts = overlappingBlocks(blocks, block);
  const top = block.startMin;
  const height = block.duration;
  const left = 60; // Time label width

  return `
    <div class="time-block absolute" style="top: ${top}px; height: ${height}px; left: ${left}px; right: 0; z-index: ${conflicts.length ? 10 : 1};" data-block="${esc(block.id)}">
      <div class="block-content h-full rounded-lg px-2 py-1 flex items-center gap-2 cursor-move hover:shadow-md transition ${conflicts.length ? 'ring-2 ring-[var(--color-danger)]' : ''} ${block.color ? 'border-l-4' : ''}" style="${block.color ? `border-color: ${block.color}; background: ${block.color}22;` : ''}">
        <span class="text-xs font-medium text-[var(--color-text)] truncate">${esc(block.title)}</span>
        <span class="text-xs text-[var(--color-muted)]">${formatTime(block.startMin)}–${formatTime(block.startMin + block.duration)}</span>
        <button type="button" class="btn-ghost btn-sm p-1 ml-auto opacity-0 group-hover:opacity-100" data-del-block aria-label="Delete"><i data-lucide="trash-2" class="w-3 h-3"></i></button>
      </div>
      <div class="resize-handle top-0 h-1 w-full cursor-n-resize" data-resize="start"></div>
      <div class="resize-handle bottom-0 h-1 w-full cursor-n-resize" data-resize="end"></div>
    </div>`;
}

function dayColumnHtml(date: string, blocks: TimeBlock[], isToday: boolean): string {
  const dayBlocks = sortBlocks(blocks.filter(b => b.date === date));
  const d = new Date(date + 'T12:00');
  const label = d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

  return `
    <div class="day-column relative flex-1 min-w-[200px] border-r border-[var(--color-border)] ${isToday ? 'bg-[var(--color-accent-soft)]' : ''}" data-date="${date}">
      <div class="sticky top-0 p-2 bg-[var(--color-panel)] border-b border-[var(--color-border)] ${isToday ? 'bg-[var(--color-accent-soft)]' : ''}">
        <div class="font-medium ${isToday ? 'text-[var(--color-accent)]' : ''}">${esc(label)}${isToday ? ' <span class="badge badge-sm badge-accent">Today</span>' : ''}</div>
      </div>
      <div class="time-grid relative h-[600px] overflow-y-auto" style="background-image: linear-gradient(to right, transparent 60px, var(--color-border) 60px), repeating-linear-gradient(to bottom, transparent, transparent 29px, var(--color-border) 30px);">
        ${Array.from({ length: 24 }, (_, h) => `
          <div class="time-label absolute left-0 top-[${h * 60}px] w-14 px-1 text-right text-xs text-[var(--color-muted)]">${String(h).padStart(2, '0')}:00</div>
        `).join('')}
        <div class="blocks-container absolute inset-0 pl-14" data-blocks-date="${date}">
          ${dayBlocks.map(b => timeBlockHtml(b, blocks)).join('')}
        </div>
        <div class="drop-zone absolute inset-0 pl-14" data-drop-date="${date}"></div>
      </div>
    </div>`;
}

export function habitsView(): HTMLElement {
  const root = document.createElement('div');
  root.className = 'h-full flex flex-col';

  let habits: Habit[] = [];
  let matrixItems: MatrixItem[] = [];
  let reviews: WeeklyReview[] = [];
  let blocks: TimeBlock[] = [];
  let activeTab: 'habits' | 'matrix' | 'review' | 'planner' = 'habits';
  let draggedBlock: TimeBlock | null = null;
  let draggedHabitId: string | null = null;

  async function init() {
    [habits, matrixItems, reviews, blocks] = await Promise.all([
      loadHabits(),
      loadMatrix(),
      loadReviews(),
      loadBlocks(),
    ]);
    // Auto-import tasks from state
    const stateTasks = state.getState().tasks.filter(t => t.status !== 'done' && t.status !== 'archived');
    if (stateTasks.length && !matrixItems.some(m => m.taskId)) {
      const imported = importTasksAsMatrixItems(stateTasks.map(t => ({ id: t.id, title: t.title, dueDate: t.dueDate, priority: t.priority })));
      matrixItems = [...matrixItems, ...imported];
      await saveMatrix(matrixItems);
    }
    render();
  }

  function render() {
    root.innerHTML = `
      <div class="h-full flex flex-col">
        ${pageHeader('Habits & Focus', 'Build routines, prioritize work, and plan your time', `
          <div class="flex items-center gap-2">
            <button type="button" class="btn-primary" data-new-habit><i data-lucide="plus" class="w-4 h-4 mr-1"></i>New Habit</button>
            <button type="button" class="btn-secondary" data-new-review><i data-lucide="clipboard-list" class="w-4 h-4 mr-1"></i>Weekly Review</button>
          </div>
        `)}

        <div class="flex-1 flex overflow-hidden">
          <!-- Tab navigation -->
          <nav class="flex flex-col gap-1 p-3 border-r border-[var(--color-border)] w-40 flex-shrink-0" role="tablist" aria-label="Habits sections">
            ${([
              { id: 'habits', label: 'Habits', icon: 'heart-pulse' },
              { id: 'matrix', label: 'Matrix', icon: 'layout-grid' },
              { id: 'review', label: 'Reviews', icon: 'clipboard-list' },
              { id: 'planner', label: 'Planner', icon: 'calendar-days' },
            ] as const).map(t => `
              <button type="button" role="tab" aria-selected="${activeTab === t.id}" class="tab-btn w-full text-left px-3 py-2 rounded-lg transition flex items-center gap-3 ${activeTab === t.id ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]' : 'hover:bg-[var(--color-border)] text-[var(--color-muted)]'}" data-tab="${t.id}">
                <i data-lucide="${t.icon}" class="w-5 h-5"></i>
                <span>${t.label}</span>
              </button>
            `).join('')}
          </nav>

          <!-- Tab panels -->
          <main class="flex-1 overflow-auto p-4 lg:p-6">
            ${activeTab === 'habits' ? renderHabitsTab() : ''}
            ${activeTab === 'matrix' ? renderMatrixTab() : ''}
            ${activeTab === 'review' ? renderReviewTab() : ''}
            ${activeTab === 'planner' ? renderPlannerTab() : ''}
          </main>
        </div>
      </div>
    `;
    icons();
    bindEvents();
  }

  function renderHabitsTab(): string {
    const activeHabits = habits.filter(h => !h.archived);
    const archivedHabits = habits.filter(h => h.archived);

    return `
      <div class="space-y-6">
        ${activeHabits.length ? `
          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" data-habits-grid>
            ${activeHabits.map(h => habitCardHtml(h)).join('')}
          </div>
        ` : emptyState('heart-pulse', 'No habits yet', 'Create your first habit to start building streaks', '<button class="btn-primary" data-new-habit>Create Habit</button>')}

        ${archivedHabits.length ? `
          <details class="border border-[var(--color-border)] rounded-lg">
            <summary class="p-3 font-medium flex items-center justify-between cursor-pointer">
              <span class="flex items-center gap-2"><i data-lucide="archive" class="w-5 h-5"></i>Archived (${archivedHabits.length})</span>
              <i data-lucide="chevron-down" class="w-5 h-5 text-[var(--color-muted)]"></i>
            </summary>
            <div class="p-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              ${archivedHabits.map(h => habitCardHtml(h)).join('')}
            </div>
          </details>
        ` : ''}
      </div>`;
  }

  function renderMatrixTab(): string {
    return `
      <div class="space-y-4">
        <div class="flex items-center justify-between">
          <h3 class="font-semibold">Eisenhower Matrix</h3>
          <div class="flex items-center gap-2">
            <button type="button" class="btn-secondary btn-sm" data-import-tasks><i data-lucide="download" class="w-4 h-4 mr-1"></i>Import from Tasks</button>
            <button type="button" class="btn-primary btn-sm" data-new-matrix-item><i data-lucide="plus" class="w-4 h-4 mr-1"></i>Add Item</button>
          </div>
        </div>
        <div data-matrix-grid>${matrixHtml(matrixItems)}</div>
      </div>`;
  }

  function renderReviewTab(): string {
    const sortedReviews = [...reviews].sort((a, b) => b.week.localeCompare(a.week));

    return `
      <div class="space-y-4 max-w-3xl mx-auto">
        <div class="flex items-center justify-between">
          <h3 class="font-semibold">Weekly Reviews</h3>
          <button type="button" class="btn-primary" data-new-review><i data-lucide="plus" class="w-4 h-4 mr-1"></i>New Review</button>
        </div>

        ${sortedReviews.length ? `
          <div class="space-y-3">
            ${sortedReviews.map(r => `
              <article class="card p-4" data-review="${esc(r.week)}">
                <div class="flex items-start justify-between gap-3">
                  <div>
                    <div class="font-medium">${weekLabel(r.week)}</div>
                    <div class="text-sm text-[var(--color-muted)] mt-1">Target: ${r.hoursTarget}h ${r.actualHours !== undefined ? `· Actual: ${r.actualHours}h` : ''} ${r.xpEarned !== undefined ? `· XP: ${r.xpEarned}` : ''}</div>
                  </div>
                  <div class="flex items-center gap-2">
                    <button type="button" class="btn-ghost btn-sm" data-view-review><i data-lucide="eye" class="w-4 h-4"></i></button>
                    <button type="button" class="btn-ghost btn-sm text-[var(--color-danger)]" data-delete-review><i data-lucide="trash-2" class="w-4 h-4"></i></button>
                  </div>
                </div>
                <div class="mt-3 space-y-2 text-sm hidden" data-review-content>
                  ${r.wins ? `<div><span class="font-medium text-green-600">Wins:</span> ${esc(r.wins)}</div>` : ''}
                  ${r.struggles ? `<div><span class="font-medium text-red-600">Struggles:</span> ${esc(r.struggles)}</div>` : ''}
                  ${r.nextWeekTop3 ? `<div><span class="font-medium text-blue-600">Next week:</span> ${esc(r.nextWeekTop3)}</div>` : ''}
                </div>
              </article>
            `).join('')}
          </div>
        ` : emptyState('clipboard-list', 'No reviews yet', 'Start a weekly review to reflect and plan', '<button class="btn-primary" data-new-review>Create Review</button>')}
      </div>`;
  }

  function renderPlannerTab(): string {
    const today = todayKey();
    const weekStart = weekStartKey();
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(weekStart + 'T12:00');
      d.setDate(d.getDate() + i);
      return todayKey(d);
    });

    return `
      <div class="space-y-4">
        <div class="flex items-center justify-between flex-wrap gap-2">
          <div class="flex items-center gap-2">
            <button type="button" class="btn-ghost btn-sm" data-prev-week><i data-lucide="chevron-left" class="w-4 h-4"></i></button>
            <span class="font-medium">${weekLabel(weekStart)}</span>
            <button type="button" class="btn-ghost btn-sm" data-next-week><i data-lucide="chevron-right" class="w-4 h-4"></i></button>
            <button type="button" class="btn-secondary btn-sm ml-2" data-today-week><i data-lucide="calendar" class="w-4 h-4 mr-1"></i>This Week</button>
          </div>
          <div class="flex items-center gap-2">
            <button type="button" class="btn-primary btn-sm" data-new-block><i data-lucide="plus" class="w-4 h-4 mr-1"></i>Add Block</button>
            <button type="button" class="btn-secondary btn-sm" data-focus-timer><i data-lucide="timer" class="w-4 h-4 mr-1"></i>Focus Timer</button>
          </div>
        </div>

        <div class="grid grid-cols-7 gap-0 overflow-x-auto min-w-max" style="grid-template-columns: repeat(7, minmax(200px, 1fr));" data-week-grid>
          ${days.map(d => dayColumnHtml(d, blocks, d === today)).join('')}
        </div>
      </div>`;
  }

  function bindEvents() {
    // Tabs
    root.querySelectorAll<HTMLElement>('[data-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        activeTab = (btn as HTMLElement).dataset.tab as typeof activeTab;
        render();
      });
    });

    // ===== HABITS =====
    root.querySelector('[data-new-habit]')?.addEventListener('click', () => openHabitDialog());
    root.querySelectorAll<HTMLElement>('[data-edit-habit]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const card = (e.target as HTMLElement).closest('[data-habit]') as HTMLElement | null;
        const id = card?.dataset.habit;
        if (id) openHabitDialog(habits.find(h => h.id === id)!);
      });
    });
    root.querySelectorAll<HTMLElement>('[data-checkin]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const card = (e.target as HTMLElement).closest('[data-habit]') as HTMLElement | null;
        const id = card?.dataset.habit;
        const habit = habits.find(h => h.id === id);
        if (!habit || habit.archived) return;
        const today = todayKey();
        const checked = habit.history.includes(today);
        if (checked) {
          habit.history = habit.history.filter(d => d !== today);
          await saveHabits(habits);
          toast('Check-in removed');
        } else {
          const updated = checkIn(habit);
          const idx = habits.findIndex(h => h.id === id);
          if (idx >= 0) habits[idx] = updated;
          await saveHabits(habits);
          progress.award(5, 'habits');
          toastSuccess('Habit completed! +5 XP');
        }
        render();
      });
    });
    root.querySelectorAll<HTMLElement>('[data-archive-habit]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const card = (e.target as HTMLElement).closest('[data-habit]') as HTMLElement | null;
        const id = card?.dataset.habit;
        const habit = habits.find(h => h.id === id);
        if (habit) {
          habit.archived = !habit.archived;
          habit.updatedAt = Date.now();
          await saveHabits(habits);
          render();
        }
      });
    });
    root.querySelectorAll<HTMLElement>('[data-delete-habit]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const card = (e.target as HTMLElement).closest('[data-habit]') as HTMLElement | null;
        const id = card?.dataset.habit;
        const ok = await confirmDialog('Delete this habit permanently?');
        if (ok) {
          habits = habits.filter(h => h.id !== id);
          await saveHabits(habits);
          render();
        }
      });
    });

    // ===== MATRIX =====
    root.querySelector('[data-import-tasks]')?.addEventListener('click', async () => {
      const stateTasks = state.getState().tasks.filter(t => t.status !== 'done' && t.status !== 'archived');
      const imported = importTasksAsMatrixItems(stateTasks.map(t => ({ id: t.id, title: t.title, dueDate: t.dueDate, priority: t.priority })));
      matrixItems = [...matrixItems, ...imported];
      await saveMatrix(matrixItems);
      toastSuccess(`Imported ${imported.length} tasks`);
      render();
    });
    root.querySelector('[data-new-matrix-item]')?.addEventListener('click', () => openMatrixItemDialog());
    root.querySelectorAll<HTMLElement>('[data-add-item-q]').forEach(btn => {
      btn.addEventListener('click', () => {
        const q = parseInt((btn as HTMLElement).dataset.addItemQ!) as Quadrant;
        openMatrixItemDialog(undefined, q);
      });
    });
    root.querySelectorAll<HTMLElement>('[data-toggle-done]').forEach(cb => {
      cb.addEventListener('change', async (e) => {
        const item = (e.target as HTMLElement).closest('[data-item]') as HTMLElement | null;
        const id = item?.dataset.item;
        if (id) {
          matrixItems = toggleMatrixItem(matrixItems, id);
          await saveMatrix(matrixItems);
          render();
        }
      });
    });
    root.querySelectorAll<HTMLElement>('[data-move-q]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const item = (btn as HTMLElement).closest('[data-item]') as HTMLElement | null;
        const id = item?.dataset.item;
        const q = parseInt((btn as HTMLElement).dataset.q!) as Quadrant;
        if (id) {
          matrixItems = moveItemToQuadrant(matrixItems, id, q);
          await saveMatrix(matrixItems);
          render();
        }
      });
    });
    root.querySelectorAll<HTMLElement>('[data-delete-item]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const item = (e.target as HTMLElement).closest('[data-item]') as HTMLElement | null;
        const id = item?.dataset.item;
        if (id) {
          matrixItems = deleteMatrixItem(matrixItems, id);
          await saveMatrix(matrixItems);
          render();
        }
      });
    });

    // Drag and drop for matrix
    Array.from(root.querySelectorAll<HTMLElement>('[data-item]')).forEach((el: HTMLElement) => {
      el.addEventListener('dragstart', (e: DragEvent) => {
        draggedHabitId = (e.target as HTMLElement).dataset.item!;
        el.classList.add('opacity-50');
        e.dataTransfer!.effectAllowed = 'move';
      });
      el.addEventListener('dragend', () => {
        el.classList.remove('opacity-50');
        draggedHabitId = null;
      });
    });
    Array.from(root.querySelectorAll<HTMLElement>('[data-quadrant-items]')).forEach((zone: HTMLElement) => {
      zone.addEventListener('dragover', (e: DragEvent) => {
        e.preventDefault();
        e.dataTransfer!.dropEffect = 'move';
        zone.classList.add('bg-[var(--color-accent-soft)]');
      });
      zone.addEventListener('dragleave', () => {
        zone.classList.remove('bg-[var(--color-accent-soft)]');
      });
      zone.addEventListener('drop', async (e: DragEvent) => {
        e.preventDefault();
        zone.classList.remove('bg-[var(--color-accent-soft)]');
        if (draggedHabitId) {
          const q = parseInt(zone.dataset.quadrantItems!) as Quadrant;
          matrixItems = moveItemToQuadrant(matrixItems, draggedHabitId, q);
          await saveMatrix(matrixItems);
          render();
        }
      });
    });

    // ===== REVIEWS =====
    root.querySelector('[data-new-review]')?.addEventListener('click', () => openReviewDialog());
    root.querySelectorAll<HTMLElement>('[data-view-review]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const card = (e.target as HTMLElement).closest('[data-review]') as HTMLElement | null;
        const content = card?.querySelector('[data-review-content]') as HTMLElement;
        if (content) content.classList.toggle('hidden');
      });
    });
    root.querySelectorAll<HTMLElement>('[data-delete-review]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const card = (e.target as HTMLElement).closest('[data-review]') as HTMLElement | null;
        const id = card?.dataset.review;
        const ok = await confirmDialog('Delete this review?');
        if (ok && id) {
          reviews = reviews.filter(r => r.week !== id);
          await saveReviews(reviews);
          render();
        }
      });
    });

    // ===== PLANNER =====
    root.querySelector('[data-prev-week]')?.addEventListener('click', () => {
      // Would need to track current week - simplified for now
    });
    root.querySelector('[data-next-week]')?.addEventListener('click', () => {});
    root.querySelector('[data-today-week]')?.addEventListener('click', () => {});
    root.querySelector('[data-new-block]')?.addEventListener('click', () => openBlockDialog(todayKey()));
    root.querySelector('[data-focus-timer]')?.addEventListener('click', () => {
      router.navigate('learn');
    });

    // Block drag and drop
    Array.from(root.querySelectorAll<HTMLElement>('[data-block]')).forEach((el: HTMLElement) => {
      el.addEventListener('dragstart', (e: DragEvent) => {
        const id = el.dataset.block!;
        draggedBlock = blocks.find(b => b.id === id) || null;
        el.classList.add('opacity-50');
        e.dataTransfer!.effectAllowed = 'move';
      });
      el.addEventListener('dragend', () => {
        el.classList.remove('opacity-50');
        draggedBlock = null;
      });
    });
    Array.from(root.querySelectorAll<HTMLElement>('[data-drop-date]')).forEach((zone: HTMLElement) => {
      zone.addEventListener('dragover', (e: DragEvent) => {
        e.preventDefault();
        e.dataTransfer!.dropEffect = 'move';
        zone.classList.add('bg-[var(--color-accent-soft)]/50');
      });
      zone.addEventListener('dragleave', () => {
        zone.classList.remove('bg-[var(--color-accent-soft)]/50');
      });
      zone.addEventListener('drop', async (e: DragEvent) => {
        e.preventDefault();
        zone.classList.remove('bg-[var(--color-accent-soft)]/50');
        if (draggedBlock) {
          const date = zone.dataset.dropDate!;
          const rect = zone.getBoundingClientRect();
          const y = e.clientY - rect.top;
          const startMin = Math.max(0, Math.round(y / 30) * 30); // 30min per 60px
          draggedBlock.date = date;
          draggedBlock.startMin = snapTo30(startMin);
          draggedBlock.updatedAt = Date.now();
          await saveBlocks(blocks);
          render();
        }
      });
    });

    root.querySelectorAll<HTMLElement>('[data-del-block]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const block = (e.target as HTMLElement).closest('[data-block]') as HTMLElement | null;
        const id = block?.dataset.block;
        if (id) {
          blocks = blocks.filter(b => b.id !== id);
          await saveBlocks(blocks);
          render();
        }
      });
    });

    // Cleanup
    const observer = new MutationObserver(() => {
      if (!root.isConnected) observer.disconnect();
    });
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
  }

  // ===== DIALOGS =====
  function openHabitDialog(habit?: Habit): void {
    const isNew = !habit;
    const h = habit || newHabit();
    const d = openDialog(isNew ? 'New Habit' : 'Edit Habit', { wide: true });
    d.body.innerHTML = `
      <div class="space-y-4">
        <div>
          <label class="block text-sm font-medium mb-1">Title</label>
          <input type="text" class="w-full input" value="${esc(h.title)}" data-title placeholder="e.g. Read 20 minutes" />
        </div>
        <div>
          <label class="block text-sm font-medium mb-1">Frequency</label>
          <select class="w-full input" data-frequency>
            <option value="daily" ${h.frequency === 'daily' ? 'selected' : ''}>Daily</option>
            <option value="weekdays" ${h.frequency === 'weekdays' ? 'selected' : ''}>Weekdays only</option>
            <option value="n_per_week" ${h.frequency === 'n_per_week' ? 'selected' : ''}>N times per week</option>
          </select>
        </div>
        <div id="schedule-options" class="space-y-2">
          ${h.frequency === 'weekdays' ? `
            <label class="block text-sm font-medium mb-1">Days</label>
            <div class="flex flex-wrap gap-2">
              ${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((d, i) => `
                <label class="btn-ghost btn-sm px-3 ${h.schedule.includes(i) ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]' : ''}">
                  <input type="checkbox" class="mr-1" value="${i}" ${h.schedule.includes(i) ? 'checked' : ''} data-day>${d}
                </label>
              `).join('')}
            </div>
          ` : h.frequency === 'n_per_week' ? `
            <label class="block text-sm font-medium mb-1">Target per week</label>
            <input type="number" class="w-full input" min="1" max="7" value="${h.schedule[0] || 1}" data-n-per-week />
          ` : ''}
        </div>
        <div>
          <label class="block text-sm font-medium mb-1">Color</label>
          <div class="flex gap-2">
            ${HABIT_COLORS.map(c => `
              <button type="button" class="w-8 h-8 rounded-full ${h.color === c ? 'ring-2 ring-[var(--color-accent)] ring-offset-2' : ''}" style="background:${c}" data-color="${c}" aria-pressed="${h.color === c}"></button>
            `).join('')}
          </div>
        </div>
        <div class="flex justify-end gap-2 pt-4 border-t border-[var(--color-border)]">
          <button type="button" class="btn-secondary" data-cancel>Cancel</button>
          <button type="button" class="btn-primary" data-save>${isNew ? 'Create' : 'Save'}</button>
        </div>
      </div>`;
    icons();

    d.body.querySelector('[data-frequency]')?.addEventListener('change', (e) => {
      const val = (e.target as HTMLSelectElement).value;
      const scheduleDiv = d.body.querySelector('#schedule-options')!;
      if (val === 'weekdays') {
        scheduleDiv.innerHTML = `
          <label class="block text-sm font-medium mb-1">Days</label>
          <div class="flex flex-wrap gap-2">
            ${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((d, i) => `
              <label class="btn-ghost btn-sm px-3 ${h.schedule.includes(i) ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]' : ''}">
                <input type="checkbox" class="mr-1" value="${i}" ${h.schedule.includes(i) ? 'checked' : ''} data-day>${d}
              </label>
            `).join('')}
          </div>`;
      } else if (val === 'n_per_week') {
        scheduleDiv.innerHTML = `
          <label class="block text-sm font-medium mb-1">Target per week</label>
          <input type="number" class="w-full input" min="1" max="7" value="${h.schedule[0] || 1}" data-n-per-week />`;
      } else {
        scheduleDiv.innerHTML = '';
      }
      icons();
    });

    d.body.querySelectorAll<HTMLElement>('[data-color]').forEach(btn => {
      btn.addEventListener('click', () => {
        d.body.querySelectorAll<HTMLElement>('[data-color]').forEach(b => b.classList.remove('ring-2', 'ring-[var(--color-accent)]', 'ring-offset-2'));
        (btn as HTMLElement).classList.add('ring-2', 'ring-[var(--color-accent)]', 'ring-offset-2');
      });
    });

    d.body.querySelector('[data-save]')?.addEventListener('click', async () => {
      const title = (d.body.querySelector('[data-title]') as HTMLInputElement).value.trim();
      if (!title) return toastError('Title is required');
      const frequency = (d.body.querySelector('[data-frequency]') as HTMLSelectElement).value as 'daily' | 'weekdays' | 'n_per_week';
      let schedule: number[] = [];
      if (frequency === 'weekdays') {
        schedule = Array.from(d.body.querySelectorAll<HTMLElement>('[data-day]:checked')).map(cb => parseInt((cb as HTMLInputElement).value));
      } else if (frequency === 'n_per_week') {
        schedule = [parseInt((d.body.querySelector('[data-n-per-week]') as HTMLInputElement).value) || 1];
      }
      const color = (d.body.querySelector('[data-color].ring-2') as HTMLElement)?.dataset.color || HABIT_COLORS[0];

      if (isNew) {
        const newH = newHabit({ title, frequency, schedule, color });
        habits = [newH, ...habits];
      } else {
        h.title = title;
        h.frequency = frequency;
        h.schedule = schedule;
        h.color = color;
        h.updatedAt = Date.now();
      }
      await saveHabits(habits);
      d.close();
      render();
      toastSuccess(isNew ? 'Habit created' : 'Habit updated');
    });
  }

  function openMatrixItemDialog(item?: MatrixItem, defaultQuadrant: Quadrant = 1): void {
    const isNew = !item;
    const i = item || newMatrixItem({}, Date.now());
    i.quadrant = defaultQuadrant;
    const d = openDialog(isNew ? 'New Matrix Item' : 'Edit Item', { wide: false });
    d.body.innerHTML = `
      <div class="space-y-4">
        <div>
          <label class="block text-sm font-medium mb-1">Title</label>
          <input type="text" class="w-full input" value="${esc(i.title)}" data-title placeholder="What needs to be done?" />
        </div>
        <div>
          <label class="block text-sm font-medium mb-1">Quadrant</label>
          <select class="w-full input" data-quadrant>
            ${([0,1,2,3] as Quadrant[]).map(q => `<option value="${q}" ${i.quadrant === q ? 'selected' : ''}>${QUADRANT_LABELS[q].title}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="block text-sm font-medium mb-1">Due date (optional)</label>
          <input type="date" class="w-full input" value="${i.dueDate ? new Date(i.dueDate).toISOString().split('T')[0] : ''}" data-due-date />
        </div>
        <div class="flex justify-end gap-2 pt-4 border-t border-[var(--color-border)]">
          <button type="button" class="btn-secondary" data-cancel>Cancel</button>
          <button type="button" class="btn-primary" data-save>${isNew ? 'Add' : 'Save'}</button>
        </div>
      </div>`;
    icons();

    d.body.querySelector('[data-save]')?.addEventListener('click', async () => {
      const title = (d.body.querySelector('[data-title]') as HTMLInputElement).value.trim();
      if (!title) return toastError('Title is required');
      const quadrant = parseInt((d.body.querySelector('[data-quadrant]') as HTMLSelectElement).value) as Quadrant;
      const dueDate = (d.body.querySelector('[data-due-date]') as HTMLInputElement).value;

      if (isNew) {
        const newItem = newMatrixItem({ title, quadrant, dueDate: dueDate ? new Date(dueDate).getTime() : undefined });
        matrixItems = [newItem, ...matrixItems];
      } else {
        i.title = title;
        i.quadrant = quadrant;
        i.dueDate = dueDate ? new Date(dueDate).getTime() : undefined;
        i.updatedAt = Date.now();
      }
      await saveMatrix(matrixItems);
      d.close();
      render();
      toastSuccess(isNew ? 'Item added' : 'Item updated');
    });
  }

  function openReviewDialog(review?: WeeklyReview): void {
    const week = review?.week || weekStartKey();
    const isNew = !review;
    const r = review || newWeeklyReview(week);

    // Get stats for prefill
    const history = progress.history(7);
    const streak = progress.streakDays();
    const stats = prefillReviewFromStats(week, history, streak);

    const d = openDialog('Weekly Review', { wide: true });
    d.body.innerHTML = reviewWizardHtml(r, stats);
    icons();

    d.body.querySelector('[data-save-review]')?.addEventListener('click', async () => {
      const wins = (d.body.querySelector('[data-wins]') as HTMLTextAreaElement).value;
      const struggles = (d.body.querySelector('[data-struggles]') as HTMLTextAreaElement).value;
      const nextWeekTop3 = (d.body.querySelector('[data-next-week]') as HTMLTextAreaElement).value;
      const hoursTarget = parseFloat((d.body.querySelector('[data-hours-target]') as HTMLInputElement).value) || 10;

      if (isNew) {
        const newR = newWeeklyReview(week, { wins, struggles, nextWeekTop3, hoursTarget, ...stats });
        reviews = [newR, ...reviews];
      } else {
        r.wins = wins;
        r.struggles = struggles;
        r.nextWeekTop3 = nextWeekTop3;
        r.hoursTarget = hoursTarget;
        r.updatedAt = Date.now();
      }
      await saveReviews(reviews);
      d.close();
      render();
      toastSuccess(isNew ? 'Review saved' : 'Review updated');
    });
  }

  function openBlockDialog(date: string, block?: TimeBlock): void {
    const isNew = !block;
    const b = block || newTimeBlock({ date });
    const d = openDialog(isNew ? 'New Time Block' : 'Edit Time Block', { wide: false });
    d.body.innerHTML = `
      <div class="space-y-4">
        <div>
          <label class="block text-sm font-medium mb-1">Title</label>
          <input type="text" class="w-full input" value="${esc(b.title)}" data-title placeholder="Study session, meeting, etc." />
        </div>
        <div class="grid grid-cols-2 gap-4">
          <div>
            <label class="block text-sm font-medium mb-1">Start time</label>
            <input type="time" class="w-full input" value="${formatTime(b.startMin)}" data-start />
          </div>
          <div>
            <label class="block text-sm font-medium mb-1">Duration (min)</label>
            <input type="number" class="w-full input" min="15" max="480" step="15" value="${b.duration}" data-duration />
          </div>
        </div>
        <div>
          <label class="block text-sm font-medium mb-1">Color</label>
          <div class="flex gap-2">
            ${HABIT_COLORS.map(c => `
              <button type="button" class="w-8 h-8 rounded ${b.color === c ? 'ring-2 ring-[var(--color-accent)] ring-offset-2' : ''}" style="background:${c}" data-color="${c}"></button>
            `).join('')}
            <button type="button" class="w-8 h-8 rounded border border-[var(--color-border)] ${!b.color ? 'ring-2 ring-[var(--color-accent)] ring-offset-2' : ''}" data-color="none">None</button>
          </div>
        </div>
        <div class="flex justify-end gap-2 pt-4 border-t border-[var(--color-border)]">
          <button type="button" class="btn-secondary" data-cancel>Cancel</button>
          <button type="button" class="btn-primary" data-save>${isNew ? 'Add' : 'Save'}</button>
        </div>
      </div>`;
    icons();

    d.body.querySelectorAll<HTMLElement>('[data-color]').forEach(btn => {
      btn.addEventListener('click', () => {
        d.body.querySelectorAll<HTMLElement>('[data-color]').forEach(b => b.classList.remove('ring-2', 'ring-[var(--color-accent)]', 'ring-offset-2'));
        (btn as HTMLElement).classList.add('ring-2', 'ring-[var(--color-accent)]', 'ring-offset-2');
      });
    });

    d.body.querySelector('[data-save]')?.addEventListener('click', async () => {
      const title = (d.body.querySelector('[data-title]') as HTMLInputElement).value.trim();
      if (!title) return toastError('Title is required');
      const start = parseTime((d.body.querySelector('[data-start]') as HTMLInputElement).value);
      const duration = parseInt((d.body.querySelector('[data-duration]') as HTMLInputElement).value) || 60;
      const color = (d.body.querySelector('[data-color].ring-2') as HTMLElement)?.dataset.color;

      const newBlock: Partial<TimeBlock> = { title, startMin: snapTo30(start), duration, color: color === 'none' ? undefined : color, date };

      if (isNew) {
        const nb = newTimeBlock(newBlock);
        // Check overlaps
        const { valid, conflicts } = validateBlock(blocks, nb);
        if (!valid) {
          const ok = await confirmDialog(`${conflicts.length} overlapping block(s). Add anyway?`);
          if (!ok) return;
        }
        blocks = [...blocks, nb];
      } else {
        Object.assign(b, newBlock);
        b.updatedAt = Date.now();
      }
      await saveBlocks(blocks);
      d.close();
      render();
      toastSuccess(isNew ? 'Block added' : 'Block updated');
    });
  }

  // Expose validateBlock from model
  function validateBlock(existingBlocks: readonly TimeBlock[], newBlock: TimeBlock): { valid: boolean; conflicts: TimeBlock[] } {
    const conflicts = existingBlocks.filter(existing => blocksOverlap(existing, newBlock));
    return { valid: conflicts.length === 0, conflicts };
  }

  init();
  return root;
}
