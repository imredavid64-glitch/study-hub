import { describe, it, expect } from 'vitest';
import { isTypingTarget, isHelpShortcut, SHORTCUT_GROUPS } from '../../src/ui/shortcutsHelp.js';

function mockEl(tag: string, props: Record<string, unknown> = {}): HTMLElement {
  const el = document.createElement(tag);
  Object.assign(el, props);
  return el;
}

describe('isTypingTarget', () => {
  it('returns false for null', () => expect(isTypingTarget(null)).toBe(false));
  it('returns false for body', () => expect(isTypingTarget(document.body)).toBe(false));
  it('returns false for button', () => expect(isTypingTarget(mockEl('button'))).toBe(false));
  it('returns false for checkbox', () => expect(isTypingTarget(mockEl('input', { type: 'checkbox' }))).toBe(false));
  it('returns false for radio', () => expect(isTypingTarget(mockEl('input', { type: 'radio' }))).toBe(false));
  it('returns false for range', () => expect(isTypingTarget(mockEl('input', { type: 'range' }))).toBe(false));
  it('returns false for submit', () => expect(isTypingTarget(mockEl('input', { type: 'submit' }))).toBe(false));
  it('returns false for file', () => expect(isTypingTarget(mockEl('input', { type: 'file' }))).toBe(false));
  it('returns true for text input', () => expect(isTypingTarget(mockEl('input', { type: 'text' }))).toBe(true));
  it('returns true for textarea', () => expect(isTypingTarget(mockEl('textarea'))).toBe(true));
  it('returns true for select', () => expect(isTypingTarget(mockEl('select'))).toBe(true));
  it('returns true for contenteditable', () => expect(isTypingTarget(mockEl('div', { isContentEditable: true, contentEditable: 'true' }))).toBe(true));
});

describe('isHelpShortcut', () => {
  const base = { key: '?', ctrlKey: false, metaKey: false, altKey: false, isComposing: false, target: document.body };
  it('true for plain ?', () => expect(isHelpShortcut(base)).toBe(true));
  it('false when ctrl held', () => expect(isHelpShortcut({ ...base, ctrlKey: true })).toBe(false));
  it('false when meta held', () => expect(isHelpShortcut({ ...base, metaKey: true })).toBe(false));
  it('false when alt held', () => expect(isHelpShortcut({ ...base, altKey: true })).toBe(false));
  it('false when composing', () => expect(isHelpShortcut({ ...base, isComposing: true })).toBe(false));
  it('false when target is input', () => expect(isHelpShortcut({ ...base, target: mockEl('input', { type: 'text' }) })).toBe(false));
});

describe('SHORTCUT_GROUPS completeness', () => {
  it('has at least the seven groups we expect', () => {
    const titles = SHORTCUT_GROUPS.map(g => g.title);
    expect(titles).toContain('Anywhere');
    expect(titles).toContain('Flashcard review');
    expect(titles).toContain('Multiple choice');
    expect(titles).toContain('Video lessons');
    expect(titles).toContain('Whiteboard');
    expect(titles).toContain('Pages editor');
    expect(titles).toContain('Notes board');
    expect(titles).toContain('Notebook chat');
  });
  it('every item has keys and desc', () => {
    for (const g of SHORTCUT_GROUPS) for (const i of g.items) {
      expect(i.keys.length).toBeGreaterThan(0);
      expect(i.desc.length).toBeGreaterThan(0);
    }
  });
});