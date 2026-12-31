/**
 * Keyboard shortcuts help dialog, opened with "?" (when not typing in a field).
 * The list below mirrors handlers that actually exist in the app; keep it in
 * sync when adding a shortcut (src/main.ts, AppShell.ts, learn, mastery, path,
 * video, workspace/board.ts, workspace/pages-editor.ts, workspace/keep.ts).
 */
import { esc } from '../core/util.js';
import { openDialog } from './kit.js';

export interface ShortcutGroup {
  title: string;
  /** Where this applies, shown under the title. */
  where?: string;
  items: Array<{ keys: string[]; desc: string }>;
}

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Anywhere',
    items: [
      { keys: ['?'], desc: 'Show this help' },
      { keys: ['Ctrl/Cmd', 'K'], desc: 'Open the command palette' },
      { keys: ['Ctrl/Cmd', '1-9'], desc: 'Jump to tab 1-9 (Today, Plan, Coursework, Learn, Library, Mastery, Arcade, Warm-up, Question Banks)' },
      { keys: ['Esc'], desc: 'Close the open dialog or palette' },
    ],
  },
  {
    title: 'Flashcard review',
    where: 'Learn tab, cards mode',
    items: [
      { keys: ['R', 'Enter', 'Space'], desc: 'Reveal the answer' },
      { keys: ['1', '3', '5'], desc: 'Rate the card after revealing it' },
    ],
  },
  {
    title: 'Multiple choice',
    where: 'Mastery and Path sessions',
    items: [{ keys: ['1-4'], desc: 'Pick that answer' }],
  },
  {
    title: 'Video lessons',
    where: 'Video tab, watching a lesson',
    items: [
      { keys: ['Space'], desc: 'Play or pause' },
      { keys: ['Left', 'Right'], desc: 'Seek back or forward 5 seconds' },
      { keys: ['0-9'], desc: 'Jump to 0% - 90% of the video' },
    ],
  },
  {
    title: 'Whiteboard',
    where: 'Workspace tab, board (not while typing in a field)',
    items: [
      { keys: ['V', 'P', 'H', 'E'], desc: 'Select, pen, highlighter, eraser' },
      { keys: ['R', 'O', 'L', 'A'], desc: 'Rectangle, ellipse, line, arrow' },
      { keys: ['T', 'S', 'I'], desc: 'Text, sticky note, image' },
      { keys: ['Ctrl/Cmd', 'Z'], desc: 'Undo (add Shift to redo)' },
      { keys: ['Delete', 'Backspace'], desc: 'Delete the selected item' },
      { keys: ['Esc'], desc: 'Deselect' },
    ],
  },
  {
    title: 'Pages editor',
    where: 'Workspace tab, pages',
    items: [
      { keys: ['/'], desc: 'Open the block menu (at the start of a line)' },
      { keys: ['[', '['], desc: 'Link to another page' },
      { keys: ['Ctrl/Cmd', 'B / I / E / K'], desc: 'Bold, italic, code, link' },
      { keys: ['Tab', 'Shift+Tab'], desc: 'Indent or outdent the block' },
      { keys: ['Ctrl/Cmd', 'Shift', 'Up/Down'], desc: 'Move the block up or down' },
    ],
  },
  {
    title: 'Notes board',
    where: 'Workspace tab, Keep-style notes',
    items: [{ keys: ['Alt', 'Up/Down'], desc: 'Move the focused note earlier or later' }],
  },
  {
    title: 'Notebook chat',
    where: 'Notebooks tab',
    items: [
      { keys: ['Enter'], desc: 'Send your question' },
      { keys: ['Shift', 'Enter'], desc: 'New line' },
    ],
  },
];

/** True when the event target is somewhere the user types, so single-key shortcuts must stay out of the way. */
export function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable || el.contentEditable === 'true') return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    // Buttons, checkboxes and the like are not text entry.
    return !['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'file', 'color', 'image'].includes(type);
  }
  return false;
}

/** Should this keydown open the help dialog? ("?" is Shift+/ on most layouts, so Shift is allowed.) */
export function isHelpShortcut(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'isComposing' | 'target'>): boolean {
  return e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing && !isTypingTarget(e.target);
}

let openHandle: { close: () => void } | null = null;

function keyCap(k: string): string {
  return `<kbd class="inline-block min-w-[1.5rem] px-1.5 py-0.5 text-center text-xs font-mono rounded border border-[var(--color-border)] bg-[var(--color-accent-soft)] text-[var(--color-text)]">${esc(k)}</kbd>`;
}

/** Open the shortcuts dialog (no-op if it is already open). */
export function openShortcutsHelp(): void {
  if (openHandle) return;
  const d = openDialog('Keyboard shortcuts', {
    wide: true,
    onClose: () => {
      openHandle = null;
    },
  });
  openHandle = d;
  d.body.innerHTML = `
    <div class="grid gap-5 sm:grid-cols-2">
      ${SHORTCUT_GROUPS.map(
        g => `
        <section aria-label="${esc(g.title)}">
          <h3 class="text-sm font-semibold text-[var(--color-text)]">${esc(g.title)}</h3>
          ${g.where ? `<p class="text-xs text-[var(--color-muted)] mb-2">${esc(g.where)}</p>` : '<div class="mb-2"></div>'}
          <ul class="space-y-1.5">
            ${g.items
              .map(
                i => `<li class="flex flex-wrap items-start gap-x-2 gap-y-1 text-sm">
                  <span class="flex flex-wrap gap-1 shrink-0">${i.keys.map(keyCap).join('')}</span>
                  <span class="text-[var(--color-muted)] min-w-0">${esc(i.desc)}</span>
                </li>`,
              )
              .join('')}
          </ul>
        </section>`,
      ).join('')}
    </div>
    <div class="mt-5 pt-4 border-t border-[var(--color-border)] flex flex-wrap items-center justify-between gap-2">
      <p class="text-xs text-[var(--color-muted)]">Single-key shortcuts are ignored while you type in a field.</p>
      <button type="button" class="btn-secondary btn-sm" data-replay-tour data-autofocus>Replay quick tips</button>
    </div>`;
  (d.body.querySelector('[data-autofocus]') as HTMLElement | null)?.focus();
  d.body.querySelector('[data-replay-tour]')!.addEventListener('click', () => {
    d.close();
    void import('../features/tutorial/index.js').then(m => m.openTutorial());
  });
}
