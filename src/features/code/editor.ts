/**
 * Editor helpers: line-number gutter sync, Tab/Shift-Tab indent,
 * auto-indent on Enter, bracket auto-close, lightweight syntax highlight overlay.
 * Pure logic, no DOM dependencies.
 */

export interface EditorState {
  value: string;
  cursorStart: number;
  cursorEnd: number;
}

/**
 * Insert text at cursor position(s), handling multiple cursors/selections.
 * Returns new value and new cursor position.
 */
export function insertAtCursor(
  state: EditorState,
  text: string
): { value: string; cursor: number } {
  const { value, cursorStart, cursorEnd } = state;
  const start = Math.min(cursorStart, cursorEnd);
  const end = Math.max(cursorStart, cursorEnd);
  const newValue = value.slice(0, start) + text + value.slice(end);
  const newCursor = start + text.length;
  return { value: newValue, cursor: newCursor };
}

/**
 * Handle Tab key: indent selected lines or insert tab at cursor.
 */
export function handleTab(
  state: EditorState,
  shiftKey: boolean,
  tabSize = 2
): { value: string; cursorStart: number; cursorEnd: number } {
  const { value, cursorStart, cursorEnd } = state;
  const start = Math.min(cursorStart, cursorEnd);
  const end = Math.max(cursorStart, cursorEnd);

  if (shiftKey) {
    // Shift+Tab: unindent selected lines
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const lineEnd = value.indexOf('\n', end);
    const actualEnd = lineEnd === -1 ? value.length : lineEnd;

    const before = value.slice(0, lineStart);
    const selected = value.slice(lineStart, actualEnd);
    const after = value.slice(actualEnd);

    const lines = selected.split('\n');
    const unindented = lines
      .map(line => {
        if (line.startsWith(' '.repeat(tabSize))) {
          return line.slice(tabSize);
        }
        if (line.startsWith('\t')) {
          return line.slice(1);
        }
        return line;
      })
      .join('\n');

    const newValue = before + unindented + after;
    const newStart = lineStart;
    const newEnd = lineStart + unindented.length;
    return { value: newValue, cursorStart: newStart, cursorEnd: newEnd };
  }

  if (start === end) {
    // No selection: insert spaces
    const spaces = ' '.repeat(tabSize);
    const { value: newValue, cursor } = insertAtCursor(state, spaces);
    return { value: newValue, cursorStart: cursor, cursorEnd: cursor };
  }

  // Selection: indent each line
  const lineStart = value.lastIndexOf('\n', start - 1) + 1;
  const lineEnd = value.indexOf('\n', end);
  const actualEnd = lineEnd === -1 ? value.length : lineEnd;

  const before = value.slice(0, lineStart);
  const selected = value.slice(lineStart, actualEnd);
  const after = value.slice(actualEnd);

  const indent = ' '.repeat(tabSize);
  const indented = selected
    .split('\n')
    .map(line => indent + line)
    .join('\n');

  const newValue = before + indented + after;
  const newStart = lineStart;
  const newEnd = lineStart + indented.length;
  return { value: newValue, cursorStart: newStart, cursorEnd: newEnd };
}

/**
 * Handle Enter key: auto-indent based on previous line.
 */
export function handleEnter(
  state: EditorState,
  tabSize = 2
): { value: string; cursorStart: number; cursorEnd: number } {
  const { value, cursorStart, cursorEnd } = state;
  const pos = Math.min(cursorStart, cursorEnd);

  // Find start of current line
  const lineStart = value.lastIndexOf('\n', pos - 1) + 1;
  const currentLine = value.slice(lineStart, pos);

  // Calculate indent from current line
  let indent = '';
  for (const ch of currentLine) {
    if (ch === ' ' || ch === '\t') indent += ch;
    else break;
  }

  // Check if we should add extra indent (e.g., after { or :)
  const trimmed = currentLine.trim();
  const endsWithOpen = /[{([]$/.test(trimmed) || /:\s*$/.test(trimmed);
  if (endsWithOpen) {
    indent += ' '.repeat(tabSize * 2); // Double indent for blocks
  }

  const newValue = value.slice(0, pos) + '\n' + indent + value.slice(pos);
  const newCursor = pos + 1 + indent.length;
  return { value: newValue, cursorStart: newCursor, cursorEnd: newCursor };
}

/**
 * Bracket auto-close pairs.
 */
const BRACKET_PAIRS: Record<string, string> = {
  '(': ')',
  '[': ']',
  '{': '}',
  '"': '"',
  "'": "'",
  '`': '`',
};


/**
 * Handle typing a bracket: auto-close if appropriate.
 */
export function handleBracket(
  state: EditorState,
  bracket: string
): { value: string; cursorStart: number; cursorEnd: number } | null {
  const closing = BRACKET_PAIRS[bracket];
  if (!closing) return null;

  const { value, cursorStart, cursorEnd } = state;
  const pos = Math.min(cursorStart, cursorEnd);

  // If there's a selection, wrap it
  if (cursorStart !== cursorEnd) {
    const start = Math.min(cursorStart, cursorEnd);
    const end = Math.max(cursorStart, cursorEnd);
    const selected = value.slice(start, end);
    const newValue = value.slice(0, start) + bracket + selected + closing + value.slice(end);
    const newCursor = start + bracket.length + selected.length + closing.length;
    return { value: newValue, cursorStart: newCursor, cursorEnd: newCursor };
  }

  // No selection: check if next char is the closing bracket (skip over it)
  const nextChar = value[pos];
  if (nextChar === closing) {
    return { value: value, cursorStart: pos + 1, cursorEnd: pos + 1 };
  }

  // Insert opening + closing, place cursor between
  const newValue = value.slice(0, pos) + bracket + closing + value.slice(pos);
  return { value: newValue, cursorStart: pos + 1, cursorEnd: pos + 1 };
}

/**
 * Handle Backspace: remove auto-closed pairs if cursor is between them.
 */
export function handleBackspace(
  state: EditorState
): { value: string; cursorStart: number; cursorEnd: number } | null {
  const { value, cursorStart, cursorEnd } = state;
  const pos = Math.min(cursorStart, cursorEnd);

  if (pos === 0) return null;
  if (cursorStart !== cursorEnd) return null; // selection handled by browser

  const prevChar = value[pos - 1];
  const nextChar = value[pos];

  // Check if we're between a matching pair
  const opening = Object.keys(BRACKET_PAIRS).find(k => BRACKET_PAIRS[k] === nextChar);
  if (opening && prevChar === opening) {
    // Remove both brackets
    const newValue = value.slice(0, pos - 1) + value.slice(pos + 1);
    return { value: newValue, cursorStart: pos - 1, cursorEnd: pos - 1 };
  }

  return null;
}

/**
 * Split text into lines, preserving empty lines.
 */
export function splitLines(text: string): string[] {
  return text.split('\n');
}

/**
 * Get line and column (1-based) from character offset.
 */
export function offsetToLineCol(text: string, offset: number): { line: number; col: number } {
  let line = 1;
  let col = 1;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text[i] === '\n') {
      line++;
      col = 1;
    } else {
      col++;
    }
  }
  return { line, col };
}

/**
 * Get character offset from line and column (1-based).
 */
export function lineColToOffset(text: string, line: number, col: number): number {
  let currentLine = 1;
  let offset = 0;
  while (offset < text.length && currentLine < line) {
    if (text[offset] === '\n') currentLine++;
    offset++;
  }
  return Math.min(offset + col - 1, text.length);
}

/**
 * Lightweight syntax highlighting for HTML/CSS/JS.
 * Returns array of { text, className } spans for a single line.
 */
export interface HighlightSpan {
  text: string;
  className: string;
}

const JS_KEYWORDS = new Set([
  'const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while',
  'do', 'switch', 'case', 'default', 'break', 'continue', 'try', 'catch',
  'finally', 'throw', 'new', 'this', 'super', 'class', 'extends', 'import',
  'export', 'from', 'async', 'await', 'yield', 'typeof', 'instanceof',
  'delete', 'void', 'in', 'of', 'null', 'undefined', 'true', 'false',
  'console', 'log', 'document', 'window', 'Math', 'Array', 'Object',
  'String', 'Number', 'Boolean', 'Promise', 'setTimeout', 'setInterval',
]);

const CSS_KEYWORDS = new Set([
  'color', 'background', 'border', 'margin', 'padding', 'display', 'flex',
  'grid', 'position', 'top', 'right', 'bottom', 'left', 'width', 'height',
  'font-size', 'font-weight', 'text-align', 'justify-content', 'align-items',
  'gap', 'overflow', 'opacity', 'transform', 'transition', 'animation',
  'box-shadow', 'border-radius', 'cursor', 'pointer-events', 'z-index',
  'px', 'em', 'rem', '%', 'vh', 'vw', 'auto', 'none', 'block', 'inline',
  'flex', 'grid', 'relative', 'absolute', 'fixed', 'sticky',
]);

const HTML_TAGS = new Set([
  'html', 'head', 'body', 'div', 'span', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'a', 'img', 'ul', 'ol', 'li', 'table', 'tr', 'td', 'th', 'thead', 'tbody',
  'form', 'input', 'button', 'select', 'option', 'textarea', 'label',
  'script', 'style', 'link', 'meta', 'title', 'header', 'footer', 'main',
  'section', 'article', 'aside', 'nav', 'canvas',
]);

function highlightJS(line: string): HighlightSpan[] {
  const spans: HighlightSpan[] = [];
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === '/' && line[i + 1] === '/') {
      spans.push({ text: line.slice(i), className: 'hl-comment' });
      break;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      let j = i + 1;
      let escaped = false;
      while (j < line.length) {
        if (line[j] === '\\') escaped = !escaped;
        else if (line[j] === quote && !escaped) break;
        else escaped = false;
        j++;
      }
      spans.push({ text: line.slice(i, j + 1), className: 'hl-string' });
      i = j + 1;
      continue;
    }
    if (/\d/.test(ch)) {
      let j = i;
      while (j < line.length && /[\d.]/.test(line[j])) j++;
      spans.push({ text: line.slice(i, j), className: 'hl-number' });
      i = j;
      continue;
    }
    if (/[a-zA-Z_$]/.test(ch)) {
      let j = i;
      while (j < line.length && /[a-zA-Z0-9_$]/.test(line[j])) j++;
      const word = line.slice(i, j);
      if (JS_KEYWORDS.has(word)) {
        spans.push({ text: word, className: 'hl-keyword' });
      } else if (word.match(/^[A-Z]/)) {
        spans.push({ text: word, className: 'hl-type' });
      } else {
        spans.push({ text: word, className: 'hl-ident' });
      }
      i = j;
      continue;
    }
    if (/[{}()[\];,.]/.test(ch)) {
      spans.push({ text: ch, className: 'hl-punct' });
      i++;
      continue;
    }
    if (/[=+\-*/<>!&|?:]/.test(ch)) {
      let j = i;
      while (j < line.length && /[=+\-*/<>!&|?:]/.test(line[j])) j++;
      spans.push({ text: line.slice(i, j), className: 'hl-op' });
      i = j;
      continue;
    }
    spans.push({ text: ch, className: '' });
    i++;
  }
  return spans;
}

function highlightCSS(line: string): HighlightSpan[] {
  const spans: HighlightSpan[] = [];
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === '/' && line[i + 1] === '*') {
      let j = i + 2;
      while (j < line.length && !(line[j - 1] === '*' && line[j] === '/')) j++;
      spans.push({ text: line.slice(i, j + 1), className: 'hl-comment' });
      i = j + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      while (j < line.length && line[j] !== quote) j++;
      spans.push({ text: line.slice(i, j + 1), className: 'hl-string' });
      i = j + 1;
      continue;
    }
    if (/\d/.test(ch)) {
      let j = i;
      while (j < line.length && /[\d.%]/.test(line[j])) j++;
      spans.push({ text: line.slice(i, j), className: 'hl-number' });
      i = j;
      continue;
    }
    if (/[a-zA-Z-]/.test(ch)) {
      let j = i;
      while (j < line.length && /[a-zA-Z0-9-]/.test(line[j])) j++;
      const word = line.slice(i, j);
      // Check if next non-whitespace char is ':'
      let k = j;
      while (k < line.length && /\s/.test(line[k])) k++;
      const isProperty = k < line.length && line[k] === ':';
      if (CSS_KEYWORDS.has(word)) {
        spans.push({ text: word, className: 'hl-keyword' });
      } else if (isProperty) {
        spans.push({ text: word, className: 'hl-property' });
      } else {
        spans.push({ text: word, className: 'hl-value' });
      }
      i = j;
      continue;
    }
    if (/[{}():;,]/.test(ch)) {
      spans.push({ text: ch, className: 'hl-punct' });
      i++;
      continue;
    }
    spans.push({ text: ch, className: '' });
    i++;
  }
  return spans;
}

function highlightHTML(line: string): HighlightSpan[] {
  const spans: HighlightSpan[] = [];
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === '<') {
      let j = i;
      while (j < line.length && line[j] !== '>') j++;
      if (j < line.length) j++;
      const tag = line.slice(i, j);
      const tagNameMatch = tag.match(/<\/?([a-zA-Z0-9-]+)/);
      if (tagNameMatch && HTML_TAGS.has(tagNameMatch[1].toLowerCase())) {
        spans.push({ text: tag, className: 'hl-tag' });
      } else {
        spans.push({ text: tag, className: 'hl-tag' });
      }
      i = j;
      continue;
    }
    if (ch === '&') {
      let j = i;
      while (j < line.length && line[j] !== ';') j++;
      if (j < line.length) j++;
      spans.push({ text: line.slice(i, j), className: 'hl-entity' });
      i = j;
      continue;
    }
    spans.push({ text: ch, className: '' });
    i++;
  }
  return spans;
}

export type LanguageMode = 'html' | 'css' | 'js' | 'canvas';

export function highlightLine(line: string, mode: LanguageMode): HighlightSpan[] {
  switch (mode) {
    case 'js':
    case 'canvas':
      return highlightJS(line);
    case 'css':
      return highlightCSS(line);
    case 'html':
      return highlightHTML(line);
  }
}

/**
 * Build the full highlighted HTML for the editor overlay.
 */
export function buildHighlightedHTML(
  lines: string[],
  mode: LanguageMode
): string {
  return lines
    .map((line, i) => {
      const spans = highlightLine(line, mode);
      const lineNum = i + 1;
      const spanHTML = spans
        .map(s => (s.className ? `<span class="${s.className}">${escapeHTML(s.text)}</span>` : escapeHTML(s.text)))
        .join('');
      return `<div class="code-line" data-line="${lineNum}"><span class="line-num">${lineNum}</span>${spanHTML}</div>`;
    })
    .join('');
}

function escapeHTML(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Sync scroll position between textarea and line-number gutter.
 */
export function syncScroll(textarea: HTMLTextAreaElement, gutter: HTMLElement): void {
  gutter.scrollTop = textarea.scrollTop;
}