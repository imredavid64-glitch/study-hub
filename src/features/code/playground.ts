/**
 * Code Playground - free play with HTML/CSS/JS/Canvas tabs.
 * Saved snippets persisted in db 'code' collection.
 */

import { db } from '../../core/db';
import { esc, uid } from '../../core/util';
import { toastSuccess, toastError } from '../../ui/components/Toast';
import { icons, openDialog } from '../../ui/kit';
import { runHTMLCSS, runJS, type RunResult } from './sandbox';
import { buildHighlightedHTML, type LanguageMode, handleTab, handleEnter, handleBracket, handleBackspace, syncScroll } from './editor';

const SNIPPET_PREFIX = 'snippet_';

export interface Snippet {
  id: string;
  name: string;
  html: string;
  css: string;
  js: string;
  canvas: string;
  updatedAt: number;
  activeTab: LanguageMode;
}

async function loadSnippets(): Promise<Snippet[]> {
  try {
    const all = await db.all<Snippet>('code');
    return all
      .filter(s => s.id.startsWith(SNIPPET_PREFIX))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

async function saveSnippet(snippet: Snippet): Promise<void> {
  await db.put('code', snippet.id, snippet);
}

function getDefaultSnippet(): Snippet {
  return {
    id: SNIPPET_PREFIX + uid(),
    name: 'Untitled',
    html: '<!-- HTML -->\n<div class="box">Hello Playground!</div>',
    css: '/* CSS */\n.box { padding: 20px; background: #0f766e; color: white; border-radius: 8px; text-align: center; }',
    js: '// JavaScript\nconsole.log("Playground ready!");',
    canvas: '// Canvas\nnew Circle({ x: 200, y: 150, radius: 50, fill: "teal" });',
    updatedAt: Date.now(),
    activeTab: 'html',
  };
}

function createEditor(root: HTMLElement, mode: LanguageMode, initialCode: string, onChange: (code: string) => void, onRun: () => void): { textarea: HTMLTextAreaElement; highlight: HTMLElement; gutter: HTMLElement; updateHighlight: () => void } {
  const container = document.createElement('div');
  container.className = 'relative flex-1 min-h-0 flex flex-col';

  // Toolbar
  const toolbar = document.createElement('div');
  toolbar.className = 'flex items-center gap-2 px-3 py-2 bg-[var(--color-panel)] border-b border-[var(--color-border)]';
  toolbar.innerHTML = `
    <span class="text-xs text-[var(--color-muted)] font-mono">${mode.toUpperCase()}</span>
    <div class="flex-1"></div>
    <button class="btn-primary btn-sm run-btn" data-lucide="play" title="Run (Ctrl+Enter)"><i data-lucide="play" class="w-4 h-4"></i></button>
  `;

  // Editor area with gutter
  const editorWrap = document.createElement('div');
  editorWrap.className = 'flex-1 flex overflow-hidden relative';

  const gutter = document.createElement('div');
  gutter.className = 'code-gutter bg-[var(--color-panel)] border-r border-[var(--color-border)] select-none px-2 py-2 font-mono text-xs text-[var(--color-muted)] overflow-hidden';
  gutter.style.lineHeight = '1.6';

  const highlight = document.createElement('div');
  highlight.className = 'absolute inset-0 overflow-hidden pointer-events-none font-mono text-sm';
  highlight.style.lineHeight = '1.6';
  highlight.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

  const textarea = document.createElement('textarea');
  textarea.className = 'flex-1 bg-transparent border-none resize-none outline-none font-mono text-sm text-[var(--color-text)] caret-[var(--color-accent)]';
  textarea.style.lineHeight = '1.6';
  textarea.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  textarea.style.fontSize = '13px';
  textarea.style.padding = '8px 12px';
  textarea.style.tabSize = '2';
  textarea.spellcheck = false;
  textarea.value = initialCode;
  textarea.setAttribute('aria-label', `${mode} editor`);
  textarea.setAttribute('data-mode', mode);

  editorWrap.appendChild(gutter);
  editorWrap.appendChild(highlight);
  editorWrap.appendChild(textarea);

  container.appendChild(toolbar);
  container.appendChild(editorWrap);
  root.appendChild(container);

  // Highlight update function
  const updateHighlight = () => {
    const lines = textarea.value.split('\n');
    highlight.innerHTML = buildHighlightedHTML(lines, mode);
    gutter.innerHTML = lines.map((_, i) => `<div>${i + 1}</div>`).join('');
    syncScroll(textarea, gutter);
  };

  // Initial highlight
  updateHighlight();

  // Event listeners
  let composing = false;
  textarea.addEventListener('compositionstart', () => { composing = true; });
  textarea.addEventListener('compositionend', () => { composing = false; updateHighlight(); });

  textarea.addEventListener('input', () => {
    if (!composing) {
      onChange(textarea.value);
      updateHighlight();
    }
  });

  textarea.addEventListener('scroll', () => syncScroll(textarea, gutter));

  textarea.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const result = handleTab({
        value: textarea.value,
        cursorStart: textarea.selectionStart,
        cursorEnd: textarea.selectionEnd,
      }, e.shiftKey);
      textarea.value = result.value;
      textarea.setSelectionRange(result.cursorStart, result.cursorEnd);
      onChange(textarea.value);
      updateHighlight();
    } else if (e.key === 'Enter') {
      const result = handleEnter({
        value: textarea.value,
        cursorStart: textarea.selectionStart,
        cursorEnd: textarea.selectionEnd,
      });
      textarea.value = result.value;
      textarea.setSelectionRange(result.cursorStart, result.cursorEnd);
      onChange(textarea.value);
      updateHighlight();
    } else if (['(', '[', '{', '"', "'", '`'].includes(e.key)) {
      const result = handleBracket({
        value: textarea.value,
        cursorStart: textarea.selectionStart,
        cursorEnd: textarea.selectionEnd,
      }, e.key);
      if (result) {
        e.preventDefault();
        textarea.value = result.value;
        textarea.setSelectionRange(result.cursorStart, result.cursorEnd);
        onChange(textarea.value);
        updateHighlight();
      }
    } else if (e.key === 'Backspace') {
      const result = handleBackspace({
        value: textarea.value,
        cursorStart: textarea.selectionStart,
        cursorEnd: textarea.selectionEnd,
      });
      if (result) {
        e.preventDefault();
        textarea.value = result.value;
        textarea.setSelectionRange(result.cursorStart, result.cursorEnd);
        onChange(textarea.value);
        updateHighlight();
      }
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      onRun();
    }
  });

  toolbar.querySelector('.run-btn')?.addEventListener('click', onRun);

  return { textarea, highlight, gutter, updateHighlight };
}

export function createPlayground(): HTMLElement {
  const root = document.createElement('div');
  root.className = 'h-full flex flex-col';

  // Header
  const header = document.createElement('div');
  header.className = 'flex items-center justify-between p-4 border-b border-[var(--color-border)] bg-[var(--color-panel)]';
  header.innerHTML = `
    <div>
      <h2 class="text-xl font-semibold text-[var(--color-text)]">Code Playground</h2>
      <p class="text-sm text-[var(--color-muted)]">Free-play: HTML, CSS, JS, Canvas. Snippets saved automatically.</p>
    </div>
    <div class="flex items-center gap-2">
      <button id="new-snippet" class="btn-primary btn-sm" data-lucide="plus"><i data-lucide="plus" class="w-4 h-4 mr-1"></i>New</button>
      <button id="load-snippet" class="btn-secondary btn-sm" data-lucide="folder-open"><i data-lucide="folder-open" class="w-4 h-4 mr-1"></i>Load</button>
      <button id="share-snippet" class="btn-secondary btn-sm" data-lucide="share-2"><i data-lucide="share-2" class="w-4 h-4 mr-1"></i>Share</button>
    </div>
  `;

  // Tab bar
  const tabBar = document.createElement('div');
  tabBar.className = 'flex border-b border-[var(--color-border)] bg-[var(--color-panel)] px-2';
  tabBar.setAttribute('role', 'tablist');
  tabBar.innerHTML = `
    <button role="tab" data-tab="html" class="tab-btn px-4 py-2 text-sm font-medium text-[var(--color-text)] border-b-2 border-transparent hover:border-[var(--color-accent)] transition-colors" aria-selected="true">HTML</button>
    <button role="tab" data-tab="css" class="tab-btn px-4 py-2 text-sm font-medium text-[var(--color-muted)] border-b-2 border-transparent hover:border-[var(--color-accent)] transition-colors" aria-selected="false">CSS</button>
    <button role="tab" data-tab="js" class="tab-btn px-4 py-2 text-sm font-medium text-[var(--color-muted)] border-b-2 border-transparent hover:border-[var(--color-accent)] transition-colors" aria-selected="false">JavaScript</button>
    <button role="tab" data-tab="canvas" class="tab-btn px-4 py-2 text-sm font-medium text-[var(--color-muted)] border-b-2 border-transparent hover:border-[var(--color-accent)] transition-colors" aria-selected="false">Canvas</button>
  `;

  // Editor container
  const editorContainer = document.createElement('div');
  editorContainer.className = 'flex-1 flex overflow-hidden';
  editorContainer.id = 'playground-editors';

  // Output panel
  const outputPanel = document.createElement('div');
  outputPanel.className = 'border-t border-[var(--color-border)] bg-[var(--color-panel)] min-h-[200px] max-h-[400px]';
  outputPanel.innerHTML = `
    <div class="flex items-center justify-between p-3 border-b border-[var(--color-border)]">
      <span class="font-medium text-[var(--color-text)]">Output</span>
      <div class="flex items-center gap-2">
        <span class="text-xs text-[var(--color-muted)]" id="output-status">Ready</span>
        <button id="clear-output" class="btn-ghost btn-sm" data-lucide="x-circle"><i data-lucide="x-circle" class="w-4 h-4"></i></button>
      </div>
    </div>
    <div id="output-content" class="flex-1 overflow-auto p-3 font-mono text-sm text-[var(--color-text)]"></div>
  `;

  root.appendChild(header);
  root.appendChild(tabBar);
  root.appendChild(editorContainer);
  root.appendChild(outputPanel);

  // State
  let currentSnippet = getDefaultSnippet();
  let editors: Record<LanguageMode, ReturnType<typeof createEditor>> = {} as any;
  let activeTab: LanguageMode = 'html';
  let isRunning = false;

  const outputContent = outputPanel.querySelector('#output-content') as HTMLElement;
  const outputStatus = outputPanel.querySelector('#output-status') as HTMLElement;

  // Initialize editors for each tab
  function initEditors() {
    editorContainer.innerHTML = '';
    const modes: LanguageMode[] = ['html', 'css', 'js', 'canvas'];

    for (const mode of modes) {
      const editorRoot = document.createElement('div');
      editorRoot.className = mode === activeTab ? 'flex-1 flex' : 'hidden flex-1 flex';
      editorRoot.id = `editor-${mode}`;
      editorContainer.appendChild(editorRoot);

      const initialCode = currentSnippet[mode] || '';
      editors[mode] = createEditor(editorRoot, mode, initialCode,
        (code) => { currentSnippet[mode] = code; },
        () => runCurrentTab()
      );
    }
  }

  function switchTab(tab: LanguageMode) {
    activeTab = tab;
    currentSnippet.activeTab = tab;

    // Update tab buttons
    tabBar.querySelectorAll<HTMLElement>('.tab-btn').forEach(btn => {
      const isActive = btn.dataset.tab === tab;
      btn.classList.toggle('text-[var(--color-text)]', isActive);
      btn.classList.toggle('text-[var(--color-muted)]', !isActive);
      btn.classList.toggle('border-[var(--color-accent)]', isActive);
      btn.setAttribute('aria-selected', String(isActive));
    });

    // Show/hide editors
    for (const mode of ['html', 'css', 'js', 'canvas'] as LanguageMode[]) {
      const editorEl = document.getElementById(`editor-${mode}`)!;
      editorEl.classList.toggle('hidden', mode !== tab);
      editorEl.classList.toggle('flex', mode === tab);
    }

    // Focus the active textarea
    setTimeout(() => editors[tab]?.textarea?.focus(), 0);
  }

  async function runCurrentTab() {
    if (isRunning) return;
    isRunning = true;
    outputStatus.textContent = 'Running...';
    outputContent.innerHTML = '<span class="text-[var(--color-muted)]">Executing...</span>';

    const html = currentSnippet.html || '';
    const css = currentSnippet.css || '';
    const js = currentSnippet.js || '';
    const canvas = currentSnippet.canvas || '';

    try {
      let result: RunResult;
      if (activeTab === 'html' || activeTab === 'css') {
        result = await runHTMLCSS(html, css, js);
      } else {
        result = await runJS(activeTab === 'canvas' ? canvas : js, activeTab === 'canvas');
      }

      renderOutput(result);
      outputStatus.textContent = result.error ? 'Error' : 'Done';
    } catch (err) {
      outputContent.innerHTML = `<span class="text-red-500">Error: ${err instanceof Error ? err.message : String(err)}</span>`;
      outputStatus.textContent = 'Error';
    } finally {
      isRunning = false;
    }
  }

  function renderOutput(result: RunResult) {
    let html = '';

    if (result.error) {
      html += `<div class="text-red-500 mb-2">✗ ${esc(result.error.message)}`;
      if (result.error.line) html += ` (line ${result.error.line})`;
      html += `</div>`;
      if (result.error.stack) {
        html += `<details class="mt-2"><summary class="text-xs text-[var(--color-muted)] cursor-pointer">Stack trace</summary><pre class="text-xs mt-1 whitespace-pre-wrap">${esc(result.error.stack)}</pre></details>`;
      }
    }

    if (result.console && result.console.length > 0) {
      html += '<div class="mt-2"><span class="font-medium">Console:</span>';
      for (const msg of result.console) {
        const color = msg.type === 'error' ? 'text-red-500' : msg.type === 'warn' ? 'text-amber-500' : 'text-[var(--color-text)]';
        const args = msg.args.map(a => typeof a === 'object' ? JSON.stringify(a, null, 2) : String(a)).join(' ');
        html += `<div class="${color} font-mono text-xs mt-1">[${msg.type}] ${esc(args)}</div>`;
      }
      html += '</div>';
    }

    if (result.tests && result.tests.length > 0) {
      html += '<div class="mt-2"><span class="font-medium">Tests:</span>';
      for (const test of result.tests) {
        const color = test.passed ? 'text-emerald-500' : 'text-red-500';
        const icon = test.passed ? '✓' : '✗';
        html += `<div class="${color} font-mono text-xs mt-1">${icon} ${esc(test.name)}`;
        if (!test.passed && test.message) html += ` - ${esc(test.message)}`;
        html += `</div>`;
      }
      html += '</div>';
    }

    if (result.shapes && result.shapes.length > 0) {
      html += '<div class="mt-2"><span class="font-medium">Shapes:</span>';
      for (const shape of result.shapes) {
        html += `<div class="text-xs text-[var(--color-muted)] font-mono mt-1">${esc(JSON.stringify(shape))}</div>`;
      }
      html += '</div>';
    }

    if (!result.error && (!result.console?.length || !result.tests?.length)) {
      html = '<span class="text-[var(--color-muted)]">No output. Add console.log or tests.</span>';
    }

    outputContent.innerHTML = html;
  }

  function clearOutput() {
    outputContent.innerHTML = '<span class="text-[var(--color-muted)]">Output cleared.</span>';
    outputStatus.textContent = 'Ready';
  }

  async function saveCurrentSnippet() {
    currentSnippet.updatedAt = Date.now();
    await saveSnippet(currentSnippet);
    toastSuccess(`Saved "${currentSnippet.name}"`);
  }

  async function newSnippet() {
    await saveCurrentSnippet();
    currentSnippet = getDefaultSnippet();
    initEditors();
    switchTab('html');
    toastSuccess('New snippet created');
  }

  async function loadSnippetDialog() {
    const snippets = await loadSnippets();
    const dialog = openDialog('Load Snippet', { wide: true });
    if (!snippets.length) {
      dialog.body.innerHTML = '<p class="text-[var(--color-muted)] text-center py-8">No saved snippets yet.</p>';
      return;
    }
    dialog.body.innerHTML = `
      <div class="space-y-2 max-h-96 overflow-auto">
        ${snippets.map(s => `
          <button class="snippet-item w-full text-left p-3 rounded-lg border border-[var(--color-border)] hover:bg-[var(--color-card)] transition-colors flex items-center justify-between" data-id="${s.id}">
            <div>
              <div class="font-medium text-[var(--color-text)]">${esc(s.name)}</div>
              <div class="text-xs text-[var(--color-muted)]">${new Date(s.updatedAt).toLocaleString()} · ${s.activeTab.toUpperCase()}</div>
            </div>
            <i data-lucide="chevron-right" class="w-4 h-4 text-[var(--color-muted)]"></i>
          </button>
        `).join('')}
      </div>
    `;
    icons();

    dialog.body.querySelectorAll<HTMLElement>('.snippet-item').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.id!;
        const snippet = snippets.find(s => s.id === id);
        if (snippet) {
          currentSnippet = { ...snippet };
          initEditors();
          switchTab(currentSnippet.activeTab);
          dialog.close();
          toastSuccess(`Loaded "${snippet.name}"`);
        }
      });
    });
  }

  function shareSnippet() {
    const shareData = {
      name: currentSnippet.name,
      html: currentSnippet.html,
      css: currentSnippet.css,
      js: currentSnippet.js,
      canvas: currentSnippet.canvas,
    };
    const encoded = btoa(JSON.stringify(shareData));
    const url = `${window.location.origin}${window.location.pathname}#/code?share=${encoded}`;

    navigator.clipboard.writeText(url).then(() => {
      toastSuccess('Share link copied to clipboard!');
    }).catch(() => {
      // Fallback: show dialog with link
      const dialog = openDialog('Share Snippet');
      dialog.body.innerHTML = `
        <p class="text-sm text-[var(--color-muted)] mb-4">Copy this link to share your snippet:</p>
        <input type="text" value="${esc(url)}" class="w-full px-3 py-2 border border-[var(--color-border)] rounded-lg bg-[var(--color-panel)] text-sm text-[var(--color-text)]" readonly onclick="this.select()">
      `;
    });
  }

  // Rename snippet dialog
  async function renameSnippet() {
    const dialog = openDialog('Rename Snippet');
    dialog.body.innerHTML = `
      <input type="text" id="rename-input" value="${esc(currentSnippet.name)}" class="w-full px-3 py-2 border border-[var(--color-border)] rounded-lg bg-[var(--color-panel)] text-[var(--color-text)] mb-4" autofocus>
      <div class="flex justify-end gap-2">
        <button class="btn-secondary" data-cancel>Cancel</button>
        <button class="btn-primary" data-save>Save</button>
      </div>
    `;
    const input = dialog.body.querySelector('#rename-input') as HTMLInputElement;
    dialog.body.querySelector('[data-cancel]')?.addEventListener('click', () => dialog.close());
    dialog.body.querySelector('[data-save]')?.addEventListener('click', () => {
      currentSnippet.name = input.value.trim() || 'Untitled';
      saveCurrentSnippet();
      dialog.close();
    });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { dialog.body.querySelector<HTMLElement>('[data-save]')?.click(); } });
  }

  // Auto-save on blur/interval
  let autoSaveTimer: number | null = null;
  function scheduleAutoSave() {
    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    autoSaveTimer = window.setTimeout(saveCurrentSnippet, 2000);
  }

  // Event listeners
  tabBar.querySelectorAll<HTMLElement>('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab as LanguageMode));
  });

  header.querySelector('#new-snippet')?.addEventListener('click', newSnippet);
  header.querySelector('#load-snippet')?.addEventListener('click', loadSnippetDialog);
  header.querySelector('#share-snippet')?.addEventListener('click', shareSnippet);
  outputPanel.querySelector('#clear-output')?.addEventListener('click', clearOutput);

  // Double-click tab to rename
  tabBar.addEventListener('dblclick', (e) => {
    const tabBtn = (e.target as HTMLElement).closest('.tab-btn');
    if (tabBtn) renameSnippet();
  });

  // Listen for changes to schedule auto-save
  Object.values(editors).forEach(ed => {
    ed.textarea.addEventListener('input', scheduleAutoSave);
  });

  // Initialize
  initEditors();
  switchTab(currentSnippet.activeTab);

  // Check for shared snippet in URL
  const params = new URLSearchParams(window.location.search);
  const shareParam = params.get('share');
  if (shareParam) {
    try {
      const shared = JSON.parse(atob(shareParam));
      currentSnippet = { ...getDefaultSnippet(), ...shared, id: SNIPPET_PREFIX + uid(), updatedAt: Date.now() };
      initEditors();
      switchTab(currentSnippet.activeTab);
      toastSuccess('Shared snippet loaded!');
    } catch {
      toastError('Invalid share link');
    }
  }

  return root;
}