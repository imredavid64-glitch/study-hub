/**
 * Unit tests for library feature pure logic.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  detectContentType,
  findDuplicates,
  itemKey,
  sortSets,
  filterSetsByType,
  searchSets,
  computeSetStats,
  formatItemCount,
  LANGUAGES,
  findLanguage,
  languageOptionsHtml,
  contentTypeRadiosHtml,
  contentTypeInfoHtml,
  masteryRingHtml,
  editorRowHtml,
  importPreviewRowHtml,
  imageImportCardHtml,
  setCardHtml,
  setListItemHtml,
} from '../../src/features/library/helpers.js';
import { newItem, type StudySet, type StudyItem, CONTENT_TYPES, contentInfo } from '../../src/core/library.js';
import { mastery } from '../../src/core/mastery.js';

describe('library helpers', () => {
  const mockItems: StudyItem[] = [
    newItem({ prompt: 'hello', answer: 'hola' }),
    newItem({ prompt: 'world', answer: 'mundo' }),
    newItem({ prompt: 'test', answer: 'prueba', example: 'example sentence' }),
    newItem({ prompt: 'duplicate', answer: 'duplicado' }),
    newItem({ prompt: 'duplicate', answer: 'duplicado' }), // duplicate
  ];

  const mockSet: StudySet = {
    id: 'set1',
    title: 'Test Set',
    type: 'vocab',
    items: mockItems,
    source: 'manual',
    createdAt: 1000,
    updatedAt: 2000,
  };

  const mockSets: StudySet[] = [
    { ...mockSet, id: 'set1', title: 'Alpha Set', updatedAt: 1000, items: [mockItems[0], mockItems[1]] },
    { ...mockSet, id: 'set2', title: 'Beta Set', updatedAt: 3000, items: [mockItems[0]] },
    { ...mockSet, id: 'set3', title: 'Gamma Set', updatedAt: 2000, type: 'language', items: [mockItems[0], mockItems[1], mockItems[2]] },
  ];

  describe('detectContentType', () => {
    it('returns images when half items have images', () => {
      const items = [
        newItem({ prompt: '', answer: 'a', imageId: 'img1' }),
        newItem({ prompt: '', answer: 'b', imageId: 'img2' }),
        newItem({ prompt: 'c', answer: 'd' }),
      ];
      expect(detectContentType(items)).toBe('images');
    });

    it('returns code when items contain code fences', () => {
      const items = [
        newItem({ prompt: '```js\ncode\n```', answer: 'output' }),
      ];
      expect(detectContentType(items)).toBe('code');
    });

    it('returns math when items contain math symbols', () => {
      const items = [
        newItem({ prompt: '√2', answer: '1.414' }),
      ];
      expect(detectContentType(items)).toBe('math');
    });

    it('returns vocab as default', () => {
      const items = [
        newItem({ prompt: 'hello', answer: 'hola' }),
      ];
      expect(detectContentType(items)).toBe('vocab');
    });
  });

  describe('itemKey', () => {
    it('normalizes case and whitespace', () => {
      const item = newItem({ prompt: '  Hello  ', answer: '  World  ' });
      expect(itemKey(item)).toBe('hello|world');
    });
  });

  describe('findDuplicates', () => {
    it('finds duplicate items', () => {
      const dupes = findDuplicates(mockItems);
      expect(dupes.size).toBe(1);
      const indices = dupes.get('duplicate|duplicado');
      expect(indices).toEqual([3, 4]);
    });

    it('returns empty map for unique items', () => {
      const unique = [mockItems[0], mockItems[1], mockItems[2]];
      expect(findDuplicates(unique).size).toBe(0);
    });
  });

  describe('sortSets', () => {
    it('sorts by recent (updatedAt desc)', () => {
      const sorted = sortSets(mockSets, 'recent');
      expect(sorted[0].id).toBe('set2'); // updatedAt: 3000
      expect(sorted[1].id).toBe('set3'); // updatedAt: 2000
      expect(sorted[2].id).toBe('set1'); // updatedAt: 1000
    });

    it('sorts by A-Z', () => {
      const sorted = sortSets(mockSets, 'az');
      expect(sorted[0].title).toBe('Alpha Set');
      expect(sorted[1].title).toBe('Beta Set');
      expect(sorted[2].title).toBe('Gamma Set');
    });

    it('sorts by size (item count desc)', () => {
      const sorted = sortSets(mockSets, 'size');
      expect(sorted[0].id).toBe('set3'); // 3 items
      expect(sorted[1].id).toBe('set1'); // 2 items
      expect(sorted[2].id).toBe('set2'); // 1 item
    });
  });

  describe('filterSetsByType', () => {
    it('returns all when type is all', () => {
      expect(filterSetsByType(mockSets, 'all').length).toBe(3);
    });

    it('filters by specific type', () => {
      const filtered = filterSetsByType(mockSets, 'vocab');
      expect(filtered.length).toBe(2);
      expect(filtered.every(s => s.type === 'vocab')).toBe(true);
    });

    it('returns empty for non-matching type', () => {
      const filtered = filterSetsByType(mockSets, 'math');
      expect(filtered.length).toBe(0);
    });
  });

  describe('searchSets', () => {
    it('returns all for empty query', () => {
      expect(searchSets(mockSets, '').length).toBe(3);
    });

    it('searches by title', () => {
      const results = searchSets(mockSets, 'alpha');
      expect(results.length).toBe(1);
      expect(results[0].title).toBe('Alpha Set');
    });

    it('searches by subject', () => {
      const withSubject = mockSets.map(s => ({ ...s, subject: s.id === 'set1' ? 'Biology' : 'Chemistry' }));
      const results = searchSets(withSubject, 'biology');
      expect(results.length).toBe(1);
    });

    it('searches by item prompt/answer', () => {
      // Create sets with different items to test search
      const setA: StudySet = { ...mockSet, id: 'setA', title: 'Set A', items: [newItem({ prompt: 'hello world', answer: 'hola mundo' })] };
      const setB: StudySet = { ...mockSet, id: 'setB', title: 'Set B', items: [newItem({ prompt: 'goodbye', answer: 'adios' })] };
      const setC: StudySet = { ...mockSet, id: 'setC', title: 'Set C', items: [newItem({ prompt: 'hello there', answer: 'hi' })] };
      const results = searchSets([setA, setB, setC], 'hello');
      expect(results.length).toBe(2);
      expect(results.map(r => r.id).sort()).toEqual(['setA', 'setC']);
    });
  });

  describe('computeSetStats', () => {
    it('computes correct stats', () => {
      const stats = computeSetStats(mockSet);
      expect(stats.totalChars).toBeGreaterThan(0);
      expect(stats.avgPromptLen).toBeGreaterThan(0);
      expect(stats.avgAnswerLen).toBeGreaterThan(0);
      expect(stats.withExamples).toBe(1);
      expect(stats.withImages).toBe(0);
      expect(stats.withHints).toBe(0);
      expect(stats.withExplanations).toBe(0);
    });

    it('counts images', () => {
      const setWithImages: StudySet = {
        ...mockSet,
        items: [
          newItem({ prompt: 'a', answer: 'b', imageId: 'img1' }),
          newItem({ prompt: 'c', answer: 'd' }),
        ],
      };
      expect(computeSetStats(setWithImages).withImages).toBe(1);
    });
  });

  describe('formatItemCount', () => {
    it('singular for 1', () => {
      expect(formatItemCount(1)).toBe('1 item');
    });

    it('plural for others', () => {
      expect(formatItemCount(0)).toBe('0 items');
      expect(formatItemCount(5)).toBe('5 items');
    });
  });

  describe('LANGUAGES', () => {
    it('contains expected languages', () => {
      expect(LANGUAGES.some(l => l.tag === 'en-US')).toBe(true);
      expect(LANGUAGES.some(l => l.tag === 'es-ES')).toBe(true);
      expect(LANGUAGES.some(l => l.tag === 'ja-JP')).toBe(true);
      expect(LANGUAGES.length).toBeGreaterThan(10);
    });
  });

  describe('findLanguage', () => {
    it('finds exact match', () => {
      const lang = findLanguage('es-ES');
      expect(lang.tag).toBe('es-ES');
      expect(lang.label).toBe('Spanish (Spain)');
    });

    it('falls back to English for unknown', () => {
      const lang = findLanguage('xx-XX');
      expect(lang.tag).toBe('en-US');
    });
  });

  describe('languageOptionsHtml', () => {
    it('generates options with selected', () => {
      const html = languageOptionsHtml('es-ES');
      expect(html).toContain('value="es-ES" selected');
      expect(html).toContain('Spanish (Spain)');
    });

    it('generates options without selected', () => {
      const html = languageOptionsHtml();
      expect(html).not.toContain('selected');
    });
  });

  describe('contentTypeRadiosHtml', () => {
    it('generates radio group', () => {
      const html = contentTypeRadiosHtml('vocab', 'test-type');
      expect(html).toContain('name="test-type"');
      expect(html).toContain('value="vocab" checked');
      expect(html).toContain('value="language"');
      // Only vocab should be checked (count " checked" with space prefix)
      const checkedCount = (html.match(/ checked/g) || []).length;
      expect(checkedCount).toBe(1);
    });
  });

  describe('contentTypeInfoHtml', () => {
    it('generates info card', () => {
      const html = contentTypeInfoHtml('vocab');
      expect(html).toContain('Vocabulary');
      expect(html).toContain('spell-check');
      expect(html).toContain('Words with meanings');
    });
  });

  describe('masteryRingHtml', () => {
    it('generates SVG with correct colors', () => {
      const html = masteryRingHtml(100);
      expect(html).toContain('var(--color-success)');

      const html2 = masteryRingHtml(0);
      expect(html2).toContain('var(--color-danger)');

      const html3 = masteryRingHtml(50);
      expect(html3).toContain('var(--color-warning)');

      const html4 = masteryRingHtml(80);
      expect(html4).toContain('var(--color-accent)');
    });

    it('clamps to 0-100', () => {
      expect(masteryRingHtml(-10)).toContain('var(--color-danger)');
      expect(masteryRingHtml(150)).toContain('var(--color-success)');
    });
  });

  describe('editorRowHtml', () => {
    it('generates row with all fields', () => {
      const item = newItem({ prompt: 'test', answer: 'respuesta', example: 'ejemplo', hint: 'pista', explanation: 'explicación', distractors: ['a', 'b'] });
      const info = contentInfo('vocab');
      const html = editorRowHtml(item, 0, info);
      expect(html).toContain('data-index="0"');
      expect(html).toContain('test');
      expect(html).toContain('respuesta');
      expect(html).toContain('ejemplo');
      expect(html).toContain('pista');
      expect(html).toContain('explicación');
      expect(html).toContain('a, b');
    });

    it('shows image when imageId present', () => {
      const item = newItem({ prompt: '', answer: 'label', imageId: 'img123' });
      const info = contentInfo('images');
      const html = editorRowHtml(item, 0, info);
      expect(html).toContain('data-blob="img123"');
      expect(html).toContain('data-remove-image');
    });

    it('shows add image button when no image', () => {
      const item = newItem({ prompt: 'test', answer: 'respuesta' });
      const info = contentInfo('vocab');
      const html = editorRowHtml(item, 0, info);
      expect(html).toContain('data-add-image');
    });

    it('disables up button for first row', () => {
      const item = newItem({ prompt: 'test', answer: 'respuesta' });
      const info = contentInfo('vocab');
      const html = editorRowHtml(item, 0, info);
      expect(html).toContain('data-action="up"');
      expect(html).toContain('disabled');
    });
  });

  describe('importPreviewRowHtml', () => {
    it('generates preview row', () => {
      const item = newItem({ prompt: 'test', answer: 'respuesta', example: 'ejemplo' });
      const info = contentInfo('vocab');
      const html = importPreviewRowHtml(item, 0, info);
      expect(html).toContain('data-index="0"');
      expect(html).toContain('test');
      expect(html).toContain('respuesta');
      expect(html).toContain('ejemplo');
      expect(html).toContain('data-action="remove"');
    });
  });

  describe('imageImportCardHtml', () => {
    beforeEach(() => {
      // Mock URL.createObjectURL for jsdom
      vi.stubGlobal('URL', {
        createObjectURL: vi.fn(() => 'blob:mock-url'),
        revokeObjectURL: vi.fn(),
      });
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('generates image card with preview', () => {
      const file = new File([''], 'test.png', { type: 'image/png' });
      const html = imageImportCardHtml(file, 0, 'Test Image');
      expect(html).toContain('data-index="0"');
      expect(html).toContain('Test Image');
      expect(html).toContain('data-action="remove"');
      expect(html).toContain('data-label');
      expect(html).toContain('blob:mock-url');
    });
  });

  describe('setCardHtml', () => {
    it('generates set card with actions', () => {
      const onAction = vi.fn();
      const html = setCardHtml(mockSet, 75, 3, onAction);
      expect(html).toContain('Test Set');
      expect(html).toContain('Vocabulary');
      expect(html).toContain('5 items');
      expect(html).toContain('75%');
      expect(html).toContain('3 due');
      expect(html).toContain('data-action="study"');
      expect(html).toContain('data-action="mastery"');
      expect(html).toContain('data-action="arcade"');
      expect(html).toContain('data-action="speak"');
      expect(html).toContain('data-action="edit"');
      expect(html).toContain('data-action="duplicate"');
      expect(html).toContain('data-action="export"');
      expect(html).toContain('data-action="delete"');
    });
  });

  describe('setListItemHtml', () => {
    it('generates compact list item', () => {
      const html = setListItemHtml(mockSet, 75, 3);
      expect(html).toContain('Test Set');
      expect(html).toContain('Vocabulary');
      expect(html).toContain('5 items');
      expect(html).toContain('75%');
      expect(html).toContain('3 due');
    });
  });
});

describe('library integration with mastery', () => {
  it('computes mastery summary correctly', async () => {
    const set: StudySet = {
      id: 'test-set-mastery',
      title: 'Test',
      type: 'vocab',
      items: [
        newItem({ prompt: 'a', answer: 'b' }),
        newItem({ prompt: 'c', answer: 'd' }),
        newItem({ prompt: 'e', answer: 'f' }),
      ],
      source: 'manual',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    const recs = await mastery.load(set.id);
    // Initially all new
    let summary = mastery.summary(set, recs);
    expect(summary.total).toBe(3);
    expect(summary.new).toBe(3);
    expect(summary.percent).toBe(0);
    expect(summary.due).toBe(0);

    // Record some answers
    await mastery.record(set.id, set.items[0].id, { correct: true });
    await mastery.record(set.id, set.items[1].id, { correct: false });

    const recs2 = await mastery.load(set.id);
    summary = mastery.summary(set, recs2);
    expect(summary.total).toBe(3);
    // After: item 0 (correct) → box 1, item 1 (wrong) → box 0 but seen=1, item 2 (unseen) → new
    // stage logic: seen=0 → new, box>=2 → reviewing, box>=5 → mastered, else learning
    // So both item 0 (box 1) and item 1 (box 0, seen>0) are "learning"
    expect(summary.learning).toBe(2);
    expect(summary.new).toBe(1); // only item 2 is unseen
    expect(summary.percent).toBeGreaterThan(0);
  });
});