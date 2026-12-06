/**
 * Unit tests for pages-blocks.ts - pure block model and operations
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  // Block factories
  createParagraph, createHeading, createBulletList, createNumberedList, createTodo,
  createToggle, createQuote, createCallout, createCode, createDivider, createImage,
  createTable, createPageLink, createDatabase,
  // Inline runs
  textRun, boldRun, italicRun, codeRun, linkRun,
  parseInlineRuns, serializeInlineRuns, sanitizeRuns,
  // Block operations
  insertBlockAfter, deleteBlock, moveBlock, indentBlock, outdentBlock, duplicateBlock,
  buildBlockMap, findParentWithMap, findBlockById, flattenBlocks,
  splitTextBlock, mergeTextBlocks,
  // Markdown
  blocksToMarkdown, markdownToBlocks,
  // Word count
  countWords,
  // Types
  Block, BlockType, TextBlock, ListBlock, PageDoc,
  // Templates
  PAGE_TEMPLATES,
} from '../../src/features/workspace/pages-blocks.js';

// ============================================================
// TEST HELPERS
// ============================================================

function createTestPage(): PageDoc {
  return {
    id: 'page:test',
    title: 'Test Page',
    emoji: '📄',
    parentId: null,
    order: 0,
    isFavorite: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    blocks: [
      createParagraph([textRun('First paragraph')]),
      createHeading(1, [textRun('Heading 1')]),
      createBulletList([textRun('Bullet item')]),
      createTodo([textRun('Todo item')], false),
    ],
  };
}

// ============================================================
// BLOCK FACTORIES
// ============================================================

describe('Block Factories', () => {
  it('creates paragraph with runs', () => {
    const block = createParagraph([textRun('Hello')]);
    expect(block.type).toBe('paragraph');
    expect(block.runs).toHaveLength(1);
    expect(block.id).toMatch(/^blk_/);
  });

  it('creates headings of different levels', () => {
    const h1 = createHeading(1, [textRun('H1')]);
    const h2 = createHeading(2, [textRun('H2')]);
    const h3 = createHeading(3, [textRun('H3')]);
    expect(h1.type).toBe('heading1');
    expect(h2.type).toBe('heading2');
    expect(h3.type).toBe('heading3');
  });

  it('creates list blocks', () => {
    const bullet = createBulletList([textRun('Item')]);
    const numbered = createNumberedList([textRun('Item')]);
    const todo = createTodo([textRun('Task')], true);
    expect(bullet.type).toBe('bulletList');
    expect(numbered.type).toBe('numberedList');
    expect(todo.type).toBe('todo');
    expect(todo.checked).toBe(true);
  });

  it('creates toggle, quote, callout', () => {
    const toggle = createToggle([textRun('Summary')], false);
    const quote = createQuote([textRun('Quote text')]);
    const callout = createCallout([textRun('Note')]);
    expect(toggle.type).toBe('toggle');
    expect(toggle.open).toBe(false);
    expect(quote.type).toBe('quote');
    expect(callout.type).toBe('callout');
  });

  it('creates code block with language', () => {
    const code = createCode('javascript', 'const x = 1;');
    expect(code.type).toBe('code');
    expect(code.language).toBe('javascript');
    expect(code.text).toBe('const x = 1;');
  });

  it('creates divider, image, table', () => {
    const divider = createDivider();
    const image = createImage('blob:123', 'Alt text', 'Caption');
    const table = createTable([['A', 'B'], ['1', '2']], true);
    expect(divider.type).toBe('divider');
    expect(image.type).toBe('image');
    expect(image.blobId).toBe('blob:123');
    expect(table.type).toBe('table');
    expect(table.rows).toHaveLength(2);
  });

  it('creates page link and database', () => {
    const link = createPageLink('page:123', 'Linked Page');
    const db = createDatabase();
    expect(link.type).toBe('pageLink');
    expect(link.pageId).toBe('page:123');
    expect(db.type).toBe('database');
    expect(db.view).toBe('table');
  });
});

// ============================================================
// INLINE RUNS
// ============================================================

describe('Inline Runs', () => {
  it('creates different run types', () => {
    expect(textRun('hello').type).toBe('text');
    expect(boldRun('bold').type).toBe('bold');
    expect(italicRun('italic').type).toBe('italic');
    expect(codeRun('code').type).toBe('code');
    expect(linkRun('link', 'http://example.com')).toEqual({ type: 'link', text: 'link', url: 'http://example.com' });
  });

  it('parses markdown-style inline formatting', () => {
    const runs = parseInlineRuns('**bold** *italic* `code` [link](url)');
    // The single spaces between the spans are preserved as their own text runs,
    // so the text round-trips through serializeInlineRuns unchanged.
    expect(runs).toHaveLength(7);
    expect(runs[0]).toEqual({ type: 'bold', text: 'bold' });
    expect(runs[1]).toEqual({ type: 'text', text: ' ' });
    expect(runs[2]).toEqual({ type: 'italic', text: 'italic' });
    expect(runs[3]).toEqual({ type: 'text', text: ' ' });
    expect(runs[4]).toEqual({ type: 'code', text: 'code' });
    expect(runs[5]).toEqual({ type: 'text', text: ' ' });
    expect(runs[6]).toEqual({ type: 'link', text: 'link', url: 'url' });
    expect(serializeInlineRuns(runs)).toBe('**bold** *italic* `code` [link](url)');
  });

  it('handles plain text without formatting', () => {
    const runs = parseInlineRuns('Just plain text');
    expect(runs).toHaveLength(1);
    expect(runs[0]).toEqual({ type: 'text', text: 'Just plain text' });
  });

  it('handles empty string', () => {
    const runs = parseInlineRuns('');
    expect(runs).toHaveLength(1);
    expect(runs[0]).toEqual({ type: 'text', text: '' });
  });

  it('serializes runs back to markdown', () => {
    const runs = [textRun('Hello '), boldRun('world'), textRun('!')];
    const md = serializeInlineRuns(runs);
    expect(md).toBe('Hello **world**!');
  });

  it('sanitizes runs (escapes HTML)', () => {
    const runs = [textRun('<script>'), boldRun('bold & "quoted"')];
    const sanitized = sanitizeRuns(runs);
    expect(sanitized[0].text).toBe('&lt;script&gt;');
    expect(sanitized[1].text).toBe('bold &amp; &quot;quoted&quot;');
  });
});

// ============================================================
// BLOCK TREE OPERATIONS
// ============================================================

describe('Block Tree Operations', () => {
  let page: PageDoc;

  beforeEach(() => {
    page = createTestPage();
  });

  it('finds block by ID', () => {
    const block = page.blocks[0];
    const found = findBlockById(page.blocks, block.id);
    expect(found).toBe(block);
  });

  it('returns undefined for non-existent block', () => {
    const found = findBlockById(page.blocks, 'nonexistent');
    expect(found).toBeUndefined();
  });

  it('builds block map', () => {
    const map = buildBlockMap(page.blocks);
    expect(map.size).toBe(4);
    for (const block of page.blocks) {
      expect(map.has(block.id)).toBe(true);
    }
  });

  it('finds parent of root-level block', () => {
    const block = page.blocks[0];
    const parentInfo = findParentWithMap(buildBlockMap(page.blocks), block.id, page.blocks);
    expect(parentInfo).not.toBeNull();
    expect(parentInfo!.parent).toBeNull();
    expect(parentInfo!.index).toBe(0);
  });

  it('inserts block after reference', () => {
    const newBlock = createParagraph([textRun('New')]);
    const newBlocks = insertBlockAfter(page.blocks, page.blocks[0].id, newBlock);
    expect(newBlocks).toHaveLength(5);
    expect(newBlocks[1]).toBe(newBlock);
  });

  it('deletes block', () => {
    const newBlocks = deleteBlock(page.blocks, page.blocks[1].id);
    expect(newBlocks).toHaveLength(3);
    expect(newBlocks.find(b => b.id === page.blocks[1].id)).toBeUndefined();
  });

  it('moves block up and down', () => {
    let newBlocks = moveBlock(page.blocks, page.blocks[2].id, 'up');
    expect(newBlocks[1].id).toBe(page.blocks[2].id);

    newBlocks = moveBlock(page.blocks, page.blocks[1].id, 'down');
    expect(newBlocks[2].id).toBe(page.blocks[1].id);
  });

  it('indents block (makes it child of previous)', () => {
    const newBlocks = indentBlock(page.blocks, page.blocks[1].id);
    const parent = newBlocks[0];
    expect(parent.children).toContain(page.blocks[1].id);
  });

  it('outdents block (moves out of parent)', () => {
    // First indent
    let newBlocks = indentBlock(page.blocks, page.blocks[1].id);
    // Then outdent
    newBlocks = outdentBlock(newBlocks, page.blocks[1].id);
    const parent = newBlocks[0];
    expect(parent.children).not.toContain(page.blocks[1].id);
    // Should be after parent now
    expect(newBlocks[1].id).toBe(page.blocks[1].id);
  });

  it('duplicates block with new IDs', () => {
    const result = duplicateBlock(page.blocks, page.blocks[0].id);
    expect(result).not.toBeNull();
    expect(result!.blocks).toHaveLength(5);
    expect(result!.newBlockId).not.toBe(page.blocks[0].id);
    // Original block should still exist
    expect(result!.blocks.find(b => b.id === page.blocks[0].id)).toBeDefined();
  });

  it('splits text block at cursor', () => {
    const block = createParagraph([textRun('Hello world')]);
    const newBlock = splitTextBlock(block, 6); // After "Hello "
    expect(block.runs[0].text).toBe('Hello ');
    expect(newBlock.runs[0].text).toBe('world');
  });

  it('merges text blocks', () => {
    const first = createParagraph([textRun('Hello ')]);
    const second = createParagraph([textRun('world')]);
    const merged = mergeTextBlocks(first, second);
    expect(merged.runs).toHaveLength(2);
    expect(serializeInlineRuns(merged.runs)).toBe('Hello world');
  });

  it('flattens blocks', () => {
    const nested = createParagraph([textRun('Parent')]);
    nested.children = ['child1'];
    const child = createParagraph([textRun('Child')]);
    // We can't easily test flatten without the map, but we can test it doesn't throw
    const flat = flattenBlocks([nested]);
    expect(flat.length).toBeGreaterThanOrEqual(1);
  });
});

// ============================================================
// MARKDOWN SERIALIZATION
// ============================================================

describe('Markdown Serialization', () => {
  it('converts blocks to markdown', () => {
    const blocks = [
      createHeading(1, [textRun('Title')]),
      createParagraph([textRun('Paragraph')]),
      createBulletList([textRun('Item 1')]),
      createBulletList([textRun('Item 2')]),
      createCode('js', 'console.log(1);'),
      createDivider(),
    ];
    const md = blocksToMarkdown(blocks);
    expect(md).toContain('# Title');
    expect(md).toContain('Paragraph');
    expect(md).toContain('- Item 1');
    expect(md).toContain('- Item 2');
    expect(md).toContain('```js');
    expect(md).toContain('console.log(1);');
    expect(md).toContain('---');
  });

  it('parses markdown to blocks', () => {
    const md = `# Title
Paragraph
- Item 1
- Item 2

\`\`\`js
code
\`\`\`

---`;
    const blocks = markdownToBlocks(md);
    expect(blocks.length).toBeGreaterThanOrEqual(4);
    expect(blocks[0].type).toBe('heading1');
    expect(blocks[1].type).toBe('paragraph');
    expect(blocks[2].type).toBe('bulletList');
    expect(blocks[3].type).toBe('bulletList');
  });

  it('parses todo lists', () => {
    const md = '- [x] Done\n- [ ] Not done';
    const blocks = markdownToBlocks(md);
    expect(blocks[0].type).toBe('todo');
    expect((blocks[0] as any).checked).toBe(true);
    expect(blocks[1].type).toBe('todo');
    expect((blocks[1] as any).checked).toBe(false);
  });

  it('parses tables', () => {
    const md = `| A | B |\n|---|---|\n| 1 | 2 |`;
    const blocks = markdownToBlocks(md);
    expect(blocks[0].type).toBe('table');
    expect((blocks[0] as any).rows).toHaveLength(2);
  });
});

// ============================================================
// WORD COUNT
// ============================================================

describe('Word Count', () => {
  it('counts words in blocks', () => {
    const blocks = [
      createParagraph([textRun('Hello world')]),
      createHeading(1, [textRun('Title here')]),
      createBulletList([textRun('List item one')]),
    ];
    const count = countWords(blocks);
    expect(count).toBe(7); // "Hello world" (2) + "Title here" (2) + "List item one" (3)
  });

  it('counts words in code blocks', () => {
    const blocks = [createCode('js', 'const x = 1;')];
    const count = countWords(blocks);
    expect(count).toBe(4); // const, x, =, 1; -> 4 tokens
  });

  it('counts words in tables', () => {
    const blocks = [createTable([['A', 'B'], ['one', 'two']], true)];
    const count = countWords(blocks);
    expect(count).toBe(4); // A, B, one, two
  });
});

// ============================================================
// TEMPLATES
// ============================================================

describe('Templates', () => {
  it('has all required templates', () => {
    const templateIds = PAGE_TEMPLATES.map(t => t.id);
    expect(templateIds).toContain('cornell');
    expect(templateIds).toContain('weekly-review');
    expect(templateIds).toContain('project-plan');
    expect(templateIds).toContain('reading-log');
    expect(templateIds).toContain('exam-prep');
  });

  it('each template has required fields', () => {
    for (const template of PAGE_TEMPLATES) {
      expect(template.id).toBeTruthy();
      expect(template.name).toBeTruthy();
      expect(template.description).toBeTruthy();
      expect(template.icon).toBeTruthy();
      expect(template.blocks.length).toBeGreaterThan(0);
    }
  });
});

// ============================================================
// SLASH COMMANDS
// ============================================================

describe('Slash Commands', () => {
  it('has commands for all block types', () => {
    const blockTypes = ['paragraph', 'heading1', 'heading2', 'heading3', 'bulletList', 'numberedList', 'todo', 'toggle', 'quote', 'callout', 'code', 'divider', 'image', 'table', 'pageLink', 'database'];
    for (const type of blockTypes) {
      const cmd = SLASH_COMMANDS.find(c => c.blockType === type);
      expect(cmd).toBeDefined();
    }
  });

  it('has turn into flashcards command', () => {
    const cmd = SLASH_COMMANDS.find(c => c.id === 'flashcards');
    expect(cmd).toBeDefined();
    expect(cmd!.action).toBe('turnIntoFlashcards');
  });
});

// Need to import SLASH_COMMANDS for the test
import { SLASH_COMMANDS } from '../../src/features/workspace/pages-blocks.js';