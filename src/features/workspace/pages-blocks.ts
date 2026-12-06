/**
 * Page block model & operations for the Notion-inspired block editor.
 * Pure logic, no DOM dependencies - fully testable.
 */

import { uid, esc } from '../../core/util.js';

// ============================================================
// BLOCK TYPES
// ============================================================

export type BlockType =
  | 'paragraph'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'bulletList'
  | 'numberedList'
  | 'todo'
  | 'toggle'
  | 'quote'
  | 'callout'
  | 'code'
  | 'divider'
  | 'image'
  | 'table'
  | 'pageLink'
  | 'database';

export interface InlineRun {
  type: 'text' | 'bold' | 'italic' | 'code' | 'link';
  text: string;
  url?: string; // only for link
}

export interface BaseBlock {
  id: string;
  type: BlockType;
  children: string[]; // nested block ids
}

export interface TextBlock extends BaseBlock {
  type: 'paragraph' | 'heading1' | 'heading2' | 'heading3' | 'quote' | 'callout';
  runs: InlineRun[];
}

export interface ListBlock extends BaseBlock {
  type: 'bulletList' | 'numberedList' | 'todo';
  runs: InlineRun[];
  checked?: boolean; // for todo
}

export interface ToggleBlock extends BaseBlock {
  type: 'toggle';
  runs: InlineRun[];
  open: boolean;
}

export interface CodeBlock extends BaseBlock {
  type: 'code';
  language: string;
  text: string; // plain text, not runs
}

export interface DividerBlock extends BaseBlock {
  type: 'divider';
}

export interface ImageBlock extends BaseBlock {
  type: 'image';
  blobId: string;
  alt: string;
  caption?: string;
}

export interface TableBlock extends BaseBlock {
  type: 'table';
  rows: string[][]; // cell text (plain, no inline formatting for simplicity)
  headerRow: boolean;
}

export interface PageLinkBlock extends BaseBlock {
  type: 'pageLink';
  pageId: string;
  title: string;
}

export interface DatabaseBlock extends BaseBlock {
  type: 'database';
  view: 'table' | 'board';
  // Task properties: status, due, tags
  columns: ('title' | 'status' | 'due' | 'tags')[];
  filter: { status?: string; tag?: string };
}

export type Block =
  | TextBlock
  | ListBlock
  | ToggleBlock
  | CodeBlock
  | DividerBlock
  | ImageBlock
  | TableBlock
  | PageLinkBlock
  | DatabaseBlock;

// ============================================================
// PAGE DOCUMENT
// ============================================================

export interface PageDoc {
  id: string;
  title: string;
  emoji: string;
  icon?: string; // lucide icon name alternative to emoji
  parentId: string | null; // null = root level
  order: number; // for ordering among siblings
  isFavorite: boolean;
  createdAt: number;
  updatedAt: number;
  blocks: Block[]; // root-level blocks only; children linked via children arrays
}

// ============================================================
// BLOCK FACTORIES
// ============================================================

function baseBlock<T extends BlockType>(type: T): BaseBlock & { type: T } {
  return { id: uid('blk'), type, children: [] };
}

export function createParagraph(runs: InlineRun[] = [{ type: 'text', text: '' }]): TextBlock {
  return { ...baseBlock('paragraph'), runs };
}

export function createHeading(level: 1 | 2 | 3, runs: InlineRun[] = [{ type: 'text', text: '' }]): TextBlock {
  return { ...baseBlock(`heading${level}` as const), runs };
}

export function createBulletList(runs: InlineRun[] = [{ type: 'text', text: '' }]): ListBlock {
  return { ...baseBlock('bulletList'), runs };
}

export function createNumberedList(runs: InlineRun[] = [{ type: 'text', text: '' }]): ListBlock {
  return { ...baseBlock('numberedList'), runs };
}

export function createTodo(runs: InlineRun[] = [{ type: 'text', text: '' }], checked = false): ListBlock {
  return { ...baseBlock('todo'), runs, checked };
}

export function createToggle(runs: InlineRun[] = [{ type: 'text', text: '' }], open = true): ToggleBlock {
  return { ...baseBlock('toggle'), runs, open };
}

export function createQuote(runs: InlineRun[] = [{ type: 'text', text: '' }]): TextBlock {
  return { ...baseBlock('quote'), runs };
}

export function createCallout(runs: InlineRun[] = [{ type: 'text', text: '' }]): TextBlock {
  return { ...baseBlock('callout'), runs };
}

export function createCode(language = '', text = ''): CodeBlock {
  return { ...baseBlock('code'), language, text };
}

export function createDivider(): DividerBlock {
  return baseBlock('divider');
}

export function createImage(blobId: string, alt = '', caption?: string): ImageBlock {
  return { ...baseBlock('image'), blobId, alt, caption };
}

export function createTable(rows: string[][] = [['', '', '']], headerRow = true): TableBlock {
  return { ...baseBlock('table'), rows, headerRow };
}

export function createPageLink(pageId: string, title: string): PageLinkBlock {
  return { ...baseBlock('pageLink'), pageId, title };
}

export function createDatabase(): DatabaseBlock {
  return {
    ...baseBlock('database'),
    view: 'table',
    columns: ['title', 'status', 'due', 'tags'],
    filter: {},
  };
}

// ============================================================
// INLINE RUN HELPERS
// ============================================================

export function textRun(text: string): InlineRun {
  return { type: 'text', text };
}

export function boldRun(text: string): InlineRun {
  return { type: 'bold', text };
}

export function italicRun(text: string): InlineRun {
  return { type: 'italic', text };
}

export function codeRun(text: string): InlineRun {
  return { type: 'code', text };
}

export function linkRun(text: string, url: string): InlineRun {
  return { type: 'link', text, url };
}

/** Convert plain text with markdown-like syntax to InlineRun[] */
export function parseInlineRuns(text: string): InlineRun[] {
  const runs: InlineRun[] = [];
  let current = '';
  let i = 0;

  const flush = () => {
    if (current) runs.push(textRun(current));
    current = '';
  };

  while (i < text.length) {
    const ch = text[i];

    if (ch === '*' && text[i + 1] === '*') {
      // **bold**
      const close = text.indexOf('**', i + 2);
      if (close > i + 2) {
        flush();
        runs.push(boldRun(text.slice(i + 2, close)));
        i = close + 2;
        continue;
      }
    } else if (ch === '*') {
      // *italic*
      const close = text.indexOf('*', i + 1);
      if (close > i + 1) {
        flush();
        runs.push(italicRun(text.slice(i + 1, close)));
        i = close + 1;
        continue;
      }
    } else if (ch === '`') {
      // `code`
      const close = text.indexOf('`', i + 1);
      if (close > i + 1) {
        flush();
        runs.push(codeRun(text.slice(i + 1, close)));
        i = close + 1;
        continue;
      }
    } else if (ch === '[') {
      // [text](url)
      const textEnd = text.indexOf(']', i + 1);
      if (textEnd !== -1 && text[textEnd + 1] === '(') {
        const urlEnd = text.indexOf(')', textEnd + 2);
        if (urlEnd !== -1) {
          flush();
          runs.push(linkRun(text.slice(i + 1, textEnd), text.slice(textEnd + 2, urlEnd)));
          i = urlEnd + 1;
          continue;
        }
      }
    }

    // Not the start of a complete formatted span: keep the character literally.
    current += ch;
    i++;
  }
  flush();
  return runs.length ? runs : [textRun('')];
}

/** Convert InlineRun[] back to plain text with markdown syntax */
export function serializeInlineRuns(runs: InlineRun[]): string {
  return runs
    .map(r => {
      switch (r.type) {
        case 'bold': return `**${r.text}**`;
        case 'italic': return `*${r.text}*`;
        case 'code': return `\`${r.text}\``;
        case 'link': return `[${r.text}](${r.url})`;
        default: return r.text;
      }
    })
    .join('');
}

/** Sanitize runs - ensure no raw HTML, escape everything */
export function sanitizeRuns(runs: InlineRun[]): InlineRun[] {
  return runs.map(r => ({
    ...r,
    text: esc(r.text),
    url: r.url ? esc(r.url) : undefined,
  }));
}

// ============================================================
// BLOCK TREE OPERATIONS
//
// Storage model: a page keeps ONE flat list of every block (nested ones
// included) in document (pre-order) order. Nesting is expressed only through
// `children` (ids of child blocks). A block is a root block when no other block
// lists it in `children`; the order of root blocks is their order in the list.
//
// All tree operations below take and return that flat list. They never mutate
// their input (except where noted) and always return the list re-emitted in
// pre-order, so unreachable/dangling blocks are dropped.
// ============================================================

interface BlockTree {
  map: Map<string, Block>;
  /** Root block ids, in order. */
  roots: string[];
}

function cloneBlocks(blocks: Block[]): Block[] {
  return JSON.parse(JSON.stringify(blocks)) as Block[];
}

function rootIds(map: Map<string, Block>): string[] {
  const referenced = new Set<string>();
  for (const b of map.values()) {
    for (const c of b.children) referenced.add(c);
  }
  return Array.from(map.values()).filter(b => !referenced.has(b.id)).map(b => b.id);
}

/** Deep-clone the list into a mutable tree (new objects, same ids). */
function toTree(blocks: Block[]): BlockTree {
  const map = buildBlockMap(cloneBlocks(blocks));
  return { map, roots: rootIds(map) };
}

/** Emit the tree as a flat pre-order list; unreachable blocks and dangling ids are skipped. */
function fromTree(tree: BlockTree): Block[] {
  const out: Block[] = [];
  const seen = new Set<string>();
  const visit = (id: string) => {
    const block = tree.map.get(id);
    if (!block || seen.has(id)) return;
    seen.add(id);
    out.push(block);
    for (const childId of block.children) visit(childId);
  };
  for (const id of tree.roots) visit(id);
  return out;
}

/** The sibling list (root list or a parent's children) that holds `id`, with its index. */
function siblingsOf(tree: BlockTree, id: string): { list: string[]; index: number; parent: Block | null } | null {
  const rootIndex = tree.roots.indexOf(id);
  if (rootIndex >= 0) return { list: tree.roots, index: rootIndex, parent: null };
  for (const b of tree.map.values()) {
    const index = b.children.indexOf(id);
    if (index >= 0) return { list: b.children, index, parent: b };
  }
  return null;
}

/** `id` and all of its descendants, in pre-order. */
function subtreeBlocks(map: Map<string, Block>, id: string): Block[] {
  const out: Block[] = [];
  const seen = new Set<string>();
  const visit = (blockId: string) => {
    const block = map.get(blockId);
    if (!block || seen.has(blockId)) return;
    seen.add(blockId);
    out.push(block);
    for (const childId of block.children) visit(childId);
  };
  visit(id);
  return out;
}

/** Find block by ID (the list is flat, so nested blocks are found too). */
export function findBlockById(blocks: Block[], id: string): Block | undefined {
  return blocks.find(b => b.id === id);
}

/** Create a flat id -> block map of every block in the list */
export function buildBlockMap(blocks: Block[]): Map<string, Block> {
  const map = new Map<string, Block>();
  for (const b of blocks) map.set(b.id, b);
  return map;
}

/** Root-level blocks (those not nested under another block), in order. */
export function getRootBlocks(blocks: Block[]): Block[] {
  const map = buildBlockMap(blocks);
  const roots = new Set(rootIds(map));
  return blocks.filter(b => roots.has(b.id));
}

/** All reachable blocks in document (pre-order) order. */
export function flattenBlocks(blocks: Block[]): Block[] {
  return fromTree({ map: buildBlockMap(blocks), roots: rootIds(buildBlockMap(blocks)) });
}

/**
 * Make a block list safe to use: drops non-object entries, duplicate ids,
 * dangling/self/duplicate child references and parent cycles. Blocks that would
 * be unreachable because of a cycle are promoted to root level rather than lost.
 * Use on anything loaded from storage or imported.
 */
export function normalizeBlocks(input: unknown): Block[] {
  if (!Array.isArray(input)) return [];
  const map = new Map<string, Block>();
  for (const raw of input) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || map.has(raw.id)) continue;
    const children: string[] = Array.isArray(raw.children)
      ? raw.children.filter((c: unknown): c is string => typeof c === 'string')
      : [];
    map.set(raw.id, { ...(raw as Block), children });
  }

  // Each block may have only one parent (first claim wins).
  const parentOf = new Map<string, string>();
  for (const b of map.values()) {
    const kept: string[] = [];
    for (const c of b.children) {
      if (c === b.id || !map.has(c) || parentOf.has(c)) continue;
      parentOf.set(c, b.id);
      kept.push(c);
    }
    b.children = kept;
  }

  const tree: BlockTree = { map, roots: Array.from(map.keys()).filter(id => !parentOf.has(id)) };
  for (;;) {
    const out = fromTree(tree);
    if (out.length === map.size) return out;
    const seen = new Set(out.map(b => b.id));
    const orphan = Array.from(map.keys()).find(id => !seen.has(id));
    if (!orphan) return out;
    const parent = map.get(parentOf.get(orphan) ?? '');
    if (parent) parent.children = parent.children.filter(c => c !== orphan);
    parentOf.delete(orphan);
    tree.roots.push(orphan);
  }
}

/** Normalise a page loaded from storage so older saved shapes still open. */
export function normalizePage(page: PageDoc): PageDoc {
  return { ...page, blocks: normalizeBlocks(page.blocks) };
}

/**
 * Deep-clone blocks giving every block a fresh id and rewriting `children`
 * references to match (used for page duplication and templates).
 */
export function cloneBlocksWithNewIds(blocks: Block[]): Block[] {
  const ids = new Map<string, string>();
  for (const b of blocks) ids.set(b.id, uid('blk'));
  return cloneBlocks(blocks).map(b => ({
    ...b,
    id: ids.get(b.id) as string,
    children: b.children.filter(c => ids.has(c)).map(c => ids.get(c) as string),
  }));
}

/**
 * Insert one or more blocks after a reference block (as its next sibling).
 * If several blocks are passed, any that list each other as children keep that
 * nesting (e.g. the output of markdownToBlocks). Unknown reference: appended at root level.
 * The inserted block objects themselves are used as-is (not cloned).
 */
export function insertBlockAfter(blocks: Block[], refId: string, ...newBlocks: Block[]): Block[] {
  const tree = toTree(blocks);
  const incoming = new Set(newBlocks.map(b => b.id));
  const nested = new Set<string>();
  for (const b of newBlocks) {
    for (const c of b.children) if (incoming.has(c)) nested.add(c);
  }
  for (const b of newBlocks) tree.map.set(b.id, b);
  const topLevel = newBlocks.filter(b => !nested.has(b.id)).map(b => b.id);

  const sibs = siblingsOf(tree, refId);
  if (sibs) sibs.list.splice(sibs.index + 1, 0, ...topLevel);
  else tree.roots.push(...topLevel);
  return fromTree(tree);
}

/** Find the parent (null = root level) of a block and its index among its siblings. */
export function findParentWithMap(map: Map<string, Block>, childId: string, blocks: Block[]): { parent: Block | null; index: number } | null {
  const rootIndex = getRootBlocks(blocks).findIndex(b => b.id === childId);
  if (rootIndex >= 0) return { parent: null, index: rootIndex };
  for (const block of map.values()) {
    const idx = block.children.indexOf(childId);
    if (idx >= 0) return { parent: block, index: idx };
  }
  return null;
}

/** Move a block up/down among its siblings */
export function moveBlock(blocks: Block[], blockId: string, direction: 'up' | 'down'): Block[] {
  const tree = toTree(blocks);
  const sibs = siblingsOf(tree, blockId);
  if (!sibs) return fromTree(tree);
  const newIndex = direction === 'up' ? sibs.index - 1 : sibs.index + 1;
  if (newIndex >= 0 && newIndex < sibs.list.length) {
    [sibs.list[sibs.index], sibs.list[newIndex]] = [sibs.list[newIndex], sibs.list[sibs.index]];
  }
  return fromTree(tree);
}

/** Move `sourceId` (with its children) to sit right after `targetId`, as its sibling. */
export function moveBlockAfter(blocks: Block[], sourceId: string, targetId: string): Block[] {
  const tree = toTree(blocks);
  if (sourceId === targetId || !tree.map.has(sourceId) || !tree.map.has(targetId)) return fromTree(tree);
  // Dropping a block into its own subtree would detach it from the page.
  if (subtreeBlocks(tree.map, sourceId).some(b => b.id === targetId)) return fromTree(tree);
  const from = siblingsOf(tree, sourceId);
  if (!from) return fromTree(tree);
  from.list.splice(from.index, 1);
  const to = siblingsOf(tree, targetId);
  if (!to) return fromTree(tree);
  to.list.splice(to.index + 1, 0, sourceId);
  return fromTree(tree);
}

/** Delete a block and all of its descendants */
export function deleteBlock(blocks: Block[], blockId: string): Block[] {
  const tree = toTree(blocks);
  const sibs = siblingsOf(tree, blockId);
  if (sibs) sibs.list.splice(sibs.index, 1);
  return fromTree(tree);
}

/** Duplicate a block and its descendants (deep clone with new ids), placed right after the original */
export function duplicateBlock(blocks: Block[], blockId: string): { blocks: Block[]; newBlockId: string } | null {
  const tree = toTree(blocks);
  if (!tree.map.has(blockId)) return null;
  const sibs = siblingsOf(tree, blockId);
  if (!sibs) return null;
  const copies = cloneBlocksWithNewIds(subtreeBlocks(tree.map, blockId));
  for (const c of copies) tree.map.set(c.id, c);
  sibs.list.splice(sibs.index + 1, 0, copies[0].id);
  return { blocks: fromTree(tree), newBlockId: copies[0].id };
}

/** Indent a block (make it the last child of its previous sibling) */
export function indentBlock(blocks: Block[], blockId: string): Block[] {
  const tree = toTree(blocks);
  const sibs = siblingsOf(tree, blockId);
  if (!sibs || sibs.index === 0) return fromTree(tree); // can't indent the first sibling
  const prev = tree.map.get(sibs.list[sibs.index - 1]);
  if (!prev) return fromTree(tree);
  sibs.list.splice(sibs.index, 1);
  prev.children.push(blockId);
  return fromTree(tree);
}

/** Outdent a block (move it out of its parent, to sit right after the parent) */
export function outdentBlock(blocks: Block[], blockId: string): Block[] {
  const tree = toTree(blocks);
  const sibs = siblingsOf(tree, blockId);
  if (!sibs || !sibs.parent) return fromTree(tree); // already at root level
  sibs.list.splice(sibs.index, 1);
  const parentSibs = siblingsOf(tree, sibs.parent.id);
  if (parentSibs) parentSibs.list.splice(parentSibs.index + 1, 0, blockId);
  else tree.roots.push(blockId);
  return fromTree(tree);
}

/**
 * Replace a block with another one, keeping its id (so parent references stay
 * valid) and its children. Used when changing a block's type.
 */
export function replaceBlock(blocks: Block[], blockId: string, replacement: Block): Block[] {
  return blocks.map(b => (b.id === blockId ? ({ ...replacement, id: blockId, children: b.children } as Block) : b));
}

/**
 * Split a text block at a cursor position (for the Enter key). `cursorOffset` counts
 * visible characters (not markdown markers); formatting of each run is preserved on
 * both sides. The block keeps the text before the cursor, the returned paragraph gets
 * the text after it.
 */
export function splitTextBlock(block: TextBlock, cursorOffset: number): TextBlock {
  const before: InlineRun[] = [];
  const after: InlineRun[] = [];
  let remaining = Math.max(0, cursorOffset);
  for (const run of block.runs) {
    if (remaining >= run.text.length) {
      before.push(run);
      remaining -= run.text.length;
    } else if (remaining <= 0) {
      after.push(run);
    } else {
      before.push({ ...run, text: run.text.slice(0, remaining) });
      after.push({ ...run, text: run.text.slice(remaining) });
      remaining = 0;
    }
  }

  block.runs = before.length ? before : [textRun('')];
  return createParagraph(after.length ? after : [textRun('')]);
}

/** Merge two adjacent text blocks */
export function mergeTextBlocks(first: TextBlock, second: TextBlock): TextBlock {
  first.runs = [...first.runs, ...second.runs];
  return first;
}

// ============================================================
// MARKDOWN SERIALIZATION
// ============================================================

/** Nested blocks are written with two spaces of indentation per level. */
export function blocksToMarkdown(blocks: Block[]): string {
  const map = buildBlockMap(blocks);
  const seen = new Set<string>();
  return getRootBlocks(blocks).map(b => blockToMarkdown(b, 0, map, seen)).join('\n');
}

function blockToMarkdown(block: Block, indent: number, map: Map<string, Block>, seen: Set<string>): string {
  seen.add(block.id);
  const parts = [blockLineToMarkdown(block, '  '.repeat(indent))];
  for (const childId of block.children) {
    const child = map.get(childId);
    if (child && !seen.has(childId)) parts.push(blockToMarkdown(child, indent + 1, map, seen));
  }
  return parts.join('\n');
}

function blockLineToMarkdown(block: Block, prefix: string): string {
  switch (block.type) {
    case 'paragraph':
      return `${prefix}${serializeInlineRuns(block.runs)}`;
    case 'heading1':
      return `${prefix}# ${serializeInlineRuns(block.runs)}`;
    case 'heading2':
      return `${prefix}## ${serializeInlineRuns(block.runs)}`;
    case 'heading3':
      return `${prefix}### ${serializeInlineRuns(block.runs)}`;
    case 'bulletList':
      return `${prefix}- ${serializeInlineRuns(block.runs)}`;
    case 'numberedList':
      return `${prefix}1. ${serializeInlineRuns(block.runs)}`;
    case 'todo':
      return `${prefix}- [${block.checked ? 'x' : ' '}] ${serializeInlineRuns(block.runs)}`;
    case 'toggle':
      return `${prefix}>> ${serializeInlineRuns(block.runs)}`;
    case 'quote':
      return `${prefix}> ${serializeInlineRuns(block.runs)}`;
    case 'callout':
      return `${prefix}> [!NOTE] ${serializeInlineRuns(block.runs)}`;
    case 'code':
      return [`${prefix}\`\`\`${block.language}`, ...block.text.split('\n').map(l => prefix + l), `${prefix}\`\`\``].join('\n');
    case 'divider':
      return `${prefix}---`;
    case 'image':
      return `${prefix}![${block.alt}](blob:${block.blobId})${block.caption ? `\n${prefix}*${block.caption}*` : ''}`;
    case 'table':
      return tableToMarkdown(block, prefix);
    case 'pageLink':
      return `${prefix}[[${block.title}]]`;
    case 'database':
      return `${prefix}[[DATABASE: ${block.view}]]`;
  }
}

function tableToMarkdown(block: TableBlock, prefix: string): string {
  if (!block.rows.length) return '';
  const width = Math.max(...block.rows.map(r => r.length));
  const cell = (c: string | undefined) => (c ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ') || ' ';
  const row = (cells: string[]) => `${prefix}| ${Array.from({ length: width }, (_, i) => cell(cells[i])).join(' | ')} |`;
  const header = block.headerRow ? block.rows[0] : [];
  const dataRows = block.headerRow ? block.rows.slice(1) : block.rows;
  return [
    row(header),
    `${prefix}| ${Array.from({ length: width }, () => '---').join(' | ')} |`,
    ...dataRows.map(row),
  ].join('\n');
}

/** Split a markdown table row into trimmed cells (honours `\|`). */
function splitTableRow(line: string): string[] {
  const inner = line.trim().slice(1, -1);
  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < inner.length; i++) {
    if (inner[i] === '\\' && inner[i + 1] === '|') { cur += '|'; i++; }
    else if (inner[i] === '|') { cells.push(cur.trim()); cur = ''; }
    else cur += inner[i];
  }
  cells.push(cur.trim());
  return cells;
}

/**
 * Parse markdown into blocks (simplified). Returns a flat pre-order list; lines
 * indented deeper than the previous block (2 spaces per level) become its children.
 */
export function markdownToBlocks(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  const stack: { level: number; block: Block }[] = [];
  const leadingWidth = (s: string) => (s.match(/^[ \t]*/)?.[0] ?? '').replace(/\t/g, '  ').length;

  const add = (block: Block, level: number) => {
    while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
    const parent = stack[stack.length - 1];
    if (parent) parent.block.children.push(block.id);
    blocks.push(block);
    stack.push({ level, block });
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    const width = leadingWidth(line);
    const level = Math.floor(width / 2);

    // Code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        // strip the fence's indentation from each code line
        const lead = (lines[i].match(/^[ \t]*/)?.[0] ?? '').length;
        codeLines.push(lines[i].slice(Math.min(width, lead)));
        i++;
      }
      add(createCode(lang, codeLines.join('\n')), level);
    }
    // Headings
    else if (trimmed.startsWith('### ')) add(createHeading(3, parseInlineRuns(trimmed.slice(4))), level);
    else if (trimmed.startsWith('## ')) add(createHeading(2, parseInlineRuns(trimmed.slice(3))), level);
    else if (trimmed.startsWith('# ')) add(createHeading(1, parseInlineRuns(trimmed.slice(2))), level);
    // Divider
    else if (trimmed === '---' || trimmed === '***') add(createDivider(), level);
    // Toggle (">> " - must be checked before the single ">" forms)
    else if (trimmed.startsWith('>> ')) add(createToggle(parseInlineRuns(trimmed.slice(3))), level);
    // Blockquote / callout
    else if (trimmed.startsWith('> ')) {
      const content = trimmed.slice(2);
      if (content.startsWith('[!NOTE]')) add(createCallout(parseInlineRuns(content.slice(7).trim())), level);
      else add(createQuote(parseInlineRuns(content)), level);
    }
    // To-do list
    else if (/^- \[[ xX]\]/.test(trimmed)) {
      add(createTodo(parseInlineRuns(trimmed.slice(5).trim()), trimmed[3].toLowerCase() === 'x'), level);
    }
    // Bullet list
    else if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) add(createBulletList(parseInlineRuns(trimmed.slice(2))), level);
    // Numbered list
    else if (/^\d+\.\s/.test(trimmed)) add(createNumberedList(parseInlineRuns(trimmed.replace(/^\d+\.\s/, ''))), level);
    // Image (optionally followed by an *italic* caption line)
    else if (trimmed.startsWith('![') && trimmed.includes('](blob:')) {
      const altMatch = trimmed.match(/!\[([^\]]*)\]/);
      const blobMatch = trimmed.match(/\(blob:([^)]+)\)/);
      if (altMatch && blobMatch) {
        const image = createImage(blobMatch[1], altMatch[1]);
        const caption = lines[i + 1]?.trim().match(/^\*([^*]+)\*$/);
        if (caption) {
          image.caption = caption[1];
          i++;
        }
        add(image, level);
      }
    }
    // Page link / database placeholder
    else if (trimmed.startsWith('[[') && trimmed.endsWith(']]')) {
      const title = trimmed.slice(2, -2);
      const db = title.match(/^DATABASE: (table|board)$/);
      if (db) {
        const database = createDatabase();
        database.view = db[1] as 'table' | 'board';
        add(database, level);
      } else {
        add(createPageLink('', title), level); // pageId needs resolution by the caller
      }
    }
    // Table
    else if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      const rows: string[][] = [];
      let j = i;
      while (j < lines.length && lines[j].trim().startsWith('|') && lines[j].trim().endsWith('|')) {
        rows.push(splitTableRow(lines[j]));
        j++;
      }
      if (rows.length >= 2 && rows[1].every(c => /^:?-+:?$/.test(c))) {
        const header = rows[0];
        const data = rows.slice(2);
        // an all-empty header is how a header-less table is exported
        const useHeader = data.length === 0 || header.some(c => c !== '');
        add(createTable(useHeader ? [header, ...data] : data, useHeader), level);
        i = j - 1;
      } else {
        add(createParagraph(parseInlineRuns(trimmed)), level);
      }
    }
    // Paragraph
    else add(createParagraph(parseInlineRuns(trimmed)), level);
    i++;
  }

  return blocks;
}

// ============================================================
// WORD COUNT
// ============================================================

export function countWords(blocks: Block[]): number {
  const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
  let count = 0;
  // The list is flat, so nested blocks are visited directly.
  for (const block of blocks) {
    if ('runs' in block) {
      count += words(block.runs.map(r => r.text).join(''));
    } else if (block.type === 'code') {
      count += words(block.text);
    } else if (block.type === 'table') {
      for (const row of block.rows) {
        for (const cell of row) count += words(cell);
      }
    }
  }
  return count;
}

// ============================================================
// SLASH MENU ITEMS
// ============================================================

export interface SlashCommand {
  id: string;
  label: string;
  icon: string;
  shortcut?: string;
  category: 'basic' | 'media' | 'advanced' | 'database';
  action: 'insertBlock' | 'toggleView' | 'turnIntoFlashcards';
  blockType?: BlockType;
}

export const SLASH_COMMANDS: SlashCommand[] = [
  // Basic
  { id: 'paragraph', label: 'Paragraph', icon: 'type', shortcut: '', category: 'basic', action: 'insertBlock', blockType: 'paragraph' },
  { id: 'h1', label: 'Heading 1', icon: 'heading-1', shortcut: '# ', category: 'basic', action: 'insertBlock', blockType: 'heading1' },
  { id: 'h2', label: 'Heading 2', icon: 'heading-2', shortcut: '## ', category: 'basic', action: 'insertBlock', blockType: 'heading2' },
  { id: 'h3', label: 'Heading 3', icon: 'heading-3', shortcut: '### ', category: 'basic', action: 'insertBlock', blockType: 'heading3' },
  { id: 'bullet', label: 'Bullet List', icon: 'list', shortcut: '- ', category: 'basic', action: 'insertBlock', blockType: 'bulletList' },
  { id: 'numbered', label: 'Numbered List', icon: 'list-ordered', shortcut: '1. ', category: 'basic', action: 'insertBlock', blockType: 'numberedList' },
  { id: 'todo', label: 'To-Do List', icon: 'check-square', shortcut: '[] ', category: 'basic', action: 'insertBlock', blockType: 'todo' },
  { id: 'toggle', label: 'Toggle List', icon: 'chevron-down', shortcut: '> ', category: 'basic', action: 'insertBlock', blockType: 'toggle' },
  { id: 'quote', label: 'Quote', icon: 'quote', shortcut: '> ', category: 'basic', action: 'insertBlock', blockType: 'quote' },
  { id: 'callout', label: 'Callout', icon: 'info', shortcut: '!!', category: 'basic', action: 'insertBlock', blockType: 'callout' },
  { id: 'code', label: 'Code Block', icon: 'code', shortcut: '```', category: 'basic', action: 'insertBlock', blockType: 'code' },
  { id: 'divider', label: 'Divider', icon: 'minus', shortcut: '---', category: 'basic', action: 'insertBlock', blockType: 'divider' },
  // Media
  { id: 'image', label: 'Image', icon: 'image', shortcut: '', category: 'media', action: 'insertBlock', blockType: 'image' },
  { id: 'table', label: 'Table', icon: 'table', shortcut: '', category: 'media', action: 'insertBlock', blockType: 'table' },
  // Advanced
  { id: 'pageLink', label: 'Page Link', icon: 'link', shortcut: '[[', category: 'advanced', action: 'insertBlock', blockType: 'pageLink' },
  { id: 'flashcards', label: 'Turn into Flashcards', icon: 'flashcard', shortcut: '', category: 'advanced', action: 'turnIntoFlashcards' },
  // Database
  { id: 'database', label: 'Database View', icon: 'database', shortcut: '', category: 'database', action: 'insertBlock', blockType: 'database' },
];

// ============================================================
// TEMPLATES
// ============================================================

export interface PageTemplate {
  id: string;
  name: string;
  description: string;
  icon: string;
  blocks: Block[];
}

export const PAGE_TEMPLATES: PageTemplate[] = [
  {
    id: 'cornell',
    name: 'Cornell Notes',
    description: 'Structured note-taking with cues, notes, and summary',
    icon: 'layout-template',
    blocks: [
      createHeading(1, [textRun('Cornell Notes')]),
      createParagraph([textRun('Topic: '), boldRun(''), textRun(' | Date: '), boldRun('')]),
      createDivider(),
      createHeading(2, [textRun('Cues / Questions')]),
      createBulletList([textRun('')]),
      createDivider(),
      createHeading(2, [textRun('Notes')]),
      createParagraph([textRun('')]),
      createDivider(),
      createHeading(2, [textRun('Summary')]),
      createParagraph([textRun('')]),
    ],
  },
  {
    id: 'weekly-review',
    name: 'Weekly Review',
    description: 'Reflect on the week and plan ahead',
    icon: 'calendar-check',
    blocks: [
      createHeading(1, [textRun('Weekly Review'), textRun(' - '), textRun(new Date().toLocaleDateString())]),
      createHeading(2, [textRun('🎯 Accomplishments')]),
      createBulletList([textRun('')]),
      createHeading(2, [textRun('📚 What I Learned')]),
      createBulletList([textRun('')]),
      createHeading(2, [textRun('😔 Challenges')]),
      createBulletList([textRun('')]),
      createHeading(2, [textRun('📅 Next Week Priorities')]),
      createBulletList([textRun('')]),
      createHeading(2, [textRun('💭 Reflection')]),
      createParagraph([textRun('')]),
    ],
  },
  {
    id: 'project-plan',
    name: 'Project Plan',
    description: 'Plan a project with goals, tasks, and timeline',
    icon: 'target',
    blocks: [
      createHeading(1, [textRun('Project Plan: '), boldRun('Project Name')]),
      createHeading(2, [textRun('🎯 Goal')]),
      createParagraph([textRun('')]),
      createHeading(2, [textRun('📋 Tasks')]),
      createTable([
        ['Task', 'Status', 'Due', 'Notes'],
        ['', 'todo', '', ''],
        ['', 'todo', '', ''],
      ]),
      createHeading(2, [textRun('📅 Timeline')]),
      createParagraph([textRun('')]),
      createHeading(2, [textRun('🔗 Resources')]),
      createBulletList([textRun('')]),
    ],
  },
  {
    id: 'reading-log',
    name: 'Reading Log',
    description: 'Track books, articles, and key takeaways',
    icon: 'book-open',
    blocks: [
      createHeading(1, [textRun('Reading Log: '), boldRun('Title')]),
      createParagraph([textRun('Author: '), boldRun(''), textRun(' | Started: '), boldRun(''), textRun(' | Finished: '), boldRun('')]),
      createDivider(),
      createHeading(2, [textRun('📝 Key Takeaways')]),
      createBulletList([textRun('')]),
      createHeading(2, [textRun('✨ Favorite Quotes')]),
      createQuote([textRun('')]),
      createHeading(2, [textRun('🤔 Questions & Thoughts')]),
      createBulletList([textRun('')]),
      createHeading(2, [textRun('⭐ Rating: '), boldRun('★★★★☆')]),
    ],
  },
  {
    id: 'exam-prep',
    name: 'Exam Prep Checklist',
    description: 'Comprehensive exam preparation tracker',
    icon: 'graduation-cap',
    blocks: [
      createHeading(1, [textRun('Exam Prep: '), boldRun('Subject / Exam Name')]),
      createParagraph([textRun('Exam Date: '), boldRun(''), textRun(' | Target Score: '), boldRun('')]),
      createDivider(),
      createHeading(2, [textRun('📚 Topics to Cover')]),
      createTable([
        ['Topic', 'Status', 'Confidence', 'Resources'],
        ['', 'not-started', 'low', ''],
        ['', 'not-started', 'low', ''],
      ]),
      createHeading(2, [textRun('🧪 Practice Tests')]),
      createTable([
        ['Test', 'Date', 'Score', 'Weak Areas'],
        ['', '', '', ''],
      ]),
      createHeading(2, [textRun('📅 Study Schedule')]),
      createParagraph([textRun('')]),
      createHeading(2, [textRun('💡 Last-Minute Tips')]),
      createBulletList([textRun('')]),
    ],
  },
];

// ============================================================
// EXPORT / IMPORT
// ============================================================

export function pageToJson(page: PageDoc): string {
  return JSON.stringify(page, null, 2);
}

export function pageFromJson(json: string): PageDoc | null {
  try {
    const parsed: unknown = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object') return null;
    return normalizePage(parsed as PageDoc);
  } catch {
    return null;
  }
}

export function pageToMarkdown(page: PageDoc): string {
  return `# ${page.title}\n\n${blocksToMarkdown(page.blocks)}\n`;
}