/**
 * Set Editor / Detail View — editable table of items with images, autosave, undo, etc.
 */
import { library, type StudySet, type StudyItem, newItem, CONTENT_TYPES, contentInfo } from '../../core/library.js';
import { media } from '../../core/media.js';
import { router } from '../../core/router.js';
import { html, icons, openDialog, confirmDialog, toastSuccess, toastError, toastWarning, sfx, pageHeader, emptyState } from '../../ui/kit.js';
import { exportAnki } from './ankiExport.js';
import { esc, debounce, uid } from '../../core/util.js';
import {
  editorRowHtml,
  languageOptionsHtml,
  contentTypeRadiosHtml,
  contentTypeInfoHtml,
  computeSetStats,
  findDuplicates,
} from './helpers.js';

interface EditorState {
  set: StudySet | null;
  originalSet: StudySet | null;
  isNew: boolean;
  deletedItems: StudyItem[];
  saveTimeout: number | null;
  hasUnsavedChanges: boolean;
}

const state: EditorState = {
  set: null,
  originalSet: null,
  isNew: false,
  deletedItems: [],
  saveTimeout: null,
  hasUnsavedChanges: false,
};

function getInfo(): ReturnType<typeof contentInfo> {
  return contentInfo(state.set?.type ?? 'custom');
}

function renderEditor(root: HTMLElement): void {
  if (!state.set) return;
  const info = getInfo();

  const stats = computeSetStats(state.set);
  const hasDuplicates = findDuplicates(state.set.items).size > 0;

  root.innerHTML = `
    <div class="space-y-6 animate-fade-in">
      ${pageHeader(
        state.isNew ? 'New Set' : 'Edit Set',
        state.isNew ? 'Choose a type, add items, and save.' : `${state.set.items.length} items • ${info.label}`,
        `
          <div class="flex items-center gap-2">
            <button type="button" class="btn-secondary btn-sm" data-action="study" ${state.isNew ? 'disabled' : ''}><i data-lucide="book-open" class="w-4 h-4"></i>Study</button>
            <button type="button" class="btn-secondary btn-sm" data-action="mastery" ${state.isNew ? 'disabled' : ''}><i data-lucide="brain-circuit" class="w-4 h-4"></i>Mastery</button>
            <button type="button" class="btn-secondary btn-sm" data-action="arcade" ${state.isNew ? 'disabled' : ''}><i data-lucide="gamepad-2" class="w-4 h-4"></i>Arcade</button>
            <button type="button" class="btn-secondary btn-sm" data-action="speak" ${state.isNew ? 'disabled' : ''}><i data-lucide="mic" class="w-4 h-4"></i>Speak</button>
            ${!state.isNew ? `
              <button type="button" class="btn-ghost btn-sm" data-action="duplicate"><i data-lucide="copy" class="w-4 h-4"></i></button>
              <button type="button" class="btn-ghost btn-sm" data-action="export"><i data-lucide="download" class="w-4 h-4"></i></button>
              <button type="button" class="btn-ghost btn-sm text-[var(--color-danger)]" data-action="delete"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
            ` : ''}
            <button type="button" class="btn-primary" data-action="save" ${state.hasUnsavedChanges ? '' : 'disabled'}><i data-lucide="save" class="w-4 h-4"></i><span data-save-label>Save</span></button>
          </div>
        `
      )}

      <!-- Type selector (only for new sets or when explicitly changing) -->
      ${state.isNew ? `
        <div class="card p-4" data-type-selector>
          <div class="font-medium text-[var(--color-text)] mb-3">Content Type</div>
          <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" role="radiogroup" aria-label="Content type">
            ${contentTypeRadiosHtml(state.set.type, 'content-type')}
          </div>
          <div class="mt-3" data-type-info>${contentTypeInfoHtml(state.set.type)}</div>
        </div>
      ` : `
        <div class="card p-4 flex items-center justify-between gap-4 flex-wrap">
          <div class="flex items-center gap-3">${contentTypeInfoHtml(state.set.type)}</div>
          <button type="button" class="btn-secondary btn-sm" data-action="change-type"><i data-lucide="shapes" class="w-4 h-4"></i>Change Type</button>
        </div>
      `}

      <!-- Set metadata -->
      <div class="card p-4 space-y-4" data-metadata>
        <div class="grid gap-4 sm:grid-cols-2">
          <div>
            <label class="block text-sm font-medium text-[var(--color-text)] mb-1">Title <span class="text-[var(--color-danger)]" aria-hidden="true">*</span></label>
            <input type="text" id="set-title" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]" value="${esc(state.set.title)}" placeholder="Enter a title" aria-required="true" />
          </div>
          <div>
            <label class="block text-sm font-medium text-[var(--color-text)] mb-1">Subject</label>
            <input type="text" id="set-subject" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]" value="${esc(state.set.subject ?? '')}" placeholder="e.g., Biology, Spanish, Algorithms" />
          </div>
        </div>
        <div>
          <label class="block text-sm font-medium text-[var(--color-text)] mb-1">Description</label>
          <textarea id="set-description" rows="2" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)] resize-none" placeholder="Optional description...">${esc(state.set.description ?? '')}</textarea>
        </div>
        <div class="grid gap-4 sm:grid-cols-2">
          <div>
            <label class="block text-sm font-medium text-[var(--color-text)] mb-1">Prompt Language (for speech)</label>
            <select id="prompt-lang" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]">${languageOptionsHtml(state.set.promptLang)}</select>
          </div>
          <div>
            <label class="block text-sm font-medium text-[var(--color-text)] mb-1">Answer Language (for speech)</label>
            <select id="answer-lang" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]">${languageOptionsHtml(state.set.answerLang)}</select>
          </div>
        </div>
      </div>

      <!-- Items table -->
      <div class="card overflow-hidden">
        <div class="p-4 border-b border-[var(--color-border)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div class="flex items-center gap-3">
            <h3 class="font-semibold text-[var(--color-text)]">Items</h3>
            <span class="badge badge-accent" data-item-count>${state.set.items.length}</span>
            ${hasDuplicates ? `<span class="badge badge-warning"><i data-lucide="alert-triangle" class="w-3 h-3"></i>Duplicates detected</span>` : ''}
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" class="btn-secondary btn-sm" data-action="add-many"><i data-lucide="list-plus" class="w-4 h-4"></i>Add Many</button>
            <button type="button" class="btn-primary btn-sm" data-action="add-row"><i data-lucide="plus" class="w-4 h-4"></i>Add Item</button>
          </div>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full" role="grid" aria-label="Study items">
            <thead class="bg-[var(--color-panel)]">
              <tr class="border-b border-[var(--color-border)]">
                <th class="p-2 text-left text-xs font-semibold text-[var(--color-muted)] w-12">#</th>
                <th class="p-2 text-left text-xs font-semibold text-[var(--color-muted)] w-20">Image</th>
                <th class="p-2 text-left text-xs font-semibold text-[var(--color-muted)] min-w-[200px]">${esc(info.promptLabel)}</th>
                <th class="p-2 text-left text-xs font-semibold text-[var(--color-muted)] min-w-[200px]">${esc(info.answerLabel)}</th>
                <th class="p-2 text-left text-xs font-semibold text-[var(--color-muted)] min-w-[150px]">Example</th>
                <th class="p-2 text-left text-xs font-semibold text-[var(--color-muted)] min-w-[150px]">Hint</th>
                <th class="p-2 text-left text-xs font-semibold text-[var(--color-muted)] min-w-[150px]">Explanation</th>
                <th class="p-2 text-left text-xs font-semibold text-[var(--color-muted)] min-w-[150px]">Distractors</th>
                <th class="p-2 text-center text-xs font-semibold text-[var(--color-muted)] w-48">Actions</th>
              </tr>
            </thead>
            <tbody data-items-body class="divide-y divide-[var(--color-border)]">
              ${state.set.items.map((item, idx) => editorRowHtml(item, idx, info)).join('')}
            </tbody>
          </table>
        </div>

        ${state.set.items.length === 0 ? `
          <div class="p-8 text-center" data-empty-state>
            ${emptyState('file-text', 'No items yet', 'Add your first item or import multiple at once.', '<button type="button" class="btn-primary" data-action="add-row"><i data-lucide="plus" class="w-4 h-4"></i>Add Item</button>')}
          </div>
        ` : ''}
      </div>

      <!-- Stats footer -->
      <div class="card p-4">
        <div class="font-medium text-[var(--color-text)] mb-3">Set Statistics</div>
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-6 text-sm">
          <div><span class="text-[var(--color-muted)]">Total characters</span><div class="font-mono text-[var(--color-text)]">${stats.totalChars}</div></div>
          <div><span class="text-[var(--color-muted)]">Avg prompt length</span><div class="font-mono text-[var(--color-text)]">${stats.avgPromptLen}</div></div>
          <div><span class="text-[var(--color-muted)]">Avg answer length</span><div class="font-mono text-[var(--color-text)]">${stats.avgAnswerLen}</div></div>
          <div><span class="text-[var(--color-muted)]">With images</span><div class="font-mono text-[var(--color-text)]">${stats.withImages}</div></div>
          <div><span class="text-[var(--color-muted)]">With examples</span><div class="font-mono text-[var(--color-text)]">${stats.withExamples}</div></div>
          <div><span class="text-[var(--color-muted)]">With hints</span><div class="font-mono text-[var(--color-text)]">${stats.withHints}</div></div>
        </div>
      </div>
    </div>
  `;

  icons();
  attachEditorListeners(root);
  media.hydrate(root);
}

function attachEditorListeners(root: HTMLElement): void {
  // Metadata inputs
  const titleInput = root.querySelector('#set-title') as HTMLInputElement;
  const subjectInput = root.querySelector('#set-subject') as HTMLInputElement;
  const descInput = root.querySelector('#set-description') as HTMLTextAreaElement;
  const promptLangSelect = root.querySelector('#prompt-lang') as HTMLSelectElement;
  const answerLangSelect = root.querySelector('#answer-lang') as HTMLSelectElement;

  const debouncedMarkDirty = debounce(markDirty, 300);

  titleInput?.addEventListener('input', () => {
    if (state.set) { state.set.title = titleInput.value; debouncedMarkDirty(); }
  });
  subjectInput?.addEventListener('input', () => {
    if (state.set) { state.set.subject = subjectInput.value || undefined; debouncedMarkDirty(); }
  });
  descInput?.addEventListener('input', () => {
    if (state.set) { state.set.description = descInput.value || undefined; debouncedMarkDirty(); }
  });
  promptLangSelect?.addEventListener('change', () => {
    if (state.set) { state.set.promptLang = promptLangSelect.value || undefined; debouncedMarkDirty(); }
  });
  answerLangSelect?.addEventListener('change', () => {
    if (state.set) { state.set.answerLang = answerLangSelect.value || undefined; debouncedMarkDirty(); }
  });

  // Type selector (new set)
  root.querySelectorAll<HTMLElement>('input[name="content-type"]').forEach(radio => {
    radio.addEventListener('change', (e) => {
      const target = e.target as HTMLInputElement;
      if (state.set) {
        state.set.type = target.value as StudySet['type'];
        renderEditor(root);
      }
    });
  });

  // Change type button (existing set)
  root.querySelector('[data-action="change-type"]')?.addEventListener('click', () => {
    showChangeTypeDialog(root);
  });

  // Table row actions
  const tbody = root.querySelector('[data-items-body]') as HTMLTableSectionElement;

  // Field inputs
  tbody?.querySelectorAll<HTMLElement>('[data-field]').forEach(input => {
    input.addEventListener('input', debouncedMarkDirty);
    input.addEventListener('change', () => updateItemFromRow(input));
  });

  // Row action buttons
  tbody?.querySelectorAll<HTMLElement>('[data-action]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const target = e.currentTarget as HTMLElement;
      const action = target.dataset.action!;
      const row = target.closest('tr') as HTMLTableRowElement;
      const index = parseInt(row.dataset.index ?? '-1', 10);
      handleRowAction(action, index);
    });
  });

  // Image add/remove
  tbody?.querySelectorAll<HTMLElement>('[data-add-image]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const target = e.currentTarget as HTMLElement;
      const row = target.closest('tr') as HTMLTableRowElement;
      const index = parseInt(row.dataset.index ?? '-1', 10);
      openImagePicker(index);
    });
  });

  tbody?.querySelectorAll<HTMLElement>('[data-remove-image]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const target = e.currentTarget as HTMLElement;
      const row = target.closest('tr') as HTMLTableRowElement;
      const index = parseInt(row.dataset.index ?? '-1', 10);
      removeImage(index);
    });
  });

  // Header actions
  root.querySelector('[data-action="add-row"]')?.addEventListener('click', addItem);
  root.querySelector('[data-action="add-many"]')?.addEventListener('click', openBulkAddDialog);
  root.querySelector('[data-action="save"]')?.addEventListener('click', saveSet);
  root.querySelector('[data-action="duplicate"]')?.addEventListener('click', duplicateSet);
  root.querySelector('[data-action="export"]')?.addEventListener('click', exportSet);
  root.querySelector('[data-action="delete"]')?.addEventListener('click', confirmDelete);
  root.querySelector('[data-action="study"]')?.addEventListener('click', () => router.navigate('learn', { set: state.set!.id }));
  root.querySelector('[data-action="mastery"]')?.addEventListener('click', () => router.navigate('mastery', { set: state.set!.id }));
  root.querySelector('[data-action="arcade"]')?.addEventListener('click', () => router.navigate('arcade', { set: state.set!.id }));
  root.querySelector('[data-action="speak"]')?.addEventListener('click', () => router.navigate('speak', { set: state.set!.id }));

  // Drag and drop reordering
  setupDragAndDrop(tbody);
}

function updateItemFromRow(input: HTMLElement): void {
  if (!state.set) return;
  const row = input.closest('tr') as HTMLTableRowElement;
  const index = parseInt(row.dataset.index ?? '-1', 10);
  if (index < 0 || index >= state.set.items.length) return;

  const field = input.dataset.field!;
  const value = (input as HTMLInputElement | HTMLTextAreaElement).value;
  const item = state.set.items[index];

  switch (field) {
    case 'prompt': item.prompt = value; break;
    case 'answer': item.answer = value; break;
    case 'example': item.example = value || undefined; break;
    case 'hint': item.hint = value || undefined; break;
    case 'explanation': item.explanation = value || undefined; break;
    case 'distractors': item.distractors = value.split(',').map(s => s.trim()).filter(Boolean) || undefined; break;
  }
  checkDuplicates();
}

function handleRowAction(action: string, index: number): void {
  if (!state.set || index < 0 || index >= state.set.items.length) return;

  switch (action) {
    case 'up':
      moveItem(index, index - 1);
      break;
    case 'down':
      moveItem(index, index + 1);
      break;
    case 'duplicate':
      duplicateItem(index);
      break;
    case 'delete':
      deleteItem(index);
      break;
  }
}

function moveItem(from: number, to: number): void {
  if (!state.set || to < 0 || to >= state.set.items.length) return;
  const item = state.set.items.splice(from, 1)[0];
  state.set.items.splice(to, 0, item);
  markDirty();
  renderEditor(document.getElementById('library-editor')!);
}

function duplicateItem(index: number): void {
  if (!state.set) return;
  const item = state.set.items[index];
  const copy: StudyItem = { ...item, id: uid('it') };
  state.set.items.splice(index + 1, 0, copy);
  markDirty();
  renderEditor(document.getElementById('library-editor')!);
  sfx.play('pop');
}

function deleteItem(index: number): void {
  if (!state.set) return;
  const item = state.set.items.splice(index, 1)[0];
  state.deletedItems.push(item);
  markDirty();
  renderEditor(document.getElementById('library-editor')!);

  // Show undo toast
  toastWarning(`Deleted "${item.prompt || item.answer}"`, {
    duration: 5000,
    action: { label: 'Undo', onClick: () => undoDelete() },
  });
}

function undoDelete(): void {
  if (!state.set || !state.deletedItems.length) return;
  const item = state.deletedItems.pop()!;
  state.set.items.push(item);
  markDirty();
  renderEditor(document.getElementById('library-editor')!);
  toastSuccess('Item restored');
}

async function addItem(): Promise<void> {
  if (!state.set) return;
  const item = newItem({ prompt: '', answer: '' });
  state.set.items.push(item);
  markDirty();
  renderEditor(document.getElementById('library-editor')!);
  // Focus the new row's prompt field
  setTimeout(() => {
    const newRow = document.querySelector('[data-items-body] tr:last-child [data-field="prompt"]') as HTMLTextAreaElement;
    newRow?.focus();
  }, 50);
}

function openBulkAddDialog(): void {
  const d = openDialog('Add Many Items', { wide: true });
  const info = getInfo();
  d.body.innerHTML = `
    <div class="space-y-3">
      <p class="text-sm text-[var(--color-muted)]">Paste multiple items, one per line. Use tabs, commas, or " - " to separate prompt and answer.</p>
      <textarea id="bulk-text" rows="10" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)] font-mono text-sm" placeholder="${esc(info.promptLabel)}\t${esc(info.answerLabel)}\n${esc(info.promptLabel)} - ${esc(info.answerLabel)}"></textarea>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn-secondary" data-cancel>Cancel</button>
        <button type="button" class="btn-primary" data-add>Add Items</button>
      </div>
    </div>
  `;
  icons();

  d.body.querySelector('[data-cancel]')?.addEventListener('click', () => d.close());
  d.body.querySelector('[data-add]')?.addEventListener('click', () => {
    const text = (d.body.querySelector('#bulk-text') as HTMLTextAreaElement).value;
    const { parseText } = require('../../core/importers.js');
    const result = parseText(text);
    if (state.set && result.items.length) {
      state.set.items.push(...result.items);
      markDirty();
      renderEditor(document.getElementById('library-editor')!);
      toastSuccess(`Added ${result.items.length} item${result.items.length === 1 ? '' : 's'}${result.skipped ? ` (${result.skipped} skipped)` : ''}`);
    }
    d.close();
  });
}

async function openImagePicker(index: number): Promise<void> {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = async () => {
    if (input.files && input.files[0]) {
      await addImageToItem(index, input.files[0]);
    }
  };
  input.click();
}

async function addImageToItem(index: number, file: File): Promise<void> {
  if (!state.set) return;
  const imageId = await media.save(file, file.name);
  state.set.items[index].imageId = imageId;
  markDirty();
  renderEditor(document.getElementById('library-editor')!);
  // Also handle paste
}

function setupPasteImageHandler(): void {
  document.addEventListener('paste', async (e: ClipboardEvent) => {
    if (!state.set) return;
    const items = e.clipboardData?.items;
    if (!items) return;

    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          // Find the row that has focus or the last row with an empty image
          const focusedRow = document.activeElement?.closest('tr') as HTMLTableRowElement | null;
          let index = focusedRow ? parseInt(focusedRow.dataset.index ?? '-1', 10) : -1;
          if (index < 0) {
            index = state.set.items.findIndex(i => !i.imageId);
            if (index < 0) index = state.set.items.length - 1;
          }
          if (index >= 0) await addImageToItem(index, file);
        }
      }
    }
  });
}

function removeImage(index: number): void {
  if (!state.set) return;
  const item = state.set.items[index];
  if (item.imageId) {
    media.remove(item.imageId);
    item.imageId = undefined;
    markDirty();
    renderEditor(document.getElementById('library-editor')!);
  }
}

function checkDuplicates(): void {
  if (!state.set) return;
  const hasDupes = findDuplicates(state.set.items).size > 0;
  const badge = document.querySelector('[data-items-body]')?.parentElement?.querySelector('.badge-warning');
  if (hasDupes && !badge) {
    // Re-render will add it
  } else if (!hasDupes && badge) {
    // Re-render will remove it
  }
}

function setupDragAndDrop(tbody: HTMLTableSectionElement | null): void {
  if (!tbody) return;
  let draggedIndex: number | null = null;

  tbody.querySelectorAll<HTMLElement>('tr').forEach(row => {
    row.draggable = true;
    row.addEventListener('dragstart', (e: DragEvent) => {
      draggedIndex = parseInt(row.dataset.index ?? '-1', 10);
      row.classList.add('opacity-50');
      e.dataTransfer?.setData('text/plain', String(draggedIndex));
    });
    row.addEventListener('dragend', () => {
      row.classList.remove('opacity-50');
      draggedIndex = null;
    });
    row.addEventListener('dragover', (e: DragEvent) => {
      e.preventDefault();
      e.dataTransfer!.dropEffect = 'move';
    });
    row.addEventListener('drop', (e: DragEvent) => {
      e.preventDefault();
      if (draggedIndex === null || !state.set) return;
      const targetIndex = parseInt(row.dataset.index ?? '-1', 10);
      if (targetIndex >= 0 && targetIndex !== draggedIndex) {
        moveItem(draggedIndex, targetIndex);
      }
    });
  });
}

function markDirty(): void {
  state.hasUnsavedChanges = true;
  const saveBtn = document.querySelector('[data-action="save"]') as HTMLButtonElement;
  const saveLabel = document.querySelector('[data-save-label]');
  if (saveBtn) saveBtn.disabled = false;
  if (saveLabel) saveLabel.textContent = 'Save*';
}

function clearDirty(): void {
  state.hasUnsavedChanges = false;
  const saveBtn = document.querySelector('[data-action="save"]') as HTMLButtonElement;
  const saveLabel = document.querySelector('[data-save-label]');
  if (saveBtn) saveBtn.disabled = true;
  if (saveLabel) saveLabel.textContent = 'Save';
}

function showChangeTypeDialog(root: HTMLElement): void {
  const d = openDialog('Change Content Type', { wide: false });
  d.body.innerHTML = `
    <p class="text-sm text-[var(--color-muted)] mb-4">Changing the type updates field labels. Existing items are preserved.</p>
    <div class="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Content type">
      ${CONTENT_TYPES.map(t => `
        <label class="flex items-center gap-3 p-3 rounded-lg border border-[var(--color-border)] hover:border-[var(--color-accent)] cursor-pointer ${t.id === state.set?.type ? 'bg-[var(--color-accent-soft)] ring-1 ring-[var(--color-accent)]' : ''}">
          <input type="radio" name="change-type" value="${t.id}" ${t.id === state.set?.type ? 'checked' : ''} class="sr-only" />
          <i data-lucide="${t.icon}" class="w-5 h-5 text-[var(--color-accent)]"></i>
          <div><div class="font-medium">${t.label}</div><div class="text-xs text-[var(--color-muted)]">${t.blurb}</div></div>
        </label>
      `).join('')}
    </div>
    <div class="flex justify-end gap-2 mt-4">
      <button type="button" class="btn-secondary" data-cancel>Cancel</button>
      <button type="button" class="btn-primary" data-apply>Apply</button>
    </div>
  `;
  icons();

  d.body.querySelector('[data-cancel]')?.addEventListener('click', () => d.close());
  d.body.querySelector('[data-apply]')?.addEventListener('click', () => {
    const radio = d.body.querySelector('input[name="change-type"]:checked') as HTMLInputElement;
    if (radio && state.set) {
      state.set.type = radio.value as StudySet['type'];
      markDirty();
      renderEditor(root);
    }
    d.close();
  });
}

async function saveSet(): Promise<void> {
  if (!state.set) return;

  // Validation
  if (!state.set.title.trim()) {
    toastError('Please enter a title');
    return;
  }

  const validItems = state.set.items.filter(i => i.prompt.trim() || i.answer.trim() || i.imageId);
  if (validItems.length === 0 && !state.isNew) {
    const confirmed = await confirmDialog('This set has no valid items. Save anyway?', 'Save Empty');
    if (!confirmed) return;
  }
  state.set.items = validItems;

  try {
    state.set.updatedAt = Date.now();
    const saved = await library.save(state.set);
    state.set = saved;
    state.originalSet = JSON.parse(JSON.stringify(saved));
    state.isNew = false;
    state.deletedItems = [];
    clearDirty();
    toastSuccess(`Saved "${saved.title}"`);
    // Update URL to include set ID
    router.navigate('library', { set: saved.id });
  } catch (e) {
    console.error('Save failed:', e);
    toastError('Failed to save set');
  }
}

async function duplicateSet(): Promise<void> {
  if (!state.set) return;
  try {
    const copy = await library.duplicate(state.set.id);
    if (copy) {
      toastSuccess(`Duplicated as "${copy.title}"`);
      router.navigate('library', { set: copy.id });
    }
  } catch {
    toastError('Failed to duplicate set');
  }
}

async function exportSet(): Promise<void> {
  if (!state.set) return;
  const { toCSV, toTSV, toJSON } = await import('../../core/importers.js');

  const d = openDialog('Export Set', { wide: false });
  d.body.innerHTML = `
    <p class="text-sm text-[var(--color-muted)] mb-4">Choose format. Images are not embedded.</p>
    <div class="grid gap-2 sm:grid-cols-2">
      <button type="button" class="btn-secondary" data-fmt="csv"><i data-lucide="file-spreadsheet" class="w-4 h-4"></i>CSV</button>
      <button type="button" class="btn-secondary" data-fmt="tsv"><i data-lucide="file-spreadsheet" class="w-4 h-4"></i>TSV</button>
      <button type="button" class="btn-secondary" data-fmt="json"><i data-lucide="file-json" class="w-4 h-4"></i>JSON</button>
      <button type="button" class="btn-secondary" data-fmt="apkg"><i data-lucide="layers" class="w-4 h-4"></i>Anki (.apkg)</button>
    </div>
  `;
  icons();

  d.body.querySelectorAll<HTMLElement>('[data-fmt]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const fmt = btn.dataset.fmt!;
      if (fmt === 'apkg') {
        await exportAnki(state.set!);
        d.close();
        return;
      }
      let content: string;
      let filename: string;
      let mime: string;

      switch (fmt) {
        case 'csv':
          content = toCSV(state.set!);
          filename = `${sanitizeFilename(state.set!.title)}.csv`;
          mime = 'text/csv';
          break;
        case 'tsv':
          content = toTSV(state.set!);
          filename = `${sanitizeFilename(state.set!.title)}.tsv`;
          mime = 'text/tab-separated-values';
          break;
        case 'json':
          content = toJSON(state.set!);
          filename = `${sanitizeFilename(state.set!.title)}.json`;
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

async function confirmDelete(): Promise<void> {
  if (!state.set) return;
  const confirmed = await confirmDialog(
    `Delete "${state.set.title}"? This also removes its mastery progress and images.`,
    'Delete'
  );
  if (!confirmed) return;

  try {
    await library.remove(state.set.id);
    const { mastery } = await import('../../core/mastery.js');
    mastery.invalidate(state.set.id);
    toastSuccess('Set deleted');
    router.navigate('library');
  } catch {
    toastError('Failed to delete set');
  }
}

export async function editorView(setId?: string): Promise<HTMLElement> {
  const root = html(`<section id="library-editor" class="space-y-6 animate-fade-in h-full"></section>`);

  if (setId === 'new') {
    state.isNew = true;
    state.set = {
      id: uid('set'),
      title: '',
      type: 'custom',
      items: [],
      source: 'manual',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    state.originalSet = null;
    state.deletedItems = [];
    state.hasUnsavedChanges = false;
  } else if (setId) {
    state.isNew = false;
    const set = await library.get(setId);
    if (!set) {
      root.innerHTML = emptyState('alert-triangle', 'Set not found', 'This set may have been deleted.', '<button type="button" class="btn-primary" onclick="location.hash=\'#/library\'">Back to Library</button>');
      return root;
    }
    state.set = JSON.parse(JSON.stringify(set));
    state.originalSet = JSON.parse(JSON.stringify(set));
    state.deletedItems = [];
    state.hasUnsavedChanges = false;
  } else {
    // No set ID - redirect to home
    router.navigate('library');
    return root;
  }

  renderEditor(root);
  setupPasteImageHandler();

  // Cleanup on unmount
  const observer = new MutationObserver(() => {
    if (!root.isConnected) {
      observer.disconnect();
      if (state.saveTimeout) clearTimeout(state.saveTimeout);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  return root;
}