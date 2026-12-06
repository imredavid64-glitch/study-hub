/**
 * Notes Board (Google Keep-inspired).
 * Responsive masonry grid of colourful notes with checklist/text modes,
 * pinning, labels, archive/trash, image attach, reminder, convert to flashcards.
 */
import { db } from '../../core/db.js';
import { media, blobImg } from '../../core/media.js';
import { library } from '../../core/library.js';
import { esc, debounce } from '../../core/util.js';
import { toast, toastSuccess, toastError, confirmDialog, icons, pageHeader, emptyState } from '../../ui/kit.js';
import { router } from '../../core/router.js';
import {
  newNote,
  normalizeNote,
  filterNotes,
  sortNotes,
  reorderNotes,
  moveNoteBy,
  listLabels,
  toggleLabel,
  addItem,
  toggleItem,
  updateItem,
  removeItem,
  checklistProgress,
  visibleItems,
  noteToStudyItems,
  reminderTime,
  reminderState,
  type Note,
  type NoteColor,
  NOTE_COLORS,
  KeepFilter,
  KeepView,
} from './keep-model.js';

const STORAGE_KEY = 'keep:notes';

function loadNotes(): Promise<Note[]> {
  return db.get<Note[]>('workspace', STORAGE_KEY).then(arr => (arr ?? []).map(normalizeNote));
}

async function saveNotes(notes: Note[]): Promise<void> {
  await db.put('workspace', STORAGE_KEY, notes);
}

function colorClass(c: NoteColor): string {
  if (c === 'default') return 'bg-[var(--color-card)] border border-[var(--color-border)]';
  const map: Record<Exclude<NoteColor, 'default'>, string> = {
    red: 'bg-red-100 dark:bg-red-900/30 border-red-200 dark:border-red-800',
    orange: 'bg-orange-100 dark:bg-orange-900/30 border-orange-200 dark:border-orange-800',
    yellow: 'bg-yellow-100 dark:bg-yellow-900/30 border-yellow-200 dark:border-yellow-800',
    green: 'bg-green-100 dark:bg-green-900/30 border-green-200 dark:border-green-800',
    teal: 'bg-teal-100 dark:bg-teal-900/30 border-teal-200 dark:border-teal-800',
    blue: 'bg-blue-100 dark:bg-blue-900/30 border-blue-200 dark:border-blue-800',
    purple: 'bg-purple-100 dark:bg-purple-900/30 border-purple-200 dark:border-purple-800',
    pink: 'bg-pink-100 dark:bg-pink-900/30 border-pink-200 dark:border-pink-800',
    gray: 'bg-gray-100 dark:bg-gray-800 border-gray-200 dark:border-gray-700',
  };
  return map[c] + ' border';
}

function colorDotClass(c: NoteColor): string {
  if (c === 'default') return 'bg-[var(--color-border)]';
  const map: Record<Exclude<NoteColor, 'default'>, string> = {
    red: 'bg-red-400 dark:bg-red-600',
    orange: 'bg-orange-400 dark:bg-orange-600',
    yellow: 'bg-yellow-400 dark:bg-yellow-500',
    green: 'bg-green-400 dark:bg-green-600',
    teal: 'bg-teal-400 dark:bg-teal-600',
    blue: 'bg-blue-400 dark:bg-blue-600',
    purple: 'bg-purple-400 dark:bg-purple-600',
    pink: 'bg-pink-400 dark:bg-pink-600',
    gray: 'bg-gray-400 dark:bg-gray-600',
  };
  return map[c];
}

function reminderBadge(n: Note): string {
  if (!n.reminder) return '';
  const state = reminderState(n);
  if (state === 'none') return '';
  const cls = state === 'due' ? 'badge-warning' : 'badge-accent';
  const label = state === 'due' ? 'Due' : 'Upcoming';
  const time = reminderTime(n);
  const str = time ? new Date(time).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : n.reminder;
  return `<span class="badge ${cls} ml-2 flex items-center gap-1"><i data-lucide="bell" class="w-3 h-3"></i>${esc(label)} ${esc(str)}</span>`;
}

function noteHtml(note: Note, index: number): string {
  const pinned = note.pinned ? `<i data-lucide="pushpin" class="w-4 h-4 text-[var(--color-accent)]" aria-label="Pinned"></i>` : '';
  const reminder = reminderBadge(note);
  const labels = note.labels.map(l => `<span class="badge badge-ghost mr-1">${esc(l)}</span>`).join('');
  const imageHtml = note.imageIds.length
    ? `<div class="mt-2 grid gap-2 sm:grid-cols-2">${note.imageIds.map(id => blobImg(id, 'w-full h-32 object-cover rounded-lg')).join('')}</div>`
    : '';

  let content = '';
  if (note.kind === 'list') {
    const items = visibleItems(note);
    const { done, total } = checklistProgress(note.items);
    content = `
      <div class="space-y-1 mt-2">
        ${items.map(item => `
          <label class="flex items-center gap-2 cursor-pointer group" data-check="${esc(item.id)}">
            <input type="checkbox" class="w-4 h-4 accent-[var(--color-accent)]" ${item.done ? 'checked' : ''} />
            <span class="flex-1 text-[var(--color-text)] ${item.done ? 'line-through text-[var(--color-muted)]' : ''} break-all">${esc(item.text)}</span>
            <button type="button" class="btn-ghost btn-sm opacity-0 group-hover:opacity-100 p-1" data-edit-check="${esc(item.id)}" aria-label="Edit"><i data-lucide="edit-2" class="w-3 h-3"></i></button>
            <button type="button" class="btn-ghost btn-sm opacity-0 group-hover:opacity-100 p-1" data-del-check="${esc(item.id)}" aria-label="Delete"><i data-lucide="trash-2" class="w-3 h-3"></i></button>
          </label>
        `).join('')}
        ${note.items.length ? `
          <button type="button" class="btn-ghost btn-sm w-full justify-start text-[var(--color-muted)] hover:text-[var(--color-text)]" data-add-check>
            <i data-lucide="plus" class="w-4 h-4 mr-1"></i>Add item
          </button>
        ` : ''}
        ${note.items.length > 1 && note.items.some(i => i.done) ? `
          <button type="button" class="btn-ghost btn-sm w-full justify-start text-[var(--color-muted)] hover:text-[var(--color-text)]" data-hide-done>
            <i data-lucide="${note.hideDone ? 'eye-off' : 'eye'}" class="w-4 h-4 mr-1"></i>${note.hideDone ? 'Show' : 'Hide'} completed (${done}/${total})
          </button>
        ` : ''}
      </div>`;
  } else {
    content = `<div class="whitespace-pre-wrap text-[var(--color-text)] break-all">${esc(note.body)}</div>`;
  }

  const actions = `
    <div class="flex flex-wrap items-center gap-1 mt-2 pt-2 border-t border-[var(--color-border)]">
      <button type="button" class="btn-ghost btn-sm" data-pin aria-label="${note.pinned ? 'Unpin' : 'Pin'}"><i data-lucide="${note.pinned ? 'pushpin' : 'pushpin'}" class="w-4 h-4 ${note.pinned ? 'text-[var(--color-accent)]' : 'text-[var(--color-muted)]'}"></i></button>
      <button type="button" class="btn-ghost btn-sm" data-color aria-label="Change color"><i data-lucide="palette" class="w-4 h-4"></i></button>
      <button type="button" class="btn-ghost btn-sm" data-image aria-label="Add image"><i data-lucide="image" class="w-4 h-4"></i></button>
      <button type="button" class="btn-ghost btn-sm" data-reminder aria-label="Add reminder"><i data-lucide="bell" class="w-4 h-4"></i></button>
      <button type="button" class="btn-ghost btn-sm" data-label aria-label="Add label"><i data-lucide="tag" class="w-4 h-4"></i></button>
      <button type="button" class="btn-ghost btn-sm" data-convert aria-label="Convert to flashcards"><i data-lucide="layers" class="w-4 h-4"></i></button>
      <button type="button" class="btn-ghost btn-sm" data-archive aria-label="Archive"><i data-lucide="archive" class="w-4 h-4"></i></button>
      <button type="button" class="btn-ghost btn-sm ml-auto text-[var(--color-danger)]" data-delete aria-label="Delete"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
    </div>`;

  return `
    <article class="note-card ${colorClass(note.color)} rounded-xl p-4 transition-all duration-200 hover:shadow-lg relative" data-id="${esc(note.id)}" data-index="${index}" draggable="true">
      <div class="flex items-start justify-between gap-2">
        <div class="flex-1 min-w-0">
          ${note.title ? `<h3 class="font-medium text-[var(--color-text)] mb-1">${esc(note.title)}</h3>` : ''}
          ${content}
          ${imageHtml}
          ${labels ? `<div class="mt-2 flex flex-wrap gap-1">${labels}</div>` : ''}
          ${reminder}
        </div>
        ${pinned}
      </div>
      ${actions}
    </article>`;
}

function renderNotes(root: HTMLElement, notes: Note[], filter: KeepFilter): void {
  const container = root.querySelector('[data-grid]')!;
  const empty = root.querySelector('[data-empty]')!;
  const filtered = filterNotes(notes, filter);
  const sorted = sortNotes(filtered);

  if (!sorted.length) {
    container.innerHTML = '';
    empty.classList.remove('hidden');
    empty.innerHTML = emptyState(
      filter.view === 'trash' ? 'trash-2' : filter.view === 'archive' ? 'archive' : 'file-text',
      filter.view === 'trash' ? 'Trash is empty' : filter.view === 'archive' ? 'No archived notes' : filter.query ? 'No notes match your search' : 'No notes yet',
      filter.view === 'trash' ? 'Deleted notes appear here for 7 days' : filter.view === 'archive' ? 'Archive notes to keep them out of the way' : filter.query ? 'Try a different search term' : 'Click "Take a note..." to create your first note',
      filter.view !== 'trash' && filter.view !== 'archive' ? '<button class="btn-primary" data-new-note>Take a note...</button>' : ''
    );
    icons();
    return;
  }
  empty.classList.add('hidden');
  container.innerHTML = sorted.map((n, i) => noteHtml(n, i)).join('');
  icons();
  media.hydrate(container);
}

function colorPickerHtml(current: NoteColor): string {
  return `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50" data-color-picker>
      <div class="card p-4 w-full max-w-sm" role="dialog" aria-label="Choose color">
        <div class="flex items-center justify-between mb-3">
          <h3 class="font-semibold">Note color</h3>
          <button type="button" class="btn-ghost btn-sm" data-close><i data-lucide="x" class="w-4 h-4"></i></button>
        </div>
        <div class="grid grid-cols-5 gap-2">
          ${NOTE_COLORS.map(c => `
            <button type="button" class="color-option w-10 h-10 rounded-lg border-2 transition ${c.id === current ? 'border-[var(--color-accent)] scale-105' : 'border-transparent hover:border-[var(--color-border)]'} ${colorDotClass(c.id)}" data-color="${c.id}" aria-label="${c.label}" ${c.id === current ? 'aria-pressed="true"' : ''}></button>
          `).join('')}
        </div>
      </div>
    </div>`;
}

function labelPickerHtml(currentLabels: string[], allLabels: Array<{ name: string; count: number }>): string {
  const suggestions = allLabels.filter(l => !currentLabels.includes(l.name));
  return `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50" data-label-picker>
      <div class="card p-4 w-full max-w-sm" role="dialog" aria-label="Manage labels">
        <div class="flex items-center justify-between mb-3">
          <h3 class="font-semibold">Labels</h3>
          <button type="button" class="btn-ghost btn-sm" data-close><i data-lucide="x" class="w-4 h-4"></i></button>
        </div>
        <div class="space-y-3">
          <div>
            <label class="block text-sm font-medium mb-1">Add new label</label>
            <div class="flex gap-2">
              <input type="text" class="flex-1 input" placeholder="Label name" data-new-label />
              <button type="button" class="btn-primary btn-sm" data-add-label>Add</button>
            </div>
          </div>
          <div>
            <p class="text-xs text-[var(--color-muted)] mb-2">Current</p>
            <div class="flex flex-wrap gap-1">
              ${currentLabels.map(l => `
                <span class="badge badge-accent flex items-center gap-1">${esc(l)}<button type="button" class="ml-1 p-0.5" data-remove-label="${esc(l)}"><i data-lucide="x" class="w-3 h-3"></i></button></span>
              `).join('')}
            </div>
          </div>
          ${suggestions.length ? `
            <div>
              <p class="text-xs text-[var(--color-muted)] mb-2">Suggestions</p>
              <div class="flex flex-wrap gap-1">
                ${suggestions.map(l => `
                  <button type="button" class="badge badge-ghost" data-add-suggestion="${esc(l.name)}">${esc(l.name)} (${l.count})</button>
                `).join('')}
              </div>
            </div>
          ` : ''}
        </div>
      </div>
    </div>`;
}

function reminderPickerHtml(current: string | undefined): string {
  return `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50" data-reminder-picker>
      <div class="card p-4 w-full max-w-sm" role="dialog" aria-label="Set reminder">
        <div class="flex items-center justify-between mb-3">
          <h3 class="font-semibold">Reminder</h3>
          <button type="button" class="btn-ghost btn-sm" data-close><i data-lucide="x" class="w-4 h-4"></i></button>
        </div>
        <div class="space-y-3">
          <label class="block">
            <span class="text-sm font-medium mb-1 block">Date & time</span>
            <input type="datetime-local" class="w-full input" value="${current?.replace(' ', 'T') ?? ''}" data-reminder-value />
          </label>
          <div class="flex gap-2">
            <button type="button" class="btn-secondary flex-1" data-clear-reminder>Clear</button>
            <button type="button" class="btn-primary flex-1" data-set-reminder>Set</button>
          </div>
        </div>
      </div>
    </div>`;
}

function composerHtml(expanded = false): string {
  return `
    <div class="composer ${colorClass('default')} rounded-xl border border-[var(--color-border)] overflow-hidden transition-all duration-200" data-composer>
      <div class="p-3">
        <div class="flex gap-2">
          <input type="text" class="flex-1 bg-transparent border-none focus:outline-none text-[var(--color-text)] placeholder-[var(--color-muted)]" placeholder="Title" data-title ${!expanded ? 'readonly' : ''} />
        </div>
        ${expanded ? `
          <textarea class="w-full bg-transparent border-none focus:outline-none text-[var(--color-text)] placeholder-[var(--color-muted)] min-h-[80px] resize-none mt-2" placeholder="Take a note..." data-body></textarea>
          <div class="flex flex-wrap items-center gap-2 mt-3 pt-2 border-t border-[var(--color-border)]">
            <button type="button" class="btn-ghost btn-sm" data-toggle-kind><i data-lucide="list" class="w-4 h-4 mr-1"></i>Checklist</button>
            <button type="button" class="btn-ghost btn-sm" data-color><i data-lucide="palette" class="w-4 h-4 mr-1"></i>Color</button>
            <button type="button" class="btn-ghost btn-sm" data-image><i data-lucide="image" class="w-4 h-4 mr-1"></i>Image</button>
            <button type="button" class="btn-ghost btn-sm" data-reminder><i data-lucide="bell" class="w-4 h-4 mr-1"></i>Reminder</button>
            <button type="button" class="btn-ghost btn-sm" data-label><i data-lucide="tag" class="w-4 h-4 mr-1"></i>Label</button>
            <div class="flex-1"></div>
            <button type="button" class="btn-primary" data-save>Save</button>
            <button type="button" class="btn-secondary" data-cancel>Close</button>
          </div>
        ` : ''}
      </div>
    </div>`;
}

function sidebarHtml(labels: Array<{ name: string; count: number }>, currentFilter: KeepFilter): string {
  return `
    <aside class="w-64 flex-shrink-0 hidden lg:block" aria-label="Filters">
      <nav class="space-y-1">
        <button type="button" class="filter-btn w-full text-left px-3 py-2 rounded-lg transition ${currentFilter.view === 'notes' ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]' : 'hover:bg-[var(--color-border)]'} flex items-center gap-3" data-view="notes">
          <i data-lucide="layout-grid" class="w-5 h-5"></i>
          <span>Notes</span>
        </button>
        <button type="button" class="filter-btn w-full text-left px-3 py-2 rounded-lg transition ${currentFilter.view === 'reminders' ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]' : 'hover:bg-[var(--color-border)]'} flex items-center gap-3" data-view="reminders">
          <i data-lucide="bell" class="w-5 h-5"></i>
          <span>Reminders</span>
        </button>
        <button type="button" class="filter-btn w-full text-left px-3 py-2 rounded-lg transition ${currentFilter.view === 'archive' ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]' : 'hover:bg-[var(--color-border)]'} flex items-center gap-3" data-view="archive">
          <i data-lucide="archive" class="w-5 h-5"></i>
          <span>Archive</span>
        </button>
        <button type="button" class="filter-btn w-full text-left px-3 py-2 rounded-lg transition ${currentFilter.view === 'trash' ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]' : 'hover:bg-[var(--color-border)]'} flex items-center gap-3" data-view="trash">
          <i data-lucide="trash-2" class="w-5 h-5"></i>
          <span>Trash</span>
        </button>
      </nav>
      ${labels.length ? `
        <div class="mt-6">
          <h3 class="text-xs font-semibold text-[var(--color-muted)] uppercase tracking-wide mb-2 px-3">Labels</h3>
          <div class="space-y-1 max-h-48 overflow-y-auto">
            ${labels.map(l => `
              <button type="button" class="label-filter w-full text-left px-3 py-1.5 rounded-lg transition text-sm ${currentFilter.label === l.name ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]' : 'hover:bg-[var(--color-border)]'} flex items-center justify-between" data-label="${esc(l.name)}">
                <span>${esc(l.name)}</span>
                <span class="badge badge-sm">${l.count}</span>
              </button>
            `).join('')}
            <button type="button" class="label-filter w-full text-left px-3 py-1.5 rounded-lg transition text-sm hover:bg-[var(--color-border)]" data-label="">
              <span>No label</span>
            </button>
          </div>
        </div>
      ` : ''}
    </aside>`;
}

export function keepView(): HTMLElement {
  const root = document.createElement('div');
  root.className = 'h-full flex flex-col';

  let notes: Note[] = [];
  let filter: KeepFilter = { view: 'notes' };
  let dragId: string | null = null;
  let expanded = false;

  async function init() {
    notes = await loadNotes();
    render();
  }

  function render() {
    const labels = listLabels(notes);
    root.innerHTML = `
      <div class="flex-1 flex flex-col overflow-hidden">
        ${pageHeader('Notes', 'Capture ideas, checklists, and inspiration', `
          <div class="flex items-center gap-2">
            <input type="search" class="input w-64 sm:w-80" placeholder="Search notes..." data-search value="${esc(filter.query ?? '')}" />
          </div>
        `)}
        <div class="flex-1 flex overflow-hidden">
          ${sidebarHtml(labels, filter)}
          <main class="flex-1 flex flex-col overflow-auto p-4 lg:p-6">
            <div data-composer-host>${composerHtml(expanded)}</div>
            <div class="mt-4" data-grid-host>
              <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4" data-grid></div>
              <div class="hidden" data-empty></div>
            </div>
          </main>
        </div>
      </div>
    `;
    icons();
    renderNotes(root, notes, filter);
    bindEvents();
  }

  function bindEvents() {
    // Search
    root.querySelector('[data-search]')?.addEventListener('input', debounce((e: Event) => {
      filter = { ...filter, query: (e.target as HTMLInputElement).value };
      renderNotes(root, notes, filter);
    }, 150));

    // View filters
    root.querySelectorAll<HTMLElement>('[data-view]').forEach(btn => {
      btn.addEventListener('click', () => {
        filter = { ...filter, view: (btn as HTMLElement).dataset.view as KeepView, label: undefined };
        render();
      });
    });

    // Label filters
    root.querySelectorAll<HTMLElement>('[data-label]').forEach(btn => {
      btn.addEventListener('click', () => {
        const label = (btn as HTMLElement).dataset.label!;
        filter = { ...filter, label: label || undefined };
        render();
      });
    });

    // Composer expand
    root.querySelector('[data-composer] input[data-title]')?.addEventListener('focus', () => {
      if (!expanded) {
        expanded = true;
        render();
      }
    });

    // Composer save
    root.querySelector('[data-save]')?.addEventListener('click', async () => {
      const titleEl = root.querySelector('[data-title]') as HTMLInputElement;
      const bodyEl = root.querySelector('[data-body]') as HTMLTextAreaElement;
      const title = titleEl?.value.trim() ?? '';
      const body = bodyEl?.value.trim() ?? '';
      if (!title && !body) return;

      const now = Date.now();
      const note = newNote({
        title,
        body,
        kind: body.includes('\n') || body.includes(' :: ') ? 'text' : 'text',
        order: topOrder(notes),
        updatedAt: now,
      });
      notes = [note, ...notes];
      await saveNotes(notes);
      expanded = false;
      render();
      toastSuccess('Note created');
    });

    // Composer cancel
    root.querySelector('[data-cancel]')?.addEventListener('click', () => {
      expanded = false;
      render();
    });

    // Toggle kind (text <-> checklist)
    root.querySelector('[data-toggle-kind]')?.addEventListener('click', () => {
      const bodyEl = root.querySelector('[data-body]') as HTMLTextAreaElement;
      if (!bodyEl) return;
      const body = bodyEl.value;
      if (body.includes('\n') || body.includes(' :: ')) {
        bodyEl.value = body.split(/\n| :: /).filter(Boolean).map(l => `- ${l.trim()}`).join('\n');
      }
    });

    // Color picker
    root.querySelector('[data-composer] [data-color]')?.addEventListener('click', () => {
      const host = root.querySelector('[data-composer-host]') as HTMLElement;
      host.insertAdjacentHTML('beforeend', colorPickerHtml('default'));
      icons();
      bindColorPicker(host);
    });

    // Image attach
    root.querySelector('[data-composer] [data-image]')?.addEventListener('click', () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.multiple = true;
      input.onchange = async () => {
        const files = Array.from(input.files ?? []);
        for (const file of files) {
          await media.save(file); // not yet attached to the composer
        }
      };
      input.click();
    });

    // Note actions
    root.querySelectorAll<HTMLElement>('[data-pin]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const card = (e.target as HTMLElement).closest('[data-id]') as HTMLElement;
        const id = card.dataset.id!;
        const note = notes.find(n => n.id === id);
        if (note) {
          note.pinned = !note.pinned;
          note.updatedAt = Date.now();
          await saveNotes(notes);
          renderNotes(root, notes, filter);
        }
      });
    });

    root.querySelectorAll<HTMLElement>('[data-color]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const card = (e.target as HTMLElement).closest('[data-id]') as HTMLElement;
        const id = card.dataset.id!;
        const note = notes.find(n => n.id === id);
        if (note) {
          const host = card;
          host.insertAdjacentHTML('beforeend', colorPickerHtml(note.color));
          icons();
          bindColorPicker(host, id);
        }
      });
    });

    root.querySelectorAll<HTMLElement>('[data-image]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const card = (e.target as HTMLElement).closest('[data-id]') as HTMLElement;
        const id = card.dataset.id!;
        const note = notes.find(n => n.id === id);
        if (!note) return;
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        input.multiple = true;
        input.onchange = async () => {
          const files = Array.from(input.files ?? []);
          for (const file of files) {
            const blobId = await media.save(file);
            note.imageIds = [...note.imageIds, blobId];
            note.updatedAt = Date.now();
          }
          await saveNotes(notes);
          renderNotes(root, notes, filter);
        };
        input.click();
      });
    });

    root.querySelectorAll<HTMLElement>('[data-reminder]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const card = (e.target as HTMLElement).closest('[data-id]') as HTMLElement;
        const id = card.dataset.id!;
        const note = notes.find(n => n.id === id);
        if (!note) return;
        const host = card;
        host.insertAdjacentHTML('beforeend', reminderPickerHtml(note.reminder));
        icons();
        bindReminderPicker(host, id);
      });
    });

    root.querySelectorAll<HTMLElement>('[data-label]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const card = (e.target as HTMLElement).closest('[data-id]') as HTMLElement;
        const id = card.dataset.id!;
        const note = notes.find(n => n.id === id);
        if (!note) return;
        const host = card;
        host.insertAdjacentHTML('beforeend', labelPickerHtml(note.labels, listLabels(notes)));
        icons();
        bindLabelPicker(host, id);
      });
    });

    root.querySelectorAll<HTMLElement>('[data-convert]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const card = (e.target as HTMLElement).closest('[data-id]') as HTMLElement;
        const id = card.dataset.id!;
        const note = notes.find(n => n.id === id);
        if (!note) return;
        const conversion = noteToStudyItems(note);
        if (!conversion.items.length) {
          toastError('No valid flashcard lines found. Use "term :: definition" format.');
          return;
        }
        const { confirmDialog } = await import('../../ui/kit.js');
        const ok = await confirmDialog(`Create a study set with ${conversion.items.length} cards?`);
        if (!ok) return;
        const set = await library.create({
          title: note.title || 'From note',
          type: 'custom',
          items: conversion.items,
          source: 'import',
        });
        toastSuccess(`Created "${set.title}" with ${conversion.items.length} cards`);
        router.navigate('library');
      });
    });

    root.querySelectorAll<HTMLElement>('[data-archive]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const card = (e.target as HTMLElement).closest('[data-id]') as HTMLElement;
        const id = card.dataset.id!;
        const note = notes.find(n => n.id === id);
        if (note) {
          note.archived = !note.archived;
          note.updatedAt = Date.now();
          await saveNotes(notes);
          renderNotes(root, notes, filter);
        }
      });
    });

    root.querySelectorAll<HTMLElement>('[data-delete]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const card = (e.target as HTMLElement).closest('[data-id]') as HTMLElement;
        const id = card.dataset.id!;
        const note = notes.find(n => n.id === id);
        if (!note) return;
        const ok = await confirmDialog(note.trashed ? 'Permanently delete this note?' : 'Move to trash?');
        if (!ok) return;
        if (note.trashed) {
          notes = notes.filter(n => n.id !== id);
        } else {
          note.trashed = true;
          note.trashedAt = Date.now();
        }
        note.updatedAt = Date.now();
        await saveNotes(notes);
        renderNotes(root, notes, filter);
        toast(note.trashed ? 'Moved to trash' : 'Deleted', 'info', { action: { label: 'Undo', onClick: async () => {
          if (note.trashed) {
            note.trashed = false;
            note.trashedAt = undefined;
            note.updatedAt = Date.now();
            await saveNotes(notes);
            renderNotes(root, notes, filter);
          }
        }}});
      });
    });

    // Checklist item actions
    root.querySelectorAll<HTMLElement>('[data-check]').forEach(cb => {
      cb.addEventListener('change', async (e) => {
        const target = e.target as HTMLInputElement;
        const itemId = target.dataset.check!;
        const card = target.closest('[data-id]') as HTMLElement;
        const noteId = card.dataset.id!;
        const note = notes.find(n => n.id === noteId);
        if (note && note.kind === 'list') {
          note.items = toggleItem(note.items, itemId);
          note.updatedAt = Date.now();
          await saveNotes(notes);
          renderNotes(root, notes, filter);
        }
      });
    });

    root.querySelectorAll<HTMLElement>('[data-edit-check]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const target = e.target as HTMLElement;
        const itemId = target.dataset.editCheck!;
        const card = target.closest('[data-id]') as HTMLElement;
        const noteId = card.dataset.id!;
        const note = notes.find(n => n.id === noteId);
        if (!note) return;
        const item = note.items.find(i => i.id === itemId);
        if (!item) return;
        const newText = prompt('Edit item:', item.text);
        if (newText !== null && newText !== item.text) {
          note.items = updateItem(note.items, itemId, newText);
          note.updatedAt = Date.now();
          await saveNotes(notes);
          renderNotes(root, notes, filter);
        }
      });
    });

    root.querySelectorAll<HTMLElement>('[data-del-check]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const target = e.target as HTMLElement;
        const itemId = target.dataset.delCheck!;
        const card = target.closest('[data-id]') as HTMLElement;
        const noteId = card.dataset.id!;
        const note = notes.find(n => n.id === noteId);
        if (note) {
          note.items = removeItem(note.items, itemId);
          note.updatedAt = Date.now();
          await saveNotes(notes);
          renderNotes(root, notes, filter);
        }
      });
    });

    root.querySelectorAll<HTMLElement>('[data-add-check]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const card = (e.target as HTMLElement).closest('[data-id]') as HTMLElement;
        const noteId = card.dataset.id!;
        const note = notes.find(n => n.id === noteId);
        if (note) {
          note.items = addItem(note.items);
          note.updatedAt = Date.now();
          await saveNotes(notes);
          renderNotes(root, notes, filter);
        }
      });
    });

    root.querySelectorAll<HTMLElement>('[data-hide-done]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const card = (e.target as HTMLElement).closest('[data-id]') as HTMLElement;
        const noteId = card.dataset.id!;
        const note = notes.find(n => n.id === noteId);
        if (note) {
          note.hideDone = !note.hideDone;
          note.updatedAt = Date.now();
          await saveNotes(notes);
          renderNotes(root, notes, filter);
        }
      });
    });

    // Drag to reorder
    root.querySelectorAll<HTMLElement>('[data-id]').forEach(card => {
      card.addEventListener('dragstart', (e: DragEvent) => {
        dragId = (e.target as HTMLElement).dataset.id!;
        (e.target as HTMLElement).classList.add('opacity-50');
        e.dataTransfer!.effectAllowed = 'move';
      });
      card.addEventListener('dragend', (e: DragEvent) => {
        (e.target as HTMLElement).classList.remove('opacity-50');
        dragId = null;
      });
      card.addEventListener('dragover', (e: DragEvent) => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      });
      card.addEventListener('drop', async (e: DragEvent) => {
        e.preventDefault();
        const target = (e.target as HTMLElement).closest('[data-id]') as HTMLElement | null;
        const targetId = target?.dataset.id;
        if (dragId && targetId && dragId !== targetId) {
          const changed = reorderNotes(notes, dragId, targetId);
          if (changed.length) {
            for (const n of changed) {
              const idx = notes.findIndex(x => x.id === n.id);
              if (idx >= 0) notes[idx] = n;
            }
            await saveNotes(notes);
            renderNotes(root, notes, filter);
          }
        }
      });
    });

    // Keyboard reorder (Alt+ArrowUp/Down)
    root.addEventListener('keydown', async (e) => {
      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        const focused = document.activeElement as HTMLElement;
        const card = focused?.closest('[data-id]') as HTMLElement;
        if (card) {
          const id = card.dataset.id!;
          const changed = moveNoteBy(notes, id, e.key === 'ArrowUp' ? -1 : 1);
          if (changed.length) {
            for (const n of changed) {
              const idx = notes.findIndex(x => x.id === n.id);
              if (idx >= 0) notes[idx] = n;
            }
            await saveNotes(notes);
            renderNotes(root, notes, filter);
            card.focus();
          }
        }
      }
    });
  }

  function bindColorPicker(host: HTMLElement, noteId?: string): void {
    host.querySelectorAll<HTMLElement>('[data-color]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const color = (btn as HTMLElement).dataset.color!;
        const picker = host.querySelector('[data-color-picker]');
        picker?.remove();
        if (noteId) {
          const note = notes.find(n => n.id === noteId);
          if (note) {
            note.color = color as NoteColor;
            note.updatedAt = Date.now();
            await saveNotes(notes);
            renderNotes(root, notes, filter);
          }
        }
      });
    });
    host.querySelector('[data-color-picker] [data-close]')?.addEventListener('click', () => {
      host.querySelector('[data-color-picker]')?.remove();
    });
    host.querySelector('[data-color-picker]')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) {
        (e.currentTarget as HTMLElement).remove();
      }
    });
  }

  function bindReminderPicker(host: HTMLElement, noteId: string): void {
    host.querySelector('[data-set-reminder]')?.addEventListener('click', async () => {
      const input = host.querySelector('[data-reminder-value]') as HTMLInputElement;
      const value = input?.value;
      const note = notes.find(n => n.id === noteId);
      if (note) {
        note.reminder = value || undefined;
        note.updatedAt = Date.now();
        await saveNotes(notes);
        renderNotes(root, notes, filter);
      }
      host.querySelector('[data-reminder-picker]')?.remove();
    });
    host.querySelector('[data-clear-reminder]')?.addEventListener('click', async () => {
      const note = notes.find(n => n.id === noteId);
      if (note) {
        note.reminder = undefined;
        note.updatedAt = Date.now();
        await saveNotes(notes);
        renderNotes(root, notes, filter);
      }
      host.querySelector('[data-reminder-picker]')?.remove();
    });
    host.querySelector('[data-reminder-picker] [data-close]')?.addEventListener('click', () => {
      host.querySelector('[data-reminder-picker]')?.remove();
    });
    host.querySelector('[data-reminder-picker]')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) {
        (e.currentTarget as HTMLElement).remove();
      }
    });
  }

  function bindLabelPicker(host: HTMLElement, noteId: string): void {
    host.querySelector('[data-add-label]')?.addEventListener('click', async () => {
      const input = host.querySelector('[data-new-label]') as HTMLInputElement;
      const label = input?.value.trim();
      if (!label) return;
      const note = notes.find(n => n.id === noteId);
      if (note) {
        note.labels = toggleLabel(note.labels, label);
        note.updatedAt = Date.now();
        await saveNotes(notes);
        render();
      }
    });
    host.querySelectorAll<HTMLElement>('[data-remove-label]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const label = (btn as HTMLElement).dataset.removeLabel!;
        const note = notes.find(n => n.id === noteId);
        if (note) {
          note.labels = note.labels.filter(l => l !== label);
          note.updatedAt = Date.now();
          await saveNotes(notes);
          render();
        }
      });
    });
    host.querySelectorAll<HTMLElement>('[data-add-suggestion]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const label = (btn as HTMLElement).dataset.addSuggestion!;
        const note = notes.find(n => n.id === noteId);
        if (note) {
          note.labels = toggleLabel(note.labels, label);
          note.updatedAt = Date.now();
          await saveNotes(notes);
          render();
        }
      });
    });
    host.querySelector('[data-label-picker] [data-close]')?.addEventListener('click', () => {
      host.querySelector('[data-label-picker]')?.remove();
    });
    host.querySelector('[data-label-picker]')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) {
        (e.currentTarget as HTMLElement).remove();
      }
    });
  }

  // Cleanup on unmount
  const observer = new MutationObserver(() => {
    if (!root.isConnected) {
      observer.disconnect();
    }
  });
  observer.observe(root, { attributes: true, attributeFilter: ['class'] });

  init();
  return root;
}

function topOrder(notes: readonly Note[]): number {
  return notes.length ? Math.min(...notes.map(n => n.order)) - 1 : 0;
}
