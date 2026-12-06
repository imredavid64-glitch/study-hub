/**
 * Block editor DOM rendering and interactions for Pages.
 * Depends on pages-blocks.ts for the pure model.
 */

import { html, icons, openDialog, confirmDialog, toast, toastSuccess } from '../../ui/kit.js';
import { blobImg } from '../../core/media.js';
import { media } from '../../core/media.js';
import { esc, uid, debounce } from '../../core/util.js';
import { library, newItem } from '../../core/library.js';
import { db } from '../../core/db.js';
import { router } from '../../core/router.js';
import { progress } from '../../core/progress.js';
import {
  Block,
  BlockType,
  TextBlock,
  ListBlock,
  ToggleBlock,
  CodeBlock,
  ImageBlock,
  TableBlock,
  PageLinkBlock,
  DatabaseBlock,
  InlineRun,
  linkRun,
  textRun,
  PageDoc,
  createParagraph,
  createHeading,
  createBulletList,
  createNumberedList,
  createTodo,
  createToggle,
  createQuote,
  createCallout,
  createCode,
  createDivider,
  createImage,
  createTable,
  createPageLink,
  createDatabase,
  parseInlineRuns,
  serializeInlineRuns,
  splitTextBlock,
  mergeTextBlocks,
  insertBlockAfter,
  deleteBlock,
  moveBlock,
  indentBlock,
  outdentBlock,
  moveBlockAfter,
  replaceBlock,
  buildBlockMap,
  getRootBlocks,
  findParentWithMap,
  findBlockById,
  normalizePage,
  cloneBlocksWithNewIds,
  blocksToMarkdown,
  markdownToBlocks,
  countWords,
  SLASH_COMMANDS,
  PAGE_TEMPLATES,
} from './pages-blocks.js';

// ============================================================
// EDITOR STATE
// ============================================================

interface EditorState {
  page: PageDoc | null;
  selectedBlockId: string | null;
  editingBlockId: string | null;
  cursorOffset: number;
  slashMenuOpen: boolean;
  slashMenuIndex: number;
  slashSearch: string;
  pageLinkSearch: string;
  pageLinkResults: PageDoc[];
  dragSourceId: string | null;
  wordCount: number;
  saveTimer: number | null;
}

let editorState: EditorState = {
  page: null,
  selectedBlockId: null,
  editingBlockId: null,
  cursorOffset: 0,
  slashMenuOpen: false,
  slashMenuIndex: 0,
  slashSearch: '',
  pageLinkSearch: '',
  pageLinkResults: [],
  dragSourceId: null,
  wordCount: 0,
  saveTimer: null,
};

// ============================================================
// RENDER BLOCK TO HTML
// ============================================================

/**
 * Render a block followed by its children. Children are looked up in `map` (the
 * page's flat id -> block map) and rendered inside the parent's wrapper, so each
 * nesting level is indented by the wrapper's own padding.
 */
function renderBlock(block: Block, map: Map<string, Block>): string {
  const isEditing = editorState.editingBlockId === block.id;
  const selected = editorState.selectedBlockId === block.id ? 'ring-2 ring-[var(--color-accent)]' : '';
  const editing = isEditing ? 'bg-[var(--color-accent-soft)]' : '';
  const dragHandle = `<button type="button" class="drag-handle absolute left-[-36px] top-1/2 -translate-y-1/2 p-1 text-[var(--color-muted)] hover:text-[var(--color-accent)] transition-colors" data-drag-handle="${esc(block.id)}" aria-label="Drag to reorder"><i data-lucide="grip-vertical" class="w-4 h-4"></i></button>`;

  const blockContent = renderBlockContent(block, isEditing);

  const childBlocks = block.children
    .map(id => map.get(id))
    .filter((b): b is Block => b !== undefined);
  // A closed toggle hides its children.
  const showChildren = childBlocks.length > 0 && (block.type !== 'toggle' || block.open);
  const childrenHtml = showChildren
    ? `<div class="block-children mt-1 space-y-1 ${block.type === 'toggle' ? 'border-l border-[var(--color-border)] ml-3' : ''}" data-children-of="${esc(block.id)}">${childBlocks.map(c => renderBlock(c, map)).join('')}</div>`
    : '';

  return `
    <div class="block relative pl-8" data-block-id="${esc(block.id)}" draggable="true">
      ${dragHandle}
      <div class="block-content flex items-start gap-2 ${selected} ${editing} rounded px-2 py-1 transition-colors" data-block-content="${esc(block.id)}">
        ${blockContent}
      </div>
      ${childrenHtml}
    </div>
  `;
}

function renderBlockContent(block: Block, isEditing: boolean): string {
  switch (block.type) {
    case 'paragraph':
      return renderTextBlock(block as TextBlock, 'p', isEditing);
    case 'heading1':
      return renderTextBlock(block as TextBlock, 'h1', isEditing);
    case 'heading2':
      return renderTextBlock(block as TextBlock, 'h2', isEditing);
    case 'heading3':
      return renderTextBlock(block as TextBlock, 'h3', isEditing);
    case 'quote':
      return renderTextBlock(block as TextBlock, 'blockquote', isEditing);
    case 'callout':
      return renderTextBlock(block as TextBlock, 'div', isEditing, 'callout');
    case 'bulletList':
    case 'numberedList':
    case 'todo':
      return renderListBlock(block as ListBlock, isEditing);
    case 'toggle':
      return renderToggleBlock(block as ToggleBlock, isEditing);
    case 'code':
      return renderCodeBlock(block as CodeBlock, isEditing);
    case 'divider':
      return `<hr class="w-full border-[var(--color-border)] my-2" />`;
    case 'image':
      return renderImageBlock(block as ImageBlock);
    case 'table':
      return renderTableBlock(block as TableBlock, isEditing);
    case 'pageLink':
      return renderPageLinkBlock(block as PageLinkBlock);
    case 'database':
      return renderDatabaseBlock(block as DatabaseBlock);
  }
}

function renderTextBlock(block: TextBlock, tag: string, isEditing: boolean, extraClass = ''): string {
  const runsHtml = block.runs.map(renderInlineRun).join('');
  const className = tag === 'blockquote' ? 'border-l-2 border-[var(--color-accent)] pl-3 italic text-[var(--color-muted)]' :
                   tag === 'div' ? 'bg-[var(--color-accent-soft)] border-l-4 border-[var(--color-accent)] p-3 rounded-r' :
                   tag === 'h1' ? 'text-2xl font-bold' :
                   tag === 'h2' ? 'text-xl font-semibold' :
                   tag === 'h3' ? 'text-lg font-medium' : '';

  if (isEditing && editorState.editingBlockId === block.id) {
    return `<${tag} class="${className} ${extraClass} min-h-[1.5em] outline-none" contenteditable="true" data-editable="${esc(block.id)}" role="textbox" aria-multiline="true">${runsHtml}<span data-cursor="true" class="inline-block w-px h-4 bg-[var(--color-accent)] animate-pulse"></span></${tag}>`;
  }
  return `<${tag} class="${className} ${extraClass}">${runsHtml || '<span class="text-[var(--color-muted)] italic">Empty</span>'}</${tag}>`;
}

function renderListBlock(block: ListBlock, isEditing: boolean): string {
  const prefix = block.type === 'numberedList' ? '1.' : block.type === 'todo'
    ? `<input type="checkbox" ${block.checked ? 'checked' : ''} class="w-4 h-4 accent-[var(--color-accent)]" data-toggle-todo="${esc(block.id)}" />`
    : '•';
  const runsHtml = block.runs.map(renderInlineRun).join('');

  if (isEditing && editorState.editingBlockId === block.id) {
    return `<div class="flex items-start gap-2"><span class="text-[var(--color-muted)] shrink-0">${prefix}</span><p class="flex-1 min-h-[1.5em] outline-none" contenteditable="true" data-editable="${esc(block.id)}" role="textbox">${runsHtml}<span data-cursor="true" class="inline-block w-px h-4 bg-[var(--color-accent)] animate-pulse"></span></p></div>`;
  }
  return `<div class="flex items-start gap-2"><span class="text-[var(--color-muted)] shrink-0">${prefix}</span><p class="flex-1">${runsHtml || '<span class="text-[var(--color-muted)] italic">Empty</span>'}</p></div>`;
}

function renderToggleBlock(block: ToggleBlock, isEditing: boolean): string {
  const runsHtml = block.runs.map(renderInlineRun).join('');
  const chevron = block.open ? 'chevron-down' : 'chevron-right';

  if (isEditing && editorState.editingBlockId === block.id) {
    return `<div class="flex items-center gap-2"><button type="button" class="p-1 text-[var(--color-muted)] hover:text-[var(--color-accent)]" data-toggle-open="${esc(block.id)}"><i data-lucide="${chevron}" class="w-4 h-4"></i></button><p class="flex-1 min-h-[1.5em] outline-none" contenteditable="true" data-editable="${esc(block.id)}" role="textbox">${runsHtml}<span data-cursor="true" class="inline-block w-px h-4 bg-[var(--color-accent)] animate-pulse"></span></p></div>`;
  }
  return `<div class="flex items-center gap-2"><button type="button" class="p-1 text-[var(--color-muted)] hover:text-[var(--color-accent)]" data-toggle-open="${esc(block.id)}"><i data-lucide="${chevron}" class="w-4 h-4"></i></button><p class="flex-1">${runsHtml || '<span class="text-[var(--color-muted)] italic">Empty</span>'}</p></div>`;
}

function renderCodeBlock(block: CodeBlock, isEditing: boolean): string {
  const lang = block.language || 'plaintext';

  if (isEditing && editorState.editingBlockId === block.id) {
    return `<div class="relative"><select class="code-lang-select absolute right-2 top-2 px-2 py-1 text-xs bg-[var(--color-panel)] border border-[var(--color-border)] rounded" data-code-lang="${esc(block.id)}">${renderLanguageOptions(lang)}</select><pre class="p-3 bg-[var(--color-panel)] border border-[var(--color-border)] rounded overflow-x-auto"><code class="language-${esc(lang)}" contenteditable="true" spellcheck="false" data-editable="${esc(block.id)}" role="textbox">${esc(block.text)}<span data-cursor="true" class="inline-block w-px h-4 bg-[var(--color-accent)] animate-pulse"></span></code></pre></div>`;
  }
  return `<pre class="p-3 bg-[var(--color-panel)] border border-[var(--color-border)] rounded overflow-x-auto"><code class="language-${esc(lang)}">${esc(block.text) || '<span class="text-[var(--color-muted)] italic">Empty</span>'}</code></pre>`;
}

function renderLanguageOptions(selected: string): string {
  const langs = ['plaintext', 'javascript', 'typescript', 'python', 'rust', 'go', 'java', 'cpp', 'c', 'html', 'css', 'json', 'sql', 'bash', 'markdown'];
  return langs.map(l => `<option value="${esc(l)}" ${l === selected ? 'selected' : ''}>${esc(l)}</option>`).join('');
}

function renderImageBlock(block: ImageBlock): string {
  const imgHtml = block.blobId ? blobImg(block.blobId, 'max-w-full h-auto rounded', esc(block.alt)) :
    `<div class="w-full aspect-video bg-[var(--color-border)] rounded flex items-center justify-center text-[var(--color-muted)]"><i data-lucide="image" class="w-8 h-8"></i></div>`;
  const caption = block.caption ? `<p class="text-xs text-[var(--color-muted)] text-center mt-1">${esc(block.caption)}</p>` : '';
  return `<figure class="my-2">${imgHtml}${caption}</figure>`;
}

function renderTableBlock(block: TableBlock, isEditing: boolean): string {
  let html = '<div class="overflow-x-auto my-2"><table class="w-full border-collapse text-sm">';
  if (block.headerRow && block.rows.length > 0) {
    html += '<thead><tr>';
    for (const cell of block.rows[0]) {
      html += `<th class="border border-[var(--color-border)] p-2 bg-[var(--color-panel)] font-medium text-left">${esc(cell)}</th>`;
    }
    html += '</tr></thead>';
  }
  html += '<tbody>';
  const startRow = block.headerRow ? 1 : 0;
  for (let r = startRow; r < block.rows.length; r++) {
    html += '<tr>';
    for (let c = 0; c < block.rows[r].length; c++) {
      const cell = block.rows[r][c];
      if (isEditing && editorState.editingBlockId === block.id) {
        html += `<td class="border border-[var(--color-border)] p-2"><input type="text" value="${esc(cell)}" class="w-full px-1 py-0.5 bg-transparent border-none outline-none text-[var(--color-text)]" data-table-cell="${esc(block.id)}-${r}-${c}" /></td>`;
      } else {
        html += `<td class="border border-[var(--color-border)] p-2">${esc(cell) || '<span class="text-[var(--color-muted)]">—</span>'}</td>`;
      }
    }
    html += '</tr>';
  }
  html += '</tbody></table></div>';
  if (isEditing && editorState.editingBlockId === block.id) {
    html += `<div class="flex gap-2 mt-1"><button class="btn-sm btn-secondary" data-table-add-row="${esc(block.id)}"><i data-lucide="plus" class="w-3 h-3"></i> Row</button><button class="btn-sm btn-secondary" data-table-add-col="${esc(block.id)}"><i data-lucide="plus" class="w-3 h-3"></i> Col</button></div>`;
  }
  return html;
}

function renderPageLinkBlock(block: PageLinkBlock): string {
  return `<a href="#/workspace?view=pages&page=${esc(block.pageId)}" class="inline-flex items-center gap-1 text-[var(--color-accent)] hover:underline"><i data-lucide="file-text" class="w-3 h-3"></i>${esc(block.title)}</a>`;
}

function renderDatabaseBlock(block: DatabaseBlock): string {
  return `<div class="p-3 border border-[var(--color-border)] rounded bg-[var(--color-panel)]"><div class="flex items-center justify-between mb-2"><span class="font-medium">Database View (${block.view})</span><select class="text-sm px-2 py-1 bg-[var(--color-card)] border border-[var(--color-border)] rounded" data-db-view="${esc(block.id)}"><option value="table" ${block.view === 'table' ? 'selected' : ''}>Table</option><option value="board" ${block.view === 'board' ? 'selected' : ''}>Board</option></select></div><p class="text-sm text-[var(--color-muted)]">Task database with status, due dates, tags. Connects to your study tasks.</p></div>`;
}

function renderInlineRun(run: InlineRun): string {
  switch (run.type) {
    case 'bold': return `<strong>${esc(run.text)}</strong>`;
    case 'italic': return `<em>${esc(run.text)}</em>`;
    case 'code': return `<code class="px-1 py-0.5 bg-[var(--color-panel)] rounded text-sm font-mono">${esc(run.text)}</code>`;
    case 'link': return `<a href="${esc(run.url || '#')}" class="text-[var(--color-accent)] underline">${esc(run.text)}</a>`;
    default: return esc(run.text) || '<span data-placeholder="true" class="text-[var(--color-muted)]">​</span>';
  }
}

// ============================================================
// FULL PAGE RENDER
// ============================================================

function renderPageBlocks(blocks: Block[]): string {
  const map = buildBlockMap(blocks);
  return getRootBlocks(blocks).map(b => renderBlock(b, map)).join('');
}

// ============================================================
// SLASH MENU
// ============================================================

function filterSlashCommands(search: string): typeof SLASH_COMMANDS {
  const q = search.toLowerCase();
  return SLASH_COMMANDS.filter(cmd =>
    cmd.label.toLowerCase().includes(q) ||
    (cmd.shortcut ?? '').toLowerCase().includes(q) ||
    cmd.id.toLowerCase().includes(q)
  );
}

// ============================================================
// PAGE LINK MENTIONS
// ============================================================

async function searchPages(query: string): Promise<PageDoc[]> {
  const all = await db.all<PageDoc>('workspace');
  const pages = all.filter(d => d.id.startsWith('page:'));
  const q = query.toLowerCase();
  return pages.filter(p => p.title.toLowerCase().includes(q)).slice(0, 10);
}

// ============================================================
// PAGES VIEW - MAIN COMPONENT
// ============================================================

let sidebarEl: HTMLElement | null = null;
let editorEl: HTMLElement | null = null;
let saveDebounced: (() => void) | null = null;

export async function pagesView(): Promise<HTMLElement> {
  const root = html(`
    <div class="pages-view h-full flex overflow-hidden">
      <!-- Sidebar -->
      <aside id="pages-sidebar" class="w-72 flex-shrink-0 border-r border-[var(--color-border)] bg-[var(--color-panel)] flex flex-col overflow-hidden">
        <div class="p-3 border-b border-[var(--color-border)] flex items-center justify-between">
          <h2 class="font-semibold text-[var(--color-text)]">Pages</h2>
          <button id="new-page-btn" class="btn-ghost btn-sm p-2" aria-label="New page"><i data-lucide="plus" class="w-4 h-4"></i></button>
        </div>
        <div class="p-2 border-b border-[var(--color-border)]">
          <input type="text" id="page-search" placeholder="Search pages..." class="w-full px-3 py-1.5 text-sm bg-[var(--color-card)] border border-[var(--color-border)] rounded-lg placeholder-[var(--color-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]" aria-label="Search pages" />
        </div>
        <div id="pages-tree" class="flex-1 overflow-y-auto p-2" role="tree" aria-label="Page tree"></div>
        <div class="p-2 border-t border-[var(--color-border)]">
          <button id="templates-btn" class="btn-secondary w-full justify-start gap-2"><i data-lucide="layout-template" class="w-4 h-4"></i>Templates</button>
        </div>
      </aside>

      <!-- Editor -->
      <main id="pages-editor" class="flex-1 flex flex-col overflow-hidden min-w-0">
        <div id="editor-toolbar" class="p-2 border-b border-[var(--color-border)] bg-[var(--color-panel)] flex flex-wrap items-center gap-1.5" role="toolbar" aria-label="Block formatting"></div>
        <div id="editor-content" class="flex-1 overflow-y-auto p-6" role="main" aria-label="Page content"></div>
        <div id="editor-status" class="p-2 border-t border-[var(--color-border)] bg-[var(--color-panel)] flex items-center justify-between text-xs text-[var(--color-muted)]">
          <span id="word-count">0 words</span>
          <span id="save-status">Saved</span>
        </div>
      </main>
    </div>
  `);

  sidebarEl = root.querySelector('#pages-sidebar')!;
  editorEl = root.querySelector('#pages-editor')!;

  // Initialize
  await loadPages();
  setupToolbar();
  setupEventListeners(root);

  // Check for URL param
  const params = router.getCurrentParams();
  if (params.page) {
    await openPage(params.page);
  } else {
    // Load last page or create new
    const lastPageId = progress.moduleGet('workspace_last_page', null) as string | null;
    if (lastPageId) {
      await openPage(lastPageId);
    } else {
      await createNewPage();
    }
  }

  icons();
  return root;
}

// ============================================================
// PAGE TREE (SIDEBAR)
// ============================================================

let allPages: PageDoc[] = [];

async function loadPages(): Promise<void> {
  const all = await db.all<PageDoc>('workspace');
  // Normalise on load so pages saved by older versions (where nested blocks could be lost
  // or dangle) always open as a valid flat block list.
  allPages = all.filter(d => d.id.startsWith('page:')).map(normalizePage);
  renderPageTree();
}

function renderPageTree(): void {
  if (!sidebarEl) return;
  const treeEl = sidebarEl.querySelector('#pages-tree')!;
  const search = (sidebarEl.querySelector('#page-search') as HTMLInputElement)?.value.toLowerCase() || '';

  // Build tree
  const rootPages = allPages.filter(p => !p.parentId).sort((a, b) => a.order - b.order);

  function renderPageItem(page: PageDoc, depth = 0): string {
    const matches = !search || page.title.toLowerCase().includes(search);
    const isActive = editorState.page?.id === page.id;
    const hasChildren = allPages.some(p => p.parentId === page.id);
    const children = allPages.filter(p => p.parentId === page.id).sort((a, b) => a.order - b.order);

    let html = '';
    if (matches || children.some(c => c.title.toLowerCase().includes(search))) {
      html += `
        <div class="page-item ${isActive ? 'bg-[var(--color-accent-soft)]' : ''}" data-page-id="${esc(page.id)}" style="padding-left: ${8 + depth * 16}px" role="treeitem" aria-expanded="${hasChildren}" aria-selected="${isActive}">
          <div class="flex items-center gap-2 h-7 px-1.5 rounded hover:bg-[var(--color-card)] cursor-pointer" data-page-action="select">
            ${page.isFavorite ? '<i data-lucide="star" class="w-4 h-4 text-yellow-500 shrink-0"></i>' : '<span class="w-4"></span>'}
            <span class="text-lg shrink-0">${esc(page.emoji)}</span>
            <span class="flex-1 truncate font-medium ${isActive ? 'text-[var(--color-accent)]' : 'text-[var(--color-text)]'}">${esc(page.title)}</span>
            <button type="button" class="p-1 text-[var(--color-muted)] hover:text-[var(--color-text)] opacity-0 group-hover:opacity-100" data-page-action="menu" aria-label="Page options"><i data-lucide="more-horizontal" class="w-3 h-3"></i></button>
          </div>
          ${hasChildren ? renderPageChildren(children, depth + 1) : ''}
        </div>
      `;
    }
    return html;
  }

  function renderPageChildren(pages: PageDoc[], depth: number): string {
    return `<div class="page-children" role="group">${pages.map(p => renderPageItem(p, depth)).join('')}</div>`;
  }

  treeEl.innerHTML = rootPages.map(p => renderPageItem(p)).join('') ||
    '<div class="text-center py-8 text-[var(--color-muted)] text-sm">No pages yet. Click + to create one.</div>';

  icons();
}

async function openPage(pageId: string): Promise<void> {
  // Prefer the already-normalised in-memory page so the sidebar list and the editor share one object.
  let page = allPages.find(p => p.id === pageId);
  if (!page) {
    const stored = await db.get<PageDoc>('workspace', pageId);
    if (!stored) {
      await createNewPage();
      return;
    }
    page = normalizePage(stored);
    allPages.push(page);
  }
  if (!page.blocks.length) page.blocks = [createParagraph()];
  editorState.page = page;
  editorState.selectedBlockId = page.blocks[0]?.id || null;
  editorState.editingBlockId = null;
  progress.moduleSet('workspace_last_page', pageId);

  renderEditor();
  renderPageTree();
  updateWordCount();
}

async function createNewPage(parentId: string | null = null): Promise<PageDoc> {
  const page: PageDoc = {
    id: `page:${uid()}`,
    title: 'Untitled',
    emoji: '📄',
    parentId,
    order: allPages.filter(p => p.parentId === parentId).length,
    isFavorite: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    blocks: [createParagraph()],
  };

  await db.put('workspace', page.id, page);
  allPages.push(page);
  await openPage(page.id);
  renderPageTree();
  return page;
}

async function deletePage(pageId: string): Promise<void> {
  const confirmed = await confirmDialog('Delete this page and all its sub-pages?');
  if (!confirmed) return;

  // Delete page and all descendants
  const toDelete = [pageId];
  for (const id of toDelete) {
    const children = allPages.filter(p => p.parentId === id).map(p => p.id);
    toDelete.push(...children);
  }
  for (const id of toDelete) {
    await db.delete('workspace', id);
    allPages = allPages.filter(p => p.id !== id);
  }

  if (editorState.page?.id === pageId) {
    const next = allPages[0];
    if (next) await openPage(next.id);
    else editorState.page = null;
  }
  renderPageTree();
  renderEditor();
  toastSuccess('Page deleted');
}

async function duplicatePage(pageId: string): Promise<void> {
  const page = allPages.find(p => p.id === pageId);
  if (!page) return;

  const copy: PageDoc = {
    ...page,
    id: `page:${uid()}`,
    title: `${page.title} (copy)`,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    blocks: cloneBlocksWithNewIds(page.blocks),
  };

  await db.put('workspace', copy.id, copy);
  allPages.push(copy);
  renderPageTree();
  toastSuccess('Page duplicated');
}

// ============================================================
// EDITOR RENDERING
// ============================================================

function renderEditor(): void {
  if (!editorEl || !editorState.page) return;

  const contentEl = editorEl.querySelector<HTMLElement>('#editor-content')!;
  contentEl.innerHTML = renderPageBlocks(editorState.page.blocks);

  // Add event listeners to blocks
  setupBlockListeners(contentEl);
  icons();
}

function setupToolbar(): void {
  if (!editorEl) return;
  const toolbarEl = editorEl.querySelector('#editor-toolbar')!;

  const tools = [
    { id: 'bold', icon: 'bold', label: 'Bold (Ctrl+B)', shortcut: 'mod+b' },
    { id: 'italic', icon: 'italic', label: 'Italic (Ctrl+I)', shortcut: 'mod+i' },
    { id: 'code', icon: 'code', label: 'Inline Code (Ctrl+E)', shortcut: 'mod+e' },
    { id: 'link', icon: 'link', label: 'Link (Ctrl+K)', shortcut: 'mod+k' },
    { type: 'separator' },
    { id: 'h1', icon: 'heading-1', label: 'Heading 1' },
    { id: 'h2', icon: 'heading-2', label: 'Heading 2' },
    { id: 'h3', icon: 'heading-3', label: 'Heading 3' },
    { type: 'separator' },
    { id: 'bullet', icon: 'list', label: 'Bullet List' },
    { id: 'numbered', icon: 'list-ordered', label: 'Numbered List' },
    { id: 'todo', icon: 'check-square', label: 'To-Do' },
    { id: 'toggle', icon: 'chevron-down', label: 'Toggle' },
    { id: 'quote', icon: 'quote', label: 'Quote' },
    { type: 'separator' },
    { id: 'codeBlock', icon: 'code-2', label: 'Code Block' },
    { id: 'divider', icon: 'minus', label: 'Divider' },
    { id: 'image', icon: 'image', label: 'Image' },
    { id: 'table', icon: 'table', label: 'Table' },
    { id: 'pageLink', icon: 'link-2', label: 'Page Link' },
    { id: 'database', icon: 'database', label: 'Database' },
    { type: 'separator' },
    { id: 'flashcards', icon: 'flashcard', label: 'Turn into Flashcards' },
    { id: 'exportMd', icon: 'download', label: 'Export Markdown' },
    { id: 'importMd', icon: 'upload', label: 'Import Markdown' },
  ];

  toolbarEl.innerHTML = tools.map(t => {
    if (t.type === 'separator') return '<div class="w-px h-6 bg-[var(--color-border)] mx-1"></div>';
    return `<button type="button" class="toolbar-btn p-1.5 rounded text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-card)] transition-colors" data-tool="${t.id}" aria-label="${t.label}"><i data-lucide="${t.icon}" class="w-4 h-4"></i></button>`;
  }).join('');

  icons();
}

function setupBlockListeners(container: HTMLElement): void {
  // Contenteditable blocks
  container.querySelectorAll<HTMLElement>('[contenteditable="true"]').forEach(el => {
    const blockId = el.dataset.editable;
    if (!blockId) return;

    el.addEventListener('focus', () => startEditing(blockId));
    el.addEventListener('blur', () => stopEditing(blockId));
    el.addEventListener('input', () => onBlockInput(el));
    el.addEventListener('keydown', (e) => onBlockKeyDown(blockId, e));
    el.addEventListener('paste', (e) => onBlockPaste(blockId, e));
  });

  // Drag & drop reordering works on the whole block (nested blocks included)
  container.querySelectorAll<HTMLElement>('.block').forEach(el => {
    const blockId = el.dataset.blockId;
    if (!blockId) return;
    el.addEventListener('dragstart', (e) => { e.stopPropagation(); onDragStart(blockId, e); });
    el.addEventListener('dragend', (e) => { e.stopPropagation(); onDragEnd(); });
    el.addEventListener('dragover', (e) => { e.stopPropagation(); onDragOver(blockId, e); });
    el.addEventListener('dragleave', (e) => { e.stopPropagation(); el.classList.remove('drag-over'); });
    el.addEventListener('drop', (e) => { e.stopPropagation(); onDrop(blockId, e); });
  });

  // Block content click to select
  container.querySelectorAll<HTMLElement>('.block-content').forEach(el => {
    const blockId = el.dataset.blockContent;
    if (!blockId) return;
    el.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (target.closest('.block-content') !== el) return; // click belongs to a nested block
      if (!target.closest('[contenteditable]') && !target.closest('button') && !target.closest('a') && !target.closest('input') && !target.closest('select')) {
        selectBlock(blockId);
      }
    });
  });

  // Drag handles
  container.querySelectorAll<HTMLElement>('[data-drag-handle]').forEach(handle => {
    handle.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const blockId = handle.dataset.dragHandle!;
      editorState.dragSourceId = blockId;
    });
  });

  // Toggle buttons
  container.querySelectorAll<HTMLElement>('[data-toggle-open]').forEach(btn => {
    btn.addEventListener('click', () => toggleBlockOpen(btn.dataset.toggleOpen!));
  });

  // Todo checkboxes
  container.querySelectorAll<HTMLElement>('[data-toggle-todo]').forEach(cb => {
    cb.addEventListener('change', () => toggleTodo(cb.dataset.toggleTodo!, (cb as HTMLInputElement).checked));
  });

  // Code language select
  container.querySelectorAll<HTMLElement>('[data-code-lang]').forEach(sel => {
    sel.addEventListener('change', () => changeCodeLang(sel.dataset.codeLang!, (sel as HTMLSelectElement).value));
  });

  // Table cells
  container.querySelectorAll<HTMLInputElement>('[data-table-cell]').forEach(input => {
    input.addEventListener('input', debounce(() => updateTableCell(input.dataset.tableCell!, input.value), 300));
  });

  // Table add row/col
  container.querySelectorAll<HTMLElement>('[data-table-add-row]').forEach(btn => {
    btn.addEventListener('click', () => addTableRow(btn.dataset.tableAddRow!));
  });
  container.querySelectorAll<HTMLElement>('[data-table-add-col]').forEach(btn => {
    btn.addEventListener('click', () => addTableCol(btn.dataset.tableAddCol!));
  });

  // Database view switch
  container.querySelectorAll<HTMLElement>('[data-db-view]').forEach(sel => {
    sel.addEventListener('change', () => changeDbView(sel.dataset.dbView!, (sel as HTMLSelectElement).value as 'table' | 'board'));
  });
}

/** Select a block; text-like blocks also enter edit mode with the caret placed at the end. */
function selectBlock(blockId: string): void {
  editorState.selectedBlockId = blockId;
  if (editorState.editingBlockId === blockId) return;
  startEditing(blockId);
  placeCursorAtEnd(blockId);
}

function startEditing(blockId: string): void {
  editorState.selectedBlockId = blockId;
  if (editorState.editingBlockId === blockId) return; // already editing; re-rendering would drop focus
  editorState.editingBlockId = blockId;
  renderEditor();
}

function stopEditing(blockId: string): void {
  // A re-render can blur the old element after another block has become the editing block.
  if (editorState.editingBlockId === blockId) editorState.editingBlockId = null;
  savePage();
}

/** Convert the DOM of an editable block back to inline runs (bold/italic/code/link/plain). */
function domToRuns(root: HTMLElement): InlineRun[] {
  const runs: InlineRun[] = [];
  const walk = (node: Node, type: InlineRun['type'], url: string): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent ?? '').replace(/​/g, '');
      if (text) runs.push(type === 'link' ? linkRun(text, url) : { type, text });
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    if (node.dataset.cursor || node.dataset.placeholder) return;
    let nextType = type;
    let nextUrl = url;
    switch (node.tagName) {
      case 'STRONG': case 'B': nextType = 'bold'; break;
      case 'EM': case 'I': nextType = 'italic'; break;
      case 'CODE': nextType = 'code'; break;
      case 'A': nextType = 'link'; nextUrl = node.getAttribute('href') ?? ''; break;
      case 'BR': runs.push(textRun('\n')); return;
    }
    node.childNodes.forEach(child => walk(child, nextType, nextUrl));
  };
  root.childNodes.forEach(child => walk(child, 'text', ''));
  return runs.length ? runs : [textRun('')];
}

/** Copy what is currently typed in an editable element into the model. */
function syncBlockFromDom(el: HTMLElement): void {
  const blockId = el.dataset.editable;
  if (!blockId || !editorState.page) return;
  const block = findBlockById(editorState.page.blocks, blockId);
  if (!block) return;
  if (block.type === 'code') block.text = el.textContent ?? '';
  else if ('runs' in block) block.runs = domToRuns(el);
}

function onBlockInput(el: HTMLElement): void {
  if (!editorState.page) return;
  syncBlockFromDom(el);
  editorState.page.updatedAt = Date.now();
  updateWordCount();
  saveDebounced?.();
}

/** Plain text between the start of `el` and the caret ('' if the caret is elsewhere). */
function textBeforeCaret(el: HTMLElement): string {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.anchorNode || !el.contains(sel.anchorNode)) return '';
  const range = document.createRange();
  range.selectNodeContents(el);
  range.setEnd(sel.anchorNode, sel.anchorOffset);
  return range.toString().replace(/​/g, '');
}

function onBlockKeyDown(blockId: string, e: KeyboardEvent): void {
  if (!editorState.page) return;
  // Make sure the model reflects what has been typed so far (input events are not debounced,
  // but formatting shortcuts and structural edits must never act on stale content).
  if (e.currentTarget instanceof HTMLElement) syncBlockFromDom(e.currentTarget);
  const block = findBlockById(editorState.page.blocks, blockId);
  if (!block) return;

  const editable = e.currentTarget instanceof HTMLElement ? e.currentTarget : null;

  // Enter key
  if (e.key === 'Enter' && !e.shiftKey) {
    if (block.type === 'code') return; // Allow newlines in code
    e.preventDefault();
    handleEnter(blockId, editable);
    return;
  }

  // Backspace at start of block merges it into the previous one
  if (e.key === 'Backspace' && editable) {
    const sel = window.getSelection();
    if (sel && sel.isCollapsed && textBeforeCaret(editable) === '') {
      e.preventDefault();
      handleBackspace(blockId);
      return;
    }
  }

  // Tab for indentation
  if (e.key === 'Tab') {
    e.preventDefault();
    if (e.shiftKey) outdentBlockHandler(blockId);
    else indentBlockHandler(blockId);
    return;
  }

  // Slash command
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && editable) {
    const textBefore = textBeforeCaret(editable);
    if (textBefore.trim() === '' || textBefore.endsWith(' ')) {
      e.preventDefault();
      openSlashMenu(blockId);
      return;
    }
  }

  // Page link mention [[
  if (e.key === '[' && !e.ctrlKey && !e.metaKey && editable) {
    if (textBeforeCaret(editable).endsWith('[')) {
      e.preventDefault();
      openPageLinkMenu(blockId);
      return;
    }
  }

  // Markdown shortcuts
  if (editable && handleMarkdownShortcuts(blockId, editable, e)) return;

  // Inline formatting shortcuts
  if (e.ctrlKey || e.metaKey) {
    if (e.key === 'b') { e.preventDefault(); applyInlineFormat('bold'); }
    else if (e.key === 'i') { e.preventDefault(); applyInlineFormat('italic'); }
    else if (e.key === 'e') { e.preventDefault(); applyInlineFormat('code'); }
    else if (e.key === 'k') { e.preventDefault(); insertLink(); }
  }

  // Move block up/down
  if ((e.ctrlKey || e.metaKey) && e.shiftKey) {
    if (e.key === 'ArrowUp') { e.preventDefault(); moveBlockHandler(blockId, 'up'); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); moveBlockHandler(blockId, 'down'); }
  }
}


/** An empty block of the type Enter should continue with (headings/quotes continue as paragraphs). */
function newBlockAfter(block: Block): Block {
  switch (block.type) {
    case 'bulletList': return createBulletList();
    case 'numberedList': return createNumberedList();
    case 'todo': return createTodo();
    case 'toggle': return createToggle();
    default: return createParagraph();
  }
}

function handleEnter(blockId: string, editable: HTMLElement | null): void {
  if (!editorState.page) return;
  const block = findBlockById(editorState.page.blocks, blockId);
  if (!block || !('runs' in block)) return;

  const plain = block.runs.map(r => r.text).join('');
  const offset = editable ? textBeforeCaret(editable).length : plain.length;

  // "---" / "```" typed on an empty line turn into a divider / code block
  if (block.type === 'paragraph' && (plain === '---' || plain === '```')) {
    if (plain === '---') {
      const next = createParagraph();
      editorState.page.blocks = insertBlockAfter(
        replaceBlock(editorState.page.blocks, blockId, createDivider()), blockId, next);
      editorState.page.updatedAt = Date.now();
      focusBlockSoon(next.id, 0);
    } else {
      editorState.page.blocks = replaceBlock(editorState.page.blocks, blockId, createCode());
      editorState.page.updatedAt = Date.now();
      focusBlockSoon(blockId, 0);
    }
    renderEditor();
    return;
  }

  const newBlock: Block = newBlockAfter(block);
  if (offset >= plain.length) {
    // At the end: continue with a fresh block
  } else {
    // In the middle: the text after the caret moves to the new block, formatting intact
    const tail = splitTextBlock(block as TextBlock, offset);
    if ('runs' in newBlock) newBlock.runs = tail.runs;
  }
  editorState.page.blocks = insertBlockAfter(editorState.page.blocks, blockId, newBlock);
  editorState.page.updatedAt = Date.now();
  focusBlockSoon(newBlock.id, 0);
  renderEditor();
}

/** Start editing a block after the next render and put the caret at `offset`. */
function focusBlockSoon(blockId: string, offset: number): void {
  setTimeout(() => {
    startEditing(blockId);
    placeCaret(blockId, offset);
  }, 0);
}

function handleBackspace(blockId: string): void {
  if (!editorState.page) return;
  const blocks = editorState.page.blocks;
  const map = buildBlockMap(blocks);
  const info = findParentWithMap(map, blockId, blocks);
  if (!info || info.index === 0) return; // first sibling: nothing to merge into

  const prevId = info.parent ? info.parent.children[info.index - 1] : getRootBlocks(blocks)[info.index - 1]?.id;
  const prev = prevId ? map.get(prevId) : undefined;
  const current = map.get(blockId);
  if (!prev || !current || !('runs' in prev) || !('runs' in current)) return;
  // Merging would delete the current block together with its children.
  if (current.children.length > 0) return;

  const joinOffset = prev.runs.map(r => r.text).join('').length;
  mergeTextBlocks(prev as TextBlock, current as TextBlock);
  editorState.page.blocks = deleteBlock(blocks, blockId);
  editorState.page.updatedAt = Date.now();
  editorState.editingBlockId = prev.id;
  renderEditor();
  focusBlockSoon(prev.id, joinOffset);
}

function indentBlockHandler(blockId: string): void {
  if (!editorState.page) return;
  editorState.page.blocks = indentBlock(editorState.page.blocks, blockId);
  editorState.page.updatedAt = Date.now();
  renderEditor();
  focusBlockSoon(blockId, Number.MAX_SAFE_INTEGER);
}

function outdentBlockHandler(blockId: string): void {
  if (!editorState.page) return;
  editorState.page.blocks = outdentBlock(editorState.page.blocks, blockId);
  editorState.page.updatedAt = Date.now();
  renderEditor();
  focusBlockSoon(blockId, Number.MAX_SAFE_INTEGER);
}

function moveBlockHandler(blockId: string, direction: 'up' | 'down'): void {
  if (!editorState.page) return;
  editorState.page.blocks = moveBlock(editorState.page.blocks, blockId, direction);
  editorState.page.updatedAt = Date.now();
  renderEditor();
  focusBlockSoon(blockId, Number.MAX_SAFE_INTEGER);
}

function toggleBlockOpen(blockId: string): void {
  if (!editorState.page) return;
  const block = findBlockById(editorState.page.blocks, blockId);
  if (block && block.type === 'toggle') {
    (block as ToggleBlock).open = !(block as ToggleBlock).open;
    editorState.page.updatedAt = Date.now();
    renderEditor();
  }
}

function toggleTodo(blockId: string, checked: boolean): void {
  if (!editorState.page) return;
  const block = findBlockById(editorState.page.blocks, blockId);
  if (block && block.type === 'todo') {
    (block as ListBlock).checked = checked;
    editorState.page.updatedAt = Date.now();
    savePage();
  }
}

function changeCodeLang(blockId: string, lang: string): void {
  if (!editorState.page) return;
  const block = findBlockById(editorState.page.blocks, blockId);
  if (block && block.type === 'code') {
    (block as CodeBlock).language = lang;
    editorState.page.updatedAt = Date.now();
  }
}

function updateTableCell(cellKey: string, value: string): void {
  if (!editorState.page) return;
  const [blockId, rowStr, colStr] = cellKey.split('-');
  const row = parseInt(rowStr), col = parseInt(colStr);
  const block = findBlockById(editorState.page.blocks, blockId);
  if (block && block.type === 'table' && block.rows[row]) {
    block.rows[row][col] = value;
    editorState.page.updatedAt = Date.now();
  }
}

function addTableRow(blockId: string): void {
  if (!editorState.page) return;
  const block = findBlockById(editorState.page.blocks, blockId);
  if (block && block.type === 'table') {
    block.rows.push(new Array(block.rows[0].length).fill(''));
    editorState.page.updatedAt = Date.now();
    renderEditor();
  }
}

function addTableCol(blockId: string): void {
  if (!editorState.page) return;
  const block = findBlockById(editorState.page.blocks, blockId);
  if (block && block.type === 'table') {
    for (const row of block.rows) row.push('');
    editorState.page.updatedAt = Date.now();
    renderEditor();
  }
}

function changeDbView(blockId: string, view: 'table' | 'board'): void {
  if (!editorState.page) return;
  const block = findBlockById(editorState.page.blocks, blockId);
  if (block && block.type === 'database') {
    block.view = view;
    editorState.page.updatedAt = Date.now();
    renderEditor();
  }
}

// ============================================================
// SLASH MENU
// ============================================================

let slashMenuEl: HTMLElement | null = null;
let slashMenuTargetBlock: string | null = null;

function openSlashMenu(blockId: string): void {
  slashMenuTargetBlock = blockId;
  editorState.slashMenuOpen = true;
  editorState.slashMenuIndex = 0;
  editorState.slashSearch = '';
  renderSlashMenuAtCursor();
}

function closeSlashMenu(): void {
  editorState.slashMenuOpen = false;
  slashMenuEl?.remove();
  slashMenuEl = null;
  slashMenuTargetBlock = null;
}

function renderSlashMenuAtCursor(): void {
  if (!editorState.page || !slashMenuTargetBlock) return;

  const blockEl = document.querySelector(`[data-block-id="${slashMenuTargetBlock}"]`);
  if (!blockEl) return;

  const rect = blockEl.getBoundingClientRect();
  const filtered = filterSlashCommands(editorState.slashSearch);

  slashMenuEl = html(`
    <div class="slash-menu fixed z-50 bg-[var(--color-card)] border border-[var(--color-border)] rounded-lg shadow-lg min-w-[280px] max-h-60 overflow-hidden" role="listbox" style="top: ${rect.bottom + 4}px; left: ${rect.left}px;">
      <input type="text" class="w-full px-3 py-2 text-sm border-b border-[var(--color-border)] bg-transparent focus:outline-none" placeholder="Search commands..." value="${esc(editorState.slashSearch)}" aria-label="Search slash commands" />
      <div class="max-h-48 overflow-y-auto">
        ${filtered.map((cmd, i) => `
          <button type="button" role="option" aria-selected="${i === editorState.slashMenuIndex}"
            class="slash-item w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-[var(--color-accent-soft)] ${i === editorState.slashMenuIndex ? 'bg-[var(--color-accent-soft)]' : ''}"
            data-slash-cmd="${esc(cmd.id)}">
            <i data-lucide="${cmd.icon}" class="w-4 h-4 text-[var(--color-muted)] shrink-0"></i>
            <span class="flex-1">${esc(cmd.label)}</span>
            ${cmd.shortcut ? `<kbd class="px-1.5 py-0.5 text-xs bg-[var(--color-panel)] border border-[var(--color-border)] rounded text-[var(--color-muted)]">${esc(cmd.shortcut)}</kbd>` : ''}
          </button>
        `).join('')}
      </div>
    </div>
  `);

  document.body.appendChild(slashMenuEl);

  // Focus search input
  const searchInput = slashMenuEl.querySelector('input') as HTMLInputElement;
  searchInput?.focus();
  searchInput?.addEventListener('input', (e) => {
    editorState.slashSearch = (e.target as HTMLInputElement).value;
    renderSlashMenuAtCursor();
  });
  searchInput?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      editorState.slashMenuIndex = Math.min(editorState.slashMenuIndex + 1, filtered.length - 1);
      renderSlashMenuAtCursor();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      editorState.slashMenuIndex = Math.max(editorState.slashMenuIndex - 1, 0);
      renderSlashMenuAtCursor();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      executeSlashCommand(filtered[editorState.slashMenuIndex]?.id);
    } else if (e.key === 'Escape') {
      closeSlashMenu();
    }
  });

  slashMenuEl.querySelectorAll<HTMLElement>('[data-slash-cmd]').forEach(btn => {
    btn.addEventListener('click', () => executeSlashCommand(btn.dataset.slashCmd!));
  });

  icons();
}

function executeSlashCommand(cmdId: string | undefined): void {
  if (!cmdId || !editorState.page || !slashMenuTargetBlock) return;

  const cmd = SLASH_COMMANDS.find(c => c.id === cmdId);
  if (!cmd) return;

  closeSlashMenu();

  if (cmd.action === 'insertBlock' && cmd.blockType) {
    let newBlock: Block;
    switch (cmd.blockType) {
      case 'paragraph': newBlock = createParagraph(); break;
      case 'heading1': newBlock = createHeading(1); break;
      case 'heading2': newBlock = createHeading(2); break;
      case 'heading3': newBlock = createHeading(3); break;
      case 'bulletList': newBlock = createBulletList(); break;
      case 'numberedList': newBlock = createNumberedList(); break;
      case 'todo': newBlock = createTodo(); break;
      case 'toggle': newBlock = createToggle(); break;
      case 'quote': newBlock = createQuote(); break;
      case 'callout': newBlock = createCallout(); break;
      case 'code': newBlock = createCode(); break;
      case 'divider': newBlock = createDivider(); break;
      case 'image': void insertImageBlock(); return; // async
      case 'table': newBlock = createTable(); break;
      case 'pageLink': openPageLinkMenu(slashMenuTargetBlock); return;
      case 'database': newBlock = createDatabase(); break;
    }
    editorState.page.blocks = insertBlockAfter(editorState.page.blocks, slashMenuTargetBlock, newBlock);
    editorState.page.updatedAt = Date.now();
    setTimeout(() => startEditing(newBlock.id), 0);
    renderEditor();
  } else if (cmd.action === 'turnIntoFlashcards') {
    turnSelectionIntoFlashcards();
  }
}

async function insertImageBlock(): Promise<void> {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    const blobId = await media.save(file);
    const newBlock = createImage(blobId, file.name);
    if (editorState.page && slashMenuTargetBlock) {
      editorState.page.blocks = insertBlockAfter(editorState.page.blocks, slashMenuTargetBlock, newBlock);
      editorState.page.updatedAt = Date.now();
      renderEditor();
    }
  };
  input.click();
}

// ============================================================
// PAGE LINK MENTIONS [[
// ============================================================

let pageLinkMenuEl: HTMLElement | null = null;
let pageLinkTargetBlock: string | null = null;

async function openPageLinkMenu(blockId: string): Promise<void> {
  pageLinkTargetBlock = blockId;
  editorState.pageLinkResults = await searchPages('');
  renderPageLinkMenuAtCursor();
}

function closePageLinkMenu(): void {
  pageLinkMenuEl?.remove();
  pageLinkMenuEl = null;
  pageLinkTargetBlock = null;
}

function renderPageLinkMenuAtCursor(): void {
  if (!editorState.page || !pageLinkTargetBlock) return;

  const blockEl = document.querySelector(`[data-block-id="${pageLinkTargetBlock}"]`);
  if (!blockEl) return;

  const rect = blockEl.getBoundingClientRect();

  pageLinkMenuEl = html(`
    <div class="page-link-menu fixed z-50 bg-[var(--color-card)] border border-[var(--color-border)] rounded-lg shadow-lg min-w-[240px] max-h-40 overflow-hidden" style="top: ${rect.bottom + 4}px; left: ${rect.left}px;">
      <input type="text" class="w-full px-3 py-2 text-sm border-b border-[var(--color-border)] bg-transparent focus:outline-none" placeholder="Search pages..." value="${esc(editorState.pageLinkSearch)}" aria-label="Search pages to link" />
      <div class="max-h-32 overflow-y-auto">
        ${editorState.pageLinkResults.map((page, i) => `
          <button type="button" role="option" aria-selected="${i === 0}"
            class="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-[var(--color-accent-soft)]"
            data-page-link="${esc(page.id)}">
            <span class="text-lg">${esc(page.emoji)}</span>
            <span class="flex-1 truncate">${esc(page.title)}</span>
          </button>
        `).join('')}
      </div>
    </div>
  `);

  document.body.appendChild(pageLinkMenuEl);

  const searchInput = pageLinkMenuEl.querySelector('input') as HTMLInputElement;
  searchInput?.focus();
  searchInput?.addEventListener('input', async (e) => {
    editorState.pageLinkSearch = (e.target as HTMLInputElement).value;
    editorState.pageLinkResults = await searchPages(editorState.pageLinkSearch);
    renderPageLinkMenuAtCursor();
  });
  searchInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePageLinkMenu();
  });

  pageLinkMenuEl.querySelectorAll<HTMLElement>('[data-page-link]').forEach(btn => {
    btn.addEventListener('click', () => insertPageLink(btn.dataset.pageLink!));
  });

  icons();
}

function insertPageLink(pageId: string): void {
  if (!editorState.page || !pageLinkTargetBlock) return;

  const page = allPages.find(p => p.id === pageId);
  if (!page) return;

  const newBlock = createPageLink(pageId, page.title);
  editorState.page.blocks = insertBlockAfter(editorState.page.blocks, pageLinkTargetBlock, newBlock);
  editorState.page.updatedAt = Date.now();
  closePageLinkMenu();
  renderEditor();
}

// ============================================================
// MARKDOWN SHORTCUTS
// ============================================================

/**
 * Typing "# ", "- ", "1. ", "[] ", "> " at the start of a paragraph converts it. Returns true when
 * the key was consumed (the caller must then stop handling it).
 */
function handleMarkdownShortcuts(blockId: string, editable: HTMLElement, e: KeyboardEvent): boolean {
  if (e.key !== ' ' || e.ctrlKey || e.metaKey || e.altKey || !editorState.page) return false;
  const block = findBlockById(editorState.page.blocks, blockId);
  if (!block || block.type !== 'paragraph') return false;

  const marker = textBeforeCaret(editable);
  let replacement: Block | null = null;
  if (marker === '#') replacement = createHeading(1);
  else if (marker === '##') replacement = createHeading(2);
  else if (marker === '###') replacement = createHeading(3);
  else if (marker === '-' || marker === '*') replacement = createBulletList();
  else if (/^\d+\.$/.test(marker)) replacement = createNumberedList();
  else if (marker === '[]' || marker === '[ ]') replacement = createTodo();
  else if (marker === '>') replacement = createQuote();
  if (!replacement) return false;

  e.preventDefault();
  // Whatever follows the caret becomes the content of the converted block
  const rest = splitTextBlock(block as TextBlock, marker.length);
  if ('runs' in replacement) replacement.runs = rest.runs;
  editorState.page.blocks = replaceBlock(editorState.page.blocks, blockId, replacement);
  editorState.page.updatedAt = Date.now();
  renderEditor();
  focusBlockSoon(blockId, 0);
  return true;
}

// ============================================================
// INLINE FORMATTING
// ============================================================

/** The contenteditable element containing a DOM node, if any. */
function editableOf(node: Node | null): HTMLElement | null {
  const el = node instanceof Element ? node : node?.parentElement;
  return el?.closest<HTMLElement>('[contenteditable="true"]') ?? null;
}

function applyInlineFormat(format: 'bold' | 'italic' | 'code'): void {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;

  const range = sel.getRangeAt(0);
  const editable = editableOf(range.commonAncestorContainer);
  if (!editable) return;

  const blockId = editable.dataset.editable;
  if (!blockId || !editorState.page) return;

  const block = findBlockById(editorState.page.blocks, blockId);
  if (!block || !('runs' in block)) return;

  const selectedText = range.toString();
  if (!selectedText) return;

  // Replace selection with formatted version
  const runs = block.runs;
  const fullText = serializeInlineRuns(runs);
  const start = range.startOffset;
  const end = range.endOffset;

  const before = fullText.slice(0, start);
  const middle = fullText.slice(start, end);
  const after = fullText.slice(end);

  let wrapped: string;
  switch (format) {
    case 'bold': wrapped = `**${middle}**`; break;
    case 'italic': wrapped = `*${middle}*`; break;
    case 'code': wrapped = `\`${middle}\``; break;
  }

  block.runs = parseInlineRuns(before + wrapped + after);
  editorState.page.updatedAt = Date.now();
  renderEditor();

  // Restore selection
  setTimeout(() => {
    const newEditable = document.querySelector(`[data-editable="${blockId}"]`);
    if (newEditable) {
      const newRange = document.createRange();
      const textNode = newEditable.firstChild;
      if (textNode) {
        newRange.setStart(textNode, start + wrapped.length);
        newRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(newRange);
      }
    }
  }, 0);
}

function insertLink(): void {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;

  const range = sel.getRangeAt(0);
  const editable = editableOf(range.commonAncestorContainer);
  if (!editable) return;

  const blockId = editable.dataset.editable;
  if (!blockId) return;
  const selectedText = range.toString();

  const url = prompt('Enter URL:', 'https://');
  if (!url) return;

  if (!editorState.page) return;
  const block = findBlockById(editorState.page.blocks, blockId);
  if (!block || !('runs' in block)) return;

  const runs = block.runs;
  const fullText = serializeInlineRuns(runs);
  const start = range.startOffset;
  const end = range.endOffset;

  const linkText = selectedText || url;
  const wrapped = `[${linkText}](${url})`;

  const before = fullText.slice(0, start);
  const after = fullText.slice(end);

  block.runs = parseInlineRuns(before + wrapped + after);
  editorState.page.updatedAt = Date.now();
  renderEditor();
}

// ============================================================
// DRAG & DROP REORDERING
// ============================================================

function onDragStart(blockId: string, e: DragEvent): void {
  editorState.dragSourceId = blockId;
  (e.target as HTMLElement).classList.add('dragging');
  e.dataTransfer!.effectAllowed = 'move';
}

function onDragEnd(): void {
  document.querySelectorAll<HTMLElement>('.dragging').forEach(el => el.classList.remove('dragging'));
  editorState.dragSourceId = null;
}

function onDragOver(targetBlockId: string, e: DragEvent): void {
  e.preventDefault();
  e.dataTransfer!.dropEffect = 'move';
  const targetEl = document.querySelector(`[data-block-id="${targetBlockId}"]`);
  targetEl?.classList.add('drag-over');
}

function onDrop(targetBlockId: string, e: DragEvent): void {
  e.preventDefault();
  document.querySelectorAll<HTMLElement>('.drag-over').forEach(el => el.classList.remove('drag-over'));

  if (!editorState.page || !editorState.dragSourceId || editorState.dragSourceId === targetBlockId) return;

  // Move source after target
  editorState.page.blocks = moveBlockAfter(editorState.page.blocks, editorState.dragSourceId, targetBlockId);
  editorState.page.updatedAt = Date.now();
  renderEditor();
}

// ============================================================
// PASTE HANDLING
// ============================================================

function onBlockPaste(blockId: string, e: ClipboardEvent): void {
  const text = e.clipboardData?.getData('text/plain') || '';

  // Check for images
  const items = e.clipboardData?.items;
  if (items) {
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        e.preventDefault();
        const file = item.getAsFile();
        if (file) handlePasteImage(file);
        return;
      }
    }
  }

  // Check for markdown-style content
  if (text.includes('\n') || text.startsWith('#') || text.startsWith('- ') || text.startsWith('> ')) {
    e.preventDefault();
    const blocks = markdownToBlocks(text);
    if (blocks.length) {
      if (editorState.page) {
        editorState.page.blocks = insertBlockAfter(editorState.page.blocks, blockId, ...blocks);
        editorState.page.updatedAt = Date.now();
        renderEditor();
      }
    }
  }
}

async function handlePasteImage(file: File): Promise<void> {
  if (!editorState.page || !editorState.editingBlockId) return;
  const blobId = await media.save(file);
  const newBlock = createImage(blobId, file.name);
  editorState.page.blocks = insertBlockAfter(editorState.page.blocks, editorState.editingBlockId, newBlock);
  editorState.page.updatedAt = Date.now();
  renderEditor();
}

// ============================================================
// CURSOR HELPERS
// ============================================================

/** Focus a block's editable and put the caret after `offset` visible characters (clamped to the end). */
function placeCaret(blockId: string, offset: number): void {
  const el = document.querySelector<HTMLElement>(`[data-editable="${blockId}"]`);
  if (!el) return;
  el.focus();
  const range = document.createRange();
  let remaining = Math.max(0, offset);
  let placed = false;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const len = n.textContent?.length ?? 0;
    if (remaining <= len) {
      range.setStart(n, remaining);
      placed = true;
      break;
    }
    remaining -= len;
  }
  if (!placed) {
    range.selectNodeContents(el);
    range.collapse(false);
  } else {
    range.collapse(true);
  }
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

function placeCursorAtEnd(blockId: string): void {
  placeCaret(blockId, Number.MAX_SAFE_INTEGER);
}

// ============================================================
// WORD COUNT
// ============================================================

function updateWordCount(): void {
  if (!editorState.page) return;
  editorState.wordCount = countWords(editorState.page.blocks);
  const wcEl = editorEl?.querySelector('#word-count');
  if (wcEl) wcEl.textContent = `${editorState.wordCount} words`;
}

// ============================================================
// SAVE / AUTOSAVE
// ============================================================

function savePage(): void {
  if (!editorState.page) return;

  editorState.page.updatedAt = Date.now();
  db.put('workspace', editorState.page.id, editorState.page);

  const statusEl = editorEl?.querySelector('#save-status');
  if (statusEl) {
    statusEl.textContent = 'Saved';
    statusEl.classList.add('text-[var(--color-success)]');
    setTimeout(() => statusEl.classList.remove('text-[var(--color-success)]'), 1000);
  }
}

function setupAutoSave(): void {
  saveDebounced = debounce(savePage, 1000);

  // Also save on visibility change
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') savePage();
  });

  window.addEventListener('beforeunload', () => savePage());
}

// ============================================================
// EXPORT / IMPORT MARKDOWN
// ============================================================

function exportMarkdown(): void {
  if (!editorState.page) return;
  const md = blocksToMarkdown(editorState.page.blocks);
  navigator.clipboard.writeText(md);
  toastSuccess('Markdown copied to clipboard');
}

async function importMarkdown(): Promise<void> {
  const text = await navigator.clipboard.readText().catch(() => '');
  if (!text) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.md,.markdown,.txt';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (file) {
        const content = await file.text();
        doImportMarkdown(content);
      }
    };
    input.click();
    return;
  }
  doImportMarkdown(text);
}

function doImportMarkdown(content: string): void {
  if (!editorState.page) return;
  const blocks = markdownToBlocks(content);
  if (blocks.length) {
    // Insert at end. Both lists are flat and imported nesting is id-based, so concatenating is safe.
    editorState.page.blocks = [...editorState.page.blocks, ...blocks];
    editorState.page.updatedAt = Date.now();
    renderEditor();
    toastSuccess('Markdown imported');
  }
}

// ============================================================
// TEMPLATES
// ============================================================

function showTemplates(): void {
  const templateHtml = PAGE_TEMPLATES.map(t => `
    <button type="button" class="template-btn w-full text-left p-3 rounded-lg hover:bg-[var(--color-card)] transition-colors flex items-start gap-3" data-template="${t.id}">
      <i data-lucide="${t.icon}" class="w-5 h-5 text-[var(--color-accent)] shrink-0 mt-0.5"></i>
      <div>
        <div class="font-medium text-[var(--color-text)]">${esc(t.name)}</div>
        <div class="text-sm text-[var(--color-muted)]">${esc(t.description)}</div>
      </div>
    </button>
  `).join('');

  const { body, close } = openDialog('Choose a Template', { wide: true });
  body.innerHTML = `<div class="grid gap-2 sm:grid-cols-2">${templateHtml}</div>`;
  icons();

  body.querySelectorAll<HTMLElement>('.template-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      applyTemplate(btn.dataset.template!);
      close();
    });
  });
}

function applyTemplate(templateId: string): void {
  if (!editorState.page) return;
  const template = PAGE_TEMPLATES.find(t => t.id === templateId);
  if (!template) return;

  // Replace page blocks with template
  editorState.page.blocks = cloneBlocksWithNewIds(template.blocks);
  editorState.page.updatedAt = Date.now();
  renderEditor();
  toastSuccess(`Applied "${template.name}" template`);
}

// ============================================================
// TURN SELECTION INTO FLASHCARDS
// ============================================================

async function turnSelectionIntoFlashcards(): Promise<void> {
  if (!editorState.page) return;

  // Find all pageLink blocks or text blocks with term :: definition
  const flashcardLines: string[] = [];

  // The page's block list is flat (nested blocks included), so one pass covers everything.
  for (const block of editorState.page.blocks) {
    if (block.type === 'paragraph' || block.type === 'bulletList' || block.type === 'numberedList') {
      const text = serializeInlineRuns(block.runs);
      if (text.includes(' :: ')) {
        flashcardLines.push(text);
      }
    }
  }

  if (!flashcardLines.length) {
    toast('No "term :: definition" lines found. Add some lines like "Term :: Definition" first.', 'info');
    return;
  }

  // Parse into items
  const items = flashcardLines.map(line => {
    const sep = line.indexOf(' :: ');
    return newItem({ prompt: line.slice(0, sep).trim(), answer: line.slice(sep + 4).trim() });
  }).filter(i => i.prompt && i.answer);

  if (!items.length) return;

  // Create a new study set
  const set = await library.create({
    title: `${editorState.page.title} Flashcards`,
    type: 'facts',
    items,
    source: 'import',
  });

  toastSuccess(`Created "${set.title}" with ${items.length} flashcards`);

  // Navigate to learn with this set
  router.navigate('learn', { set: set.id });
}

// ============================================================
// EVENT LISTENERS SETUP
// ============================================================

function setupEventListeners(root: HTMLElement): void {
  // New page button
  root.querySelector('#new-page-btn')?.addEventListener('click', () => createNewPage());

  // Page search
  root.querySelector('#page-search')?.addEventListener('input', debounce(renderPageTree, 150));

  // Page tree clicks
  root.querySelector('#pages-tree')?.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const item = target.closest<HTMLElement>('.page-item');
    if (!item) return;

    const action = target.closest<HTMLElement>('[data-page-action]')?.dataset.pageAction;
    const pageId = item.dataset.pageId;

    if (action === 'select' && pageId) {
      openPage(pageId);
    } else if (action === 'menu' && pageId) {
      showPageContextMenu(pageId, target as HTMLElement);
    }
  });

  // Templates button
  root.querySelector('#templates-btn')?.addEventListener('click', showTemplates);

  // Toolbar
  root.querySelector('#editor-toolbar')?.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-tool]');
    if (!btn) return;
    handleToolbarAction(btn.dataset.tool!);
  });

  // Keyboard shortcuts for slash menu and page links
  document.addEventListener('keydown', (e) => {
    if (editorState.slashMenuOpen) {
      // Handled by slash menu
    } else if (e.key === 'Escape') {
      closeSlashMenu();
      closePageLinkMenu();
    }
  });

  setupAutoSave();
}

function handleToolbarAction(tool: string): void {
  if (!editorState.page || !editorState.selectedBlockId) return;

  const blockId = editorState.selectedBlockId;

  switch (tool) {
    case 'bold': applyInlineFormat('bold'); break;
    case 'italic': applyInlineFormat('italic'); break;
    case 'code': applyInlineFormat('code'); break;
    case 'link': insertLink(); break;
    case 'h1': changeBlockType(blockId, 'heading1'); break;
    case 'h2': changeBlockType(blockId, 'heading2'); break;
    case 'h3': changeBlockType(blockId, 'heading3'); break;
    case 'bullet': changeBlockType(blockId, 'bulletList'); break;
    case 'numbered': changeBlockType(blockId, 'numberedList'); break;
    case 'todo': changeBlockType(blockId, 'todo'); break;
    case 'toggle': changeBlockType(blockId, 'toggle'); break;
    case 'quote': changeBlockType(blockId, 'quote'); break;
    case 'codeBlock': changeBlockType(blockId, 'code'); break;
    case 'divider': insertBlockAfterCurrent(blockId, createDivider()); break;
    case 'image': insertImageBlockFromToolbar(); break;
    case 'table': insertBlockAfterCurrent(blockId, createTable()); break;
    case 'pageLink': openPageLinkMenu(blockId); break;
    case 'database': insertBlockAfterCurrent(blockId, createDatabase()); break;
    case 'flashcards': turnSelectionIntoFlashcards(); break;
    case 'exportMd': exportMarkdown(); break;
    case 'importMd': importMarkdown(); break;
  }
}

function changeBlockType(blockId: string, type: BlockType): void {
  if (!editorState.page) return;
  const oldBlock = findBlockById(editorState.page.blocks, blockId);
  if (!oldBlock) return;

  let newBlock: Block;
  switch (type) {
    case 'heading1': newBlock = createHeading(1); break;
    case 'heading2': newBlock = createHeading(2); break;
    case 'heading3': newBlock = createHeading(3); break;
    case 'bulletList': newBlock = createBulletList(); break;
    case 'numberedList': newBlock = createNumberedList(); break;
    case 'todo': newBlock = createTodo(); break;
    case 'toggle': newBlock = createToggle(); break;
    case 'quote': newBlock = createQuote(); break;
    case 'code': newBlock = createCode(); break;
    default: newBlock = createParagraph();
  }

  // Preserve text content
  if ('runs' in oldBlock && 'runs' in newBlock) {
    newBlock.runs = oldBlock.runs;
  }

  // replaceBlock keeps the id and the children, so nesting survives a type change
  editorState.page.blocks = replaceBlock(editorState.page.blocks, blockId, newBlock);
  editorState.page.updatedAt = Date.now();
  startEditing(blockId);
}

function insertBlockAfterCurrent(blockId: string, newBlock: Block): void {
  if (!editorState.page) return;
  editorState.page.blocks = insertBlockAfter(editorState.page.blocks, blockId, newBlock);
  editorState.page.updatedAt = Date.now();
  setTimeout(() => startEditing(newBlock.id), 0);
  renderEditor();
}

async function insertImageBlockFromToolbar(): Promise<void> {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    const blobId = await media.save(file);
    const newBlock = createImage(blobId, file.name);
    insertBlockAfterCurrent(editorState.selectedBlockId!, newBlock);
  };
  input.click();
}

function showPageContextMenu(pageId: string, anchor: HTMLElement): void {
  const page = allPages.find(p => p.id === pageId);
  if (!page) return;

  const rect = anchor.getBoundingClientRect();
  const menu = html(`
    <div class="fixed z-50 bg-[var(--color-card)] border border-[var(--color-border)] rounded-lg shadow-lg min-w-[160px] py-1" style="top: ${rect.bottom + 4}px; left: ${rect.left}px;">
      <button class="w-full px-3 py-2 text-left hover:bg-[var(--color-accent-soft)] flex items-center gap-2" data-action="rename"><i data-lucide="edit" class="w-4 h-4"></i>Rename</button>
      <button class="w-full px-3 py-2 text-left hover:bg-[var(--color-accent-soft)] flex items-center gap-2" data-action="duplicate"><i data-lucide="copy" class="w-4 h-4"></i>Duplicate</button>
      <button class="w-full px-3 py-2 text-left hover:bg-[var(--color-accent-soft)] flex items-center gap-2" data-action="new-child"><i data-lucide="file-plus" class="w-4 h-4"></i>New Sub-page</button>
      <button class="w-full px-3 py-2 text-left hover:bg-[var(--color-accent-soft)] flex items-center gap-2 text-[var(--color-danger)]" data-action="delete"><i data-lucide="trash-2" class="w-4 h-4"></i>Delete</button>
    </div>
  `);

  document.body.appendChild(menu);
  icons();

  function close() { menu.remove(); }
  document.addEventListener('click', function onClick(e) { if (!menu.contains(e.target as Node)) { close(); document.removeEventListener('click', onClick); } }, { once: true });

  menu.querySelector('[data-action="rename"]')?.addEventListener('click', () => {
    const newTitle = prompt('New title:', page.title);
    if (newTitle) {
      page.title = newTitle;
      page.updatedAt = Date.now();
      db.put('workspace', page.id, page);
      renderPageTree();
    }
    close();
  });
  menu.querySelector('[data-action="duplicate"]')?.addEventListener('click', () => { duplicatePage(pageId); close(); });
  menu.querySelector('[data-action="new-child"]')?.addEventListener('click', () => { createNewPage(pageId); close(); });
  menu.querySelector('[data-action="delete"]')?.addEventListener('click', () => { deletePage(pageId); close(); });
}
