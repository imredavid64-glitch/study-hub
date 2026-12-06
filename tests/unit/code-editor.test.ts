import { describe, it, expect } from 'vitest';
import {
  insertAtCursor,
  handleTab,
  handleEnter,
  handleBracket,
  handleBackspace,
  splitLines,
  offsetToLineCol,
  lineColToOffset,
  highlightLine,
  buildHighlightedHTML,
  type LanguageMode,
} from '../../src/features/code/editor';

describe('editor helpers', () => {
  describe('insertAtCursor', () => {
    it('inserts at cursor position', () => {
      const result = insertAtCursor({ value: 'hello', cursorStart: 2, cursorEnd: 2 }, 'XX');
      expect(result.value).toBe('heXXllo');
      expect(result.cursor).toBe(4);
    });

    it('replaces selection', () => {
      const result = insertAtCursor({ value: 'hello', cursorStart: 1, cursorEnd: 3 }, 'XX');
      expect(result.value).toBe('hXXlo');
      expect(result.cursor).toBe(3);
    });
  });

  describe('handleTab', () => {
    it('indents with spaces when no selection', () => {
      const result = handleTab({ value: 'line', cursorStart: 0, cursorEnd: 0 }, false, 2);
      expect(result.value).toBe('  line');
      expect(result.cursorStart).toBe(2);
    });

    it('indents selected lines', () => {
      const result = handleTab({ value: 'line1\nline2', cursorStart: 0, cursorEnd: 11 }, false, 2);
      expect(result.value).toBe('  line1\n  line2');
    });

    it('unindents with Shift+Tab', () => {
      const result = handleTab({ value: '  line1\n  line2', cursorStart: 0, cursorEnd: 13 }, true, 2);
      expect(result.value).toBe('line1\nline2');
    });
  });

  describe('handleEnter', () => {
    it('adds newline with same indent', () => {
      const result = handleEnter({ value: '  hello', cursorStart: 7, cursorEnd: 7 });
      expect(result.value).toBe('  hello\n  ');
      expect(result.cursorStart).toBe(10);
    });

    it('adds extra indent after {', () => {
      const result = handleEnter({ value: 'if (x) {', cursorStart: 9, cursorEnd: 9 });
      expect(result.value).toBe('if (x) {\n    ');
    });

    it('adds extra indent after :', () => {
      const result = handleEnter({ value: 'function foo():', cursorStart: 15, cursorEnd: 15 });
      expect(result.value).toBe('function foo():\n    ');
    });
  });

  describe('handleBracket', () => {
    it('auto-closes brackets', () => {
      const result = handleBracket({ value: '', cursorStart: 0, cursorEnd: 0 }, '(');
      expect(result?.value).toBe('()');
      expect(result?.cursorStart).toBe(1);
    });

    it('wraps selection', () => {
      const result = handleBracket({ value: 'hello', cursorStart: 0, cursorEnd: 5 }, '"');
      expect(result?.value).toBe('"hello"');
      expect(result?.cursorStart).toBe(7);
    });

    it('skips over existing closing bracket', () => {
      const result = handleBracket({ value: ')', cursorStart: 0, cursorEnd: 0 }, '(');
      expect(result?.value).toBe(')');
      expect(result?.cursorStart).toBe(1);
    });

    it('returns null for non-bracket keys', () => {
      const result = handleBracket({ value: '', cursorStart: 0, cursorEnd: 0 }, 'a');
      expect(result).toBeNull();
    });
  });

  describe('handleBackspace', () => {
    it('removes auto-closed pair', () => {
      const result = handleBackspace({ value: '()', cursorStart: 1, cursorEnd: 1 });
      expect(result?.value).toBe('');
      expect(result?.cursorStart).toBe(0);
    });

    it('returns null when not between pair', () => {
      const result = handleBackspace({ value: '(', cursorStart: 1, cursorEnd: 1 });
      expect(result).toBeNull();
    });

    it('returns null at start', () => {
      const result = handleBackspace({ value: 'hello', cursorStart: 0, cursorEnd: 0 });
      expect(result).toBeNull();
    });
  });

  describe('splitLines', () => {
    it('splits by newline', () => {
      expect(splitLines('a\nb\nc')).toEqual(['a', 'b', 'c']);
    });

    it('preserves empty lines', () => {
      expect(splitLines('a\n\nc')).toEqual(['a', '', 'c']);
    });
  });

  describe('offsetToLineCol', () => {
    it('calculates line and column', () => {
      expect(offsetToLineCol('hello\nworld', 0)).toEqual({ line: 1, col: 1 });
      expect(offsetToLineCol('hello\nworld', 5)).toEqual({ line: 1, col: 6 });
      expect(offsetToLineCol('hello\nworld', 6)).toEqual({ line: 2, col: 1 });
      expect(offsetToLineCol('hello\nworld', 11)).toEqual({ line: 2, col: 6 });
    });
  });

  describe('lineColToOffset', () => {
    it('calculates offset from line/col', () => {
      expect(lineColToOffset('hello\nworld', 1, 1)).toBe(0);
      expect(lineColToOffset('hello\nworld', 1, 6)).toBe(5);
      expect(lineColToOffset('hello\nworld', 2, 1)).toBe(6);
      expect(lineColToOffset('hello\nworld', 2, 6)).toBe(11);
    });
  });

  describe('highlightLine', () => {
    it('highlights JS keywords', () => {
      const spans = highlightLine('const x = 1', 'js');
      expect(spans.some(s => s.className === 'hl-keyword' && s.text === 'const')).toBe(true);
    });

    it('highlights JS strings', () => {
      const spans = highlightLine('"hello"', 'js');
      expect(spans.some(s => s.className === 'hl-string')).toBe(true);
    });

    it('highlights CSS properties', () => {
      const spans = highlightLine('my-property: value', 'css');
      expect(spans.some(s => s.className === 'hl-property')).toBe(true);
    });

    it('highlights HTML tags', () => {
      const spans = highlightLine('<div>hello</div>', 'html');
      expect(spans.some(s => s.className === 'hl-tag')).toBe(true);
    });
  });

  describe('buildHighlightedHTML', () => {
    it('generates line-numbered HTML', () => {
      const html = buildHighlightedHTML(['const x = 1', 'console.log(x)'], 'js');
      expect(html).toContain('data-line="1"');
      expect(html).toContain('data-line="2"');
      expect(html).toContain('line-num');
    });
  });
});