/**
 * Import Dialog — 5 tabs: Paste Text, File, Images, From Deck, AI Generate.
 */
import { library, type StudySet, type StudyItem, newItem, CONTENT_TYPES, contentInfo } from '../../core/library.js';
import { detectContentType } from './helpers.js';
import { media } from '../../core/media.js';
import { state } from '../../core/state.js';
import { html, icons, openDialog, toastSuccess, toastError, emptyState } from '../../ui/kit.js';
import { parseText, parseJSON, fromDeck, fromAI, labelFromFilename, type ParseResult, type AIGenerateOptions } from '../../core/importers.js';
import { esc, debounce } from '../../core/util.js';
import { importPreviewRowHtml, imageImportCardHtml } from './helpers.js';
import { AIUnavailableError } from '../../core/ai.js';

interface ImportDialogState {
  activeTab: number;
  pasteResult: ParseResult | null;
  fileResult: ParseResult | null;
  imageFiles: File[];
  imageLabels: Map<number, string>;
  deckId: string;
  aiOptions: Partial<AIGenerateOptions>;
  aiResult: ParseResult | null;
  targetSetId: string | 'new';
  targetSetTitle: string;
}

const importState: ImportDialogState = {
  activeTab: 0,
  pasteResult: null,
  fileResult: null,
  imageFiles: [],
  imageLabels: new Map(),
  deckId: '',
  aiOptions: { topic: '', type: 'vocab', count: 10, notes: '' },
  aiResult: null,
  targetSetId: 'new',
  targetSetTitle: '',
};

const TABS = [
  { id: 'paste', label: 'Paste Text', icon: 'clipboard-paste' },
  { id: 'file', label: 'File', icon: 'file-up' },
  { id: 'images', label: 'Images', icon: 'image-plus' },
  { id: 'deck', label: 'From Deck', icon: 'folder-open' },
  { id: 'ai', label: 'AI Generate', icon: 'wand-2' },
];

export function importDialog(): void {
  const d = openDialog('Import Study Set', { wide: true });

  importState.activeTab = 0;
  importState.pasteResult = null;
  importState.fileResult = null;
  importState.imageFiles = [];
  importState.imageLabels.clear();
  importState.deckId = '';
  importState.aiResult = null;
  importState.targetSetId = 'new';
  importState.targetSetTitle = '';

  d.body.innerHTML = renderImportDialog();
  icons();
  void attachImportListeners(d);
}

function renderImportDialog(): string {
  return `
    <div class="space-y-4">
      <!-- Tab navigation -->
      <div class="flex border-b border-[var(--color-border)]" role="tablist" aria-label="Import method">
        ${TABS.map((tab, i) => `
          <button type="button" role="tab" aria-selected="${i === importState.activeTab}" data-tab="${tab.id}" class="flex items-center gap-2 px-4 py-2 text-sm font-medium border-b-2 transition-colors ${i === importState.activeTab ? 'border-[var(--color-accent)] text-[var(--color-accent)]' : 'border-transparent text-[var(--color-muted)] hover:text-[var(--color-text)]'}">
            <i data-lucide="${tab.icon}" class="w-4 h-4"></i>${tab.label}
          </button>
        `).join('')}
      </div>

      <!-- Tab panels -->
      <div class="max-h-[60vh] overflow-y-auto" role="tabpanel">
        ${renderPasteTab()}
        ${renderFileTab()}
        ${renderImagesTab()}
        ${renderDeckTab()}
        ${renderAITab()}
      </div>

      <!-- Target set selection (shown for all tabs) -->
      <div class="border-t border-[var(--color-border)] pt-4" data-target-section>
        ${renderTargetSection()}
      </div>

      <!-- Preview section (shown when there are items) -->
      <div class="border-t border-[var(--color-border)] pt-4 hidden" data-preview-section>
        <div class="flex items-center justify-between mb-3">
          <h4 class="font-medium text-[var(--color-text)]">Preview (<span data-preview-count>0</span> items)</h4>
          <span class="badge" data-preview-format></span>
        </div>
        <div class="overflow-x-auto max-h-64">
          <table class="w-full text-sm" role="grid">
            <thead class="sticky top-0 bg-[var(--color-panel)]">
              <tr class="border-b border-[var(--color-border)]">
                <th class="p-2 text-left text-xs font-semibold text-[var(--color-muted)] w-12">#</th>
                <th class="p-2 text-left text-xs font-semibold text-[var(--color-muted)] w-20">Image</th>
                <th class="p-2 text-left text-xs font-semibold text-[var(--color-muted)] min-w-[200px]">Prompt</th>
                <th class="p-2 text-left text-xs font-semibold text-[var(--color-muted)] min-w-[200px]">Answer</th>
                <th class="p-2 text-left text-xs font-semibold text-[var(--color-muted)] min-w-[150px]">Example</th>
                <th class="p-2 text-center text-xs font-semibold text-[var(--color-muted)] w-12">Action</th>
              </tr>
            </thead>
            <tbody data-preview-body class="divide-y divide-[var(--color-border)]"></tbody>
          </table>
        </div>
        ${importState.pasteResult?.skipped ? `<p class="text-xs text-[var(--color-muted)] mt-2"><i data-lucide="info" class="w-3 h-3 inline"></i> ${importState.pasteResult.skipped} line${importState.pasteResult.skipped === 1 ? '' : 's'} skipped (${importState.pasteResult.format})</p>` : ''}
        ${importState.fileResult?.skipped ? `<p class="text-xs text-[var(--color-muted)] mt-2"><i data-lucide="info" class="w-3 h-3 inline"></i> ${importState.fileResult.skipped} row${importState.fileResult.skipped === 1 ? '' : 's'} skipped (${importState.fileResult.format})</p>` : ''}
      </div>

      <!-- Commit button -->
      <div class="flex justify-end gap-2 border-t border-[var(--color-border)] pt-4">
        <button type="button" class="btn-secondary" data-cancel>Cancel</button>
        <button type="button" class="btn-primary" data-commit disabled><i data-lucide="save" class="w-4 h-4"></i><span data-commit-label>Create Set</span></button>
      </div>
    </div>
  `;
}

function renderPasteTab(): string {
  return `
    <div class="p-4 ${importState.activeTab === 0 ? '' : 'hidden'}" data-tab-panel="paste">
      <p class="text-sm text-[var(--color-muted)] mb-4">Paste text from Quizlet, Anki, spreadsheets, or plain text. Format is auto-detected.</p>
      <div class="space-y-3">
        <textarea id="paste-text" rows="10" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)] font-mono text-sm" placeholder="term	definition	example
term - definition
Q: question
A: answer
word,meaning,example
:: front :: back ::"></textarea>
        <div class="flex items-center gap-2">
          <button type="button" class="btn-secondary" data-paste-clear><i data-lucide="eraser" class="w-4 h-4"></i>Clear</button>
          <button type="button" class="btn-primary" data-paste-preview><i data-lucide="eye" class="w-4 h-4"></i>Preview</button>
        </div>
        <div id="paste-preview-result" class="hidden space-y-2">
          <div class="flex items-center justify-between text-sm">
            <span>Detected format: <strong data-detected-format></strong></span>
            <span class="badge" data-paste-count></span>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderFileTab(): string {
  return `
    <div class="p-4 ${importState.activeTab === 1 ? '' : 'hidden'}" data-tab-panel="file">
      <p class="text-sm text-[var(--color-muted)] mb-4">Upload a .csv, .tsv, .txt, .json, or Anki .apkg file. Anki "notes as text" exports are TSV.</p>
      <div class="space-y-3">
        <div class="border-2 border-dashed border-[var(--color-border)] rounded-lg p-8 text-center hover:border-[var(--color-accent)] transition-colors" id="file-dropzone">
          <i data-lucide="cloud-upload" class="w-12 h-12 mx-auto text-[var(--color-muted)] mb-2"></i>
          <p class="text-[var(--color-text)] mb-1">Drag & drop a file here</p>
          <p class="text-sm text-[var(--color-muted)]">or</p>
          <label class="btn-secondary inline-flex mt-2 cursor-pointer"><i data-lucide="file-up" class="w-4 h-4"></i>Browse Files<input type="file" id="file-input" accept=".csv,.tsv,.txt,.json,.apkg" class="sr-only" /></label>
        </div>
        <div id="file-preview-result" class="hidden space-y-2">
          <div class="flex items-center justify-between text-sm">
            <span>Format: <strong data-file-format></strong></span>
            <span class="badge" data-file-count></span>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderImagesTab(): string {
  const imageCards = importState.imageFiles.map((file, i) =>
    imageImportCardHtml(file, i, importState.imageLabels.get(i) ?? labelFromFilename(file.name))
  ).join('');

  return `
    <div class="p-4 ${importState.activeTab === 2 ? '' : 'hidden'}" data-tab-panel="images">
      <p class="text-sm text-[var(--color-muted)] mb-4">Add multiple images — each becomes a card. Edit labels before saving. Content type defaults to "Images".</p>
      <div class="space-y-3">
        <div class="border-2 border-dashed border-[var(--color-border)] rounded-lg p-8 text-center hover:border-[var(--color-accent)] transition-colors" id="image-dropzone">
          <i data-lucide="image-plus" class="w-12 h-12 mx-auto text-[var(--color-muted)] mb-2"></i>
          <p class="text-[var(--color-text)] mb-1">Drag & drop images here</p>
          <p class="text-sm text-[var(--color-muted)]">or paste from clipboard (Ctrl+V)</p>
          <label class="btn-secondary inline-flex mt-2 cursor-pointer"><i data-lucide="upload" class="w-4 h-4"></i>Browse Files<input type="file" id="image-input" accept="image/*" multiple class="sr-only" /></label>
        </div>
        ${importState.imageFiles.length > 0 ? `
          <div class="flex items-center justify-between mb-2">
            <span class="text-sm text-[var(--color-muted)]">${importState.imageFiles.length} image${importState.imageFiles.length === 1 ? '' : 's'} ready</span>
            <button type="button" class="btn-ghost btn-sm" data-images-clear><i data-lucide="trash-2" class="w-3 h-3"></i>Clear All</button>
          </div>
          <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" data-image-grid>${imageCards}</div>
        ` : ''}
      </div>
    </div>
  `;
}

function renderDeckTab(): string {
  const decks = state.getState().decks;
  return `
    <div class="p-4 ${importState.activeTab === 3 ? '' : 'hidden'}" data-tab-panel="deck">
      <p class="text-sm text-[var(--color-muted)] mb-4">Import flashcards from an existing deck in the app.</p>
      <div class="space-y-3">
        ${decks.length === 0 ? `
          <div class="card p-6 text-center">${html(emptyState('folder-open', 'No decks found', 'Create a deck in the Learn tab first.', '')).innerHTML}</div>
        ` : `
          <label class="block">
            <span class="block text-sm font-medium text-[var(--color-text)] mb-1">Select Deck</span>
            <select id="deck-select" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]">
              <option value="">Choose a deck...</option>
              ${decks.map(d => `<option value="${d.id}">${esc(d.name)} (${esc(d.subject)}) — ${d.cardCount} cards</option>`).join('')}
            </select>
          </label>
          <button type="button" class="btn-primary" data-deck-preview ${!importState.deckId ? 'disabled' : ''}><i data-lucide="eye" class="w-4 h-4"></i>Preview</button>
          <div id="deck-preview-result" class="hidden space-y-2">
            <div class="flex items-center justify-between text-sm">
              <span>Deck: <strong data-deck-name></strong></span>
              <span class="badge" data-deck-count></span>
            </div>
          </div>
        `}
      </div>
    </div>
  `;
}

function renderAITab(): string {
  return `
    <div class="p-4 ${importState.activeTab === 4 ? '' : 'hidden'}" data-tab-panel="ai">
      <p class="text-sm text-[var(--color-muted)] mb-4">Generate study items with AI. Works offline if you have a local model configured.</p>
      <div class="space-y-4">
        <div class="grid gap-4 sm:grid-cols-2">
          <div>
            <label class="block text-sm font-medium text-[var(--color-text)] mb-1">Topic <span class="text-[var(--color-danger)]" aria-hidden="true">*</span></label>
            <input type="text" id="ai-topic" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]" value="${esc(importState.aiOptions.topic ?? '')}" placeholder="e.g., Spanish verbs, World capitals, React hooks" aria-required="true" />
          </div>
          <div>
            <label class="block text-sm font-medium text-[var(--color-text)] mb-1">Content Type</label>
            <select id="ai-type" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]">
              ${CONTENT_TYPES.map(t => `<option value="${t.id}" ${t.id === importState.aiOptions.type ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="grid gap-4 sm:grid-cols-2">
          <div>
            <label class="block text-sm font-medium text-[var(--color-text)] mb-1">Number of Items (3–40)</label>
            <input type="number" id="ai-count" min="3" max="40" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]" value="${importState.aiOptions.count ?? 10}" />
          </div>
          <div>
            <label class="block text-sm font-medium text-[var(--color-text)] mb-1">Language (for language type)</label>
            <select id="ai-lang" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]">
              <option value="">Auto-detect from topic</option>
              ${['es-ES','fr-FR','de-DE','it-IT','pt-BR','ja-JP','ko-KR','zh-CN'].map(t => `<option value="${t}" ${t === importState.aiOptions.notes ? 'selected' : ''}>${t}</option>`).join('')}
            </select>
          </div>
        </div>
        <div>
          <label class="block text-sm font-medium text-[var(--color-text)] mb-1">Extra Notes (optional)</label>
          <textarea id="ai-notes" rows="3" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)] resize-none" placeholder="e.g., Beginner level, focus on irregular verbs, include pronunciation...">${esc(importState.aiOptions.notes ?? '')}</textarea>
        </div>
        <button type="button" class="btn-primary" data-ai-generate ${!importState.aiOptions.topic ? 'disabled' : ''}><i data-lucide="loader-circle" class="w-4 h-4"></i>Generate</button>
        <div id="ai-preview-result" class="hidden space-y-2">
          <div class="flex items-center justify-between text-sm">
            <span>Generated: <strong data-ai-count>0</strong> items</span>
            <span class="badge">AI generated</span>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderTargetSection(): string {
  return `
    <div class="space-y-3">
      <label class="block">
        <span class="block text-sm font-medium text-[var(--color-text)] mb-1">Target Set</span>
        <div class="flex items-center gap-2">
          <input type="radio" name="target" value="new" id="target-new" ${importState.targetSetId === 'new' ? 'checked' : ''} class="sr-only peer" />
          <label for="target-new" class="flex items-center gap-2 px-3 py-2 rounded-lg border border-[var(--color-border)] hover:border-[var(--color-accent)] cursor-pointer peer-checked:border-[var(--color-accent)] peer-checked:bg-[var(--color-accent-soft)]"><i data-lucide="plus-circle" class="w-4 h-4"></i><span>New Set</span></label>
          <input type="radio" name="target" value="existing" id="target-existing" ${importState.targetSetId !== 'new' ? 'checked' : ''} class="sr-only peer" />
          <label for="target-existing" class="flex items-center gap-2 px-3 py-2 rounded-lg border border-[var(--color-border)] hover:border-[var(--color-accent)] cursor-pointer peer-checked:border-[var(--color-accent)] peer-checked:bg-[var(--color-accent-soft)]"><i data-lucide="folder-plus" class="w-4 h-4"></i><span>Add to Existing</span></label>
        </div>
      </label>
      <div id="new-set-fields" class="${importState.targetSetId === 'new' ? '' : 'hidden'} space-y-3">
        <div class="grid gap-3 sm:grid-cols-2">
          <div>
            <label class="block text-sm font-medium text-[var(--color-text)] mb-1">Title <span class="text-[var(--color-danger)]" aria-hidden="true">*</span></label>
            <input type="text" id="new-set-title" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]" value="${esc(importState.targetSetTitle)}" placeholder="Enter set title" aria-required="true" />
          </div>
          <div>
            <label class="block text-sm font-medium text-[var(--color-text)] mb-1">Content Type</label>
            <select id="new-set-type" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]">
              ${CONTENT_TYPES.map(t => `<option value="${t.id}" ${t.id === detectContentType([]) ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div>
          <label class="block text-sm font-medium text-[var(--color-text)] mb-1">Subject</label>
          <input type="text" id="new-set-subject" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]" placeholder="Optional" />
        </div>
      </div>
      <div id="existing-set-fields" class="${importState.targetSetId !== 'new' ? '' : 'hidden'}">
        <label class="block">
          <span class="block text-sm font-medium text-[var(--color-text)] mb-1">Select Set</span>
          <select id="existing-set-select" class="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]">
            <option value="">Loading sets...</option>
          </select>
        </label>
      </div>
    </div>
  `;
}

async function attachImportListeners(d: ReturnType<typeof openDialog>): Promise<void> {
  // Tab switching
  d.body.querySelectorAll<HTMLElement>('[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      importState.activeTab = TABS.findIndex(t => t.id === btn.dataset.tab);
      refreshDialog(d);
    });
  });

  // Paste tab
  d.body.querySelector('[data-paste-clear]')?.addEventListener('click', () => {
    const ta = d.body.querySelector('#paste-text') as HTMLTextAreaElement;
    ta.value = '';
    importState.pasteResult = null;
    hidePreview(d);
  });

  d.body.querySelector('[data-paste-preview]')?.addEventListener('click', () => {
    const text = (d.body.querySelector('#paste-text') as HTMLTextAreaElement).value;
    if (!text.trim()) return;
    importState.pasteResult = parseText(text);
    void showPreview(d, importState.pasteResult.items, importState.pasteResult.format);
    updateCommitButton(d);
  });

  // File tab
  const fileInput = d.body.querySelector('#file-input') as HTMLInputElement;
  const dropzone = d.body.querySelector('#file-dropzone') as HTMLElement;

  dropzone?.addEventListener('dragover', e => { e.preventDefault(); dropzone.classList.add('border-[var(--color-accent)]'); });
  dropzone?.addEventListener('dragleave', () => dropzone.classList.remove('border-[var(--color-accent)]'));
  dropzone?.addEventListener('drop', e => {
    e.preventDefault();
    dropzone.classList.remove('border-[var(--color-accent)]');
    if (e.dataTransfer?.files[0]) handleFile(e.dataTransfer.files[0], d);
  });

  fileInput?.addEventListener('change', () => {
    if (fileInput.files?.[0]) handleFile(fileInput.files[0], d);
  });

  // Images tab
  const imageInput = d.body.querySelector('#image-input') as HTMLInputElement;
  const imageDropzone = d.body.querySelector('#image-dropzone') as HTMLElement;

  imageDropzone?.addEventListener('dragover', e => { e.preventDefault(); imageDropzone.classList.add('border-[var(--color-accent)]'); });
  imageDropzone?.addEventListener('dragleave', () => imageDropzone.classList.remove('border-[var(--color-accent)]'));
  imageDropzone?.addEventListener('drop', e => {
    e.preventDefault();
    imageDropzone.classList.remove('border-[var(--color-accent)]');
    Array.from(e.dataTransfer?.files ?? []).forEach(f => addImageFile(f));
  });

  imageInput?.addEventListener('change', () => {
    Array.from(imageInput.files ?? []).forEach(f => addImageFile(f));
  });

  // Clipboard paste for images
  const pasteHandler = async (e: ClipboardEvent) => {
    if (importState.activeTab !== 2) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) addImageFile(file);
      }
    }
  };
  document.addEventListener('paste', pasteHandler);

  d.body.querySelector('[data-images-clear]')?.addEventListener('click', () => {
    importState.imageFiles = [];
    importState.imageLabels.clear();
    refreshDialog(d);
  });

  // Deck tab
  d.body.querySelector('#deck-select')?.addEventListener('change', (e) => {
    importState.deckId = (e.target as HTMLSelectElement).value;
    (d.body.querySelector('[data-deck-preview]') as HTMLButtonElement).disabled = !importState.deckId;
  });

  d.body.querySelector('[data-deck-preview]')?.addEventListener('click', async () => {
    if (!importState.deckId) return;
    const result = fromDeck(importState.deckId);
    if (result) {
      importState.fileResult = { items: result.items, format: `Deck: ${result.title}`, skipped: 0 };
      void showPreview(d, result.items, `Deck: ${result.title}`);
      updateCommitButton(d);
    }
  });

  // AI tab
  d.body.querySelector('#ai-topic')?.addEventListener('input', debounce((e: Event) => {
    importState.aiOptions.topic = (e.target as HTMLInputElement).value;
    (d.body.querySelector('[data-ai-generate]') as HTMLButtonElement).disabled = !importState.aiOptions.topic;
  }, 300));

  d.body.querySelector('#ai-type')?.addEventListener('change', (e) => {
    importState.aiOptions.type = (e.target as HTMLSelectElement).value as AIGenerateOptions['type'];
    // Update default content type in target section
    const typeSelect = d.body.querySelector('#new-set-type') as HTMLSelectElement;
    if (typeSelect && importState.targetSetId === 'new') typeSelect.value = importState.aiOptions.type;
  });

  d.body.querySelector('#ai-count')?.addEventListener('change', (e) => {
    importState.aiOptions.count = Math.min(Math.max(parseInt((e.target as HTMLInputElement).value, 10) || 10, 3), 40);
  });

  d.body.querySelector('#ai-lang')?.addEventListener('change', (e) => {
    importState.aiOptions.notes = (e.target as HTMLSelectElement).value;
  });

  d.body.querySelector('#ai-notes')?.addEventListener('input', debounce((e: Event) => {
    importState.aiOptions.notes = (e.target as HTMLTextAreaElement).value;
  }, 300));

  d.body.querySelector('[data-ai-generate]')?.addEventListener('click', async () => {
    const btn = d.body.querySelector('[data-ai-generate]') as HTMLButtonElement;
    btn.disabled = true;
    btn.innerHTML = '<i data-lucide="loader-circle" class="w-4 h-4 animate-spin"></i>Generating...';
    icons();

    try {
      const result = await fromAI({
        topic: importState.aiOptions.topic!,
        type: importState.aiOptions.type!,
        count: importState.aiOptions.count!,
        notes: importState.aiOptions.notes,
      });
      importState.aiResult = result;
      void showPreview(d, result.items, 'AI generated');
      updateCommitButton(d);
      toastSuccess(`Generated ${result.items.length} items`);
    } catch (err) {
      if (err instanceof AIUnavailableError) {
        toastError('AI unavailable. Check your configuration or try again later.', { duration: 6000, action: { label: 'Manual Entry', onClick: () => { importState.activeTab = 0; refreshDialog(d); } } });
      } else {
        toastError('Generation failed');
      }
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<i data-lucide="wand-2" class="w-4 h-4"></i>Generate';
      icons();
    }
  });

  // Target selection
  d.body.querySelectorAll<HTMLElement>('input[name="target"]').forEach(radio => {
    radio.addEventListener('change', (e) => {
      const target = e.target as HTMLInputElement;
      importState.targetSetId = target.value === 'new' ? 'new' : 'existing';
      refreshTargetSection(d);
    });
  });

  d.body.querySelector('#new-set-title')?.addEventListener('input', debounce((e: Event) => {
    importState.targetSetTitle = (e.target as HTMLInputElement).value;
    updateCommitButton(d);
  }, 300));

  d.body.querySelector('#new-set-type')?.addEventListener('change', () => {});

  d.body.querySelector('#existing-set-select')?.addEventListener('change', (e) => {
    importState.targetSetId = (e.target as HTMLSelectElement).value || 'new';
    updateCommitButton(d);
  });

  // Commit / Cancel
  d.body.querySelector('[data-cancel]')?.addEventListener('click', () => {
    document.removeEventListener('paste', pasteHandler);
    d.close();
  });

  d.body.querySelector('[data-commit]')?.addEventListener('click', async () => {
    await commitImport(d);
  });

  // Load existing sets for target selector
  loadExistingSets(d);

  // Initial preview if we have data
  if (importState.pasteResult) void showPreview(d, importState.pasteResult.items, importState.pasteResult.format);
  if (importState.fileResult) void showPreview(d, importState.fileResult.items, importState.fileResult.format);
  if (importState.aiResult) void showPreview(d, importState.aiResult.items, 'AI generated');
  if (importState.imageFiles.length) {
    const items = await Promise.all(importState.imageFiles.map(async (f, i) => {
      const imageId = await media.save(f, f.name);
      return newItem({ prompt: '', answer: importState.imageLabels.get(i) ?? labelFromFilename(f.name), imageId });
    }));
    void showPreview(d, items, 'Images');
  }

  updateCommitButton(d);
}

function refreshDialog(d: ReturnType<typeof openDialog>): void {
  d.body.innerHTML = renderImportDialog();
  icons();
  void attachImportListeners(d);
}

function refreshTargetSection(d: ReturnType<typeof openDialog>): void {
  const section = d.body.querySelector('[data-target-section]');
  if (section) {
    section.innerHTML = renderTargetSection();
    icons();
    // Re-attach target listeners
    d.body.querySelectorAll<HTMLElement>('input[name="target"]').forEach(radio => {
      radio.addEventListener('change', (e) => {
        const target = e.target as HTMLInputElement;
        importState.targetSetId = target.value === 'new' ? 'new' : 'existing';
        refreshTargetSection(d);
      });
    });
    d.body.querySelector('#new-set-title')?.addEventListener('input', debounce((e: Event) => {
      importState.targetSetTitle = (e.target as HTMLInputElement).value;
      updateCommitButton(d);
    }, 300));
    d.body.querySelector('#existing-set-select')?.addEventListener('change', (e) => {
      importState.targetSetId = (e.target as HTMLSelectElement).value || 'new';
      updateCommitButton(d);
    });
    loadExistingSets(d);
  }
}

async function loadExistingSets(d: ReturnType<typeof openDialog>): Promise<void> {
  const sets = await library.list();
  const select = d.body.querySelector('#existing-set-select') as HTMLSelectElement;
  if (select) {
    select.innerHTML = `<option value="">Choose a set...</option>${sets.map(s => `<option value="${s.id}" ${importState.targetSetId === s.id ? 'selected' : ''}>${esc(s.title)} (${s.items.length} items)</option>`).join('')}`;
  }
}

function addImageFile(file: File): void {
  if (!file.type.startsWith('image/')) return;
  importState.imageFiles.push(file);
  importState.imageLabels.set(importState.imageFiles.length - 1, labelFromFilename(file.name));
  refreshDialog(document.querySelector('[data-dialog]') as unknown as ReturnType<typeof openDialog>);
}

async function handleApkg(file: File, d: ReturnType<typeof openDialog>): Promise<void> {
  const note = d.body.querySelector('#file-preview-result') as HTMLElement | null;
  try {
    const { importApkgFile } = await import('../../core/ankiRuntime.js');
    const { describeAnkiReport } = await import('../../core/anki.js');
    const res = await importApkgFile(file);
    if (!res.items.length) {
      toastError('No importable cards found in that Anki package');
      return;
    }
    const label = res.decks.length === 1 ? 'Anki deck' : `Anki package (${res.decks.length} decks)`;
    importState.fileResult = { items: res.items, format: label, skipped: res.skipped };
    if (!importState.targetSetTitle.trim()) {
      importState.targetSetTitle = res.decks.length === 1 ? res.decks[0].name : file.name.replace(/.apkg$/i, '');
      const titleInput = d.body.querySelector('#new-set-title') as HTMLInputElement | null;
      if (titleInput) titleInput.value = importState.targetSetTitle;
    }
    if (note) {
      note.classList.remove('hidden');
      note.innerHTML = `<ul class="text-xs text-[var(--color-muted)] list-disc pl-5">${describeAnkiReport(res.report).map(l => `<li>${esc(l)}</li>`).join('')}</ul>`;
    }
    void showPreview(d, res.items, label);
    updateCommitButton(d);
  } catch (err) {
    toastError(err instanceof Error ? err.message : 'Could not read that Anki package');
  }
}

async function handleFile(file: File, d: ReturnType<typeof openDialog>): Promise<void> {
  if (file.name.toLowerCase().endsWith('.apkg')) {
    await handleApkg(file, d);
    return;
  }
  const text = await file.text();
  let result: ParseResult;

  if (file.name.endsWith('.json')) {
    result = parseJSON(text);
  } else if (file.name.endsWith('.tsv') || file.name.endsWith('.txt')) {
    result = parseText(text);
  } else if (file.name.endsWith('.csv')) {
    result = parseText(text); // parseText handles CSV
  } else {
    result = parseText(text);
  }

  importState.fileResult = result;
  void showPreview(d, result.items, result.format);
  updateCommitButton(d);
}

async function showPreview(d: ReturnType<typeof openDialog>, items: StudyItem[], format: string): Promise<void> {
  const previewSection = d.body.querySelector('[data-preview-section]') as HTMLElement;
  const previewBody = d.body.querySelector('[data-preview-body]') as HTMLElement;
  const countEl = d.body.querySelector('[data-preview-count]') as HTMLElement;
  const formatEl = d.body.querySelector('[data-preview-format]') as HTMLElement;

  if (previewSection) previewSection.classList.remove('hidden');
  if (countEl) countEl.textContent = String(items.length);
  if (formatEl) formatEl.textContent = format;

  const info = contentInfo(detectContentType(items));
  previewBody.innerHTML = items.map((item, i) => importPreviewRowHtml(item, i, info)).join('');

  // Attach remove handlers
  previewBody.querySelectorAll<HTMLElement>('[data-action="remove"]').forEach((btn, idx) => {
    btn.addEventListener('click', () => void removePreviewItem(idx, d));
  });

  icons();
  // Hydrate images
  const { media } = await import('../../core/media.js');
  media.hydrate(previewBody);
}

function hidePreview(d: ReturnType<typeof openDialog>): void {
  const previewSection = d.body.querySelector('[data-preview-section]') as HTMLElement;
  if (previewSection) previewSection.classList.add('hidden');
}

async function removePreviewItem(index: number, d: ReturnType<typeof openDialog>): Promise<void> {
  // Remove from the appropriate result
  if (importState.pasteResult) {
    importState.pasteResult.items.splice(index, 1);
    void showPreview(d, importState.pasteResult.items, importState.pasteResult.format);
  } else if (importState.fileResult) {
    importState.fileResult.items.splice(index, 1);
    void showPreview(d, importState.fileResult.items, importState.fileResult.format);
  } else if (importState.aiResult) {
    importState.aiResult.items.splice(index, 1);
    void showPreview(d, importState.aiResult.items, 'AI generated');
  } else if (importState.imageFiles.length) {
    importState.imageFiles.splice(index, 1);
    importState.imageLabels.delete(index);
    // Re-index labels
    const newLabels = new Map<number, string>();
    importState.imageLabels.forEach((v, k) => { newLabels.set(k > index ? k - 1 : k, v); });
    importState.imageLabels = newLabels;
    const items = await Promise.all(importState.imageFiles.map(async (f, i) => {
      const imageId = await media.save(f, f.name);
      return newItem({ prompt: '', answer: importState.imageLabels.get(i) ?? labelFromFilename(f.name), imageId });
    }));
    void showPreview(d, items, 'Images');
  }
  updateCommitButton(d);
}

function updateCommitButton(d: ReturnType<typeof openDialog>): void {
  const commitBtn = d.body.querySelector('[data-commit]') as HTMLButtonElement;
  const commitLabel = d.body.querySelector('[data-commit-label]') as HTMLElement;
  const hasItems = importState.pasteResult?.items.length ?? importState.fileResult?.items.length ?? importState.aiResult?.items.length ?? importState.imageFiles.length ?? 0;
  const hasTarget = importState.targetSetId === 'new' ? importState.targetSetTitle.trim() : importState.targetSetId !== 'new';

  if (commitBtn) commitBtn.disabled = !(hasItems > 0 && hasTarget);
  if (commitLabel) commitLabel.textContent = importState.targetSetId === 'new' ? 'Create Set' : 'Add to Set';
}

async function commitImport(d: ReturnType<typeof openDialog>): Promise<void> {
  const items = importState.pasteResult?.items ?? importState.fileResult?.items ?? importState.aiResult?.items ?? [];
  let imageItems: StudyItem[] = [];

  if (importState.imageFiles.length) {
    imageItems = await Promise.all(importState.imageFiles.map(async (f, i) => {
      const imageId = await media.save(f, f.name);
      return newItem({ prompt: '', answer: importState.imageLabels.get(i) ?? labelFromFilename(f.name), imageId });
    }));
  }

  const allItems = [...items, ...imageItems];
  if (!allItems.length) return;

  let targetSet: StudySet | undefined;

  if (importState.targetSetId === 'new') {
    const title = importState.targetSetTitle.trim() || 'Imported Set';
    const type = (d.body.querySelector('#new-set-type') as HTMLSelectElement)?.value as StudySet['type'] || detectContentType(allItems);
    const subject = (d.body.querySelector('#new-set-subject') as HTMLInputElement)?.value || undefined;

    targetSet = await library.create({
      title,
      type,
      subject,
      items: allItems,
      source: importState.aiResult ? 'ai' : 'import',
    });
    toastSuccess(`Created "${targetSet.title}" with ${allItems.length} items`);
  } else {
    targetSet = await library.get(importState.targetSetId);
    if (targetSet) {
      targetSet = await library.addItems(targetSet.id, allItems);
      toastSuccess(`Added ${allItems.length} items to "${targetSet?.title ?? 'set'}"`);
    }
  }

  if (targetSet) {
    router.navigate('library', { set: targetSet.id });
  }

  d.close();
}

// Need to import router at top level
import { router } from '../../core/router.js';