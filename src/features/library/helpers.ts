/**
 * Pure helper functions for the Library feature — testable logic without DOM dependencies.
 */
import type { StudySet, StudyItem, ContentType } from '../../core/library.js';
import { CONTENT_TYPES, contentInfo } from '../../core/library.js';
import { esc } from '../../core/util.js';

/** Available BCP-47 language tags for speech features. */
export const LANGUAGES: readonly { tag: string; label: string }[] = [
  { tag: 'en-US', label: 'English (US)' },
  { tag: 'en-GB', label: 'English (UK)' },
  { tag: 'es-ES', label: 'Spanish (Spain)' },
  { tag: 'es-MX', label: 'Spanish (Mexico)' },
  { tag: 'fr-FR', label: 'French (France)' },
  { tag: 'fr-CA', label: 'French (Canada)' },
  { tag: 'de-DE', label: 'German (Germany)' },
  { tag: 'it-IT', label: 'Italian (Italy)' },
  { tag: 'pt-BR', label: 'Portuguese (Brazil)' },
  { tag: 'pt-PT', label: 'Portuguese (Portugal)' },
  { tag: 'ja-JP', label: 'Japanese' },
  { tag: 'ko-KR', label: 'Korean' },
  { tag: 'zh-CN', label: 'Chinese (Simplified)' },
  { tag: 'zh-TW', label: 'Chinese (Traditional)' },
  { tag: 'ru-RU', label: 'Russian' },
  { tag: 'ar-SA', label: 'Arabic' },
  { tag: 'hi-IN', label: 'Hindi' },
  { tag: 'nl-NL', label: 'Dutch' },
  { tag: 'pl-PL', label: 'Polish' },
  { tag: 'tr-TR', label: 'Turkish' },
  { tag: 'sv-SE', label: 'Swedish' },
  { tag: 'da-DK', label: 'Danish' },
  { tag: 'fi-FI', label: 'Finnish' },
  { tag: 'no-NO', label: 'Norwegian' },
] as const;

/** Find a language by tag, fallback to English. */
export function findLanguage(tag: string): { tag: string; label: string } {
  return LANGUAGES.find(l => l.tag === tag) ?? LANGUAGES[0];
}

/** Detect content type from items (used when importing). */
export function detectContentType(items: StudyItem[]): ContentType {
  if (!items.length) return 'custom';
  const withImages = items.filter(i => i.imageId).length;
  if (withImages >= items.length * 0.5) return 'images';
  const hasCode = items.some(i => i.prompt.includes('```') || i.answer.includes('```'));
  if (hasCode) return 'code';
  const hasMath = items.some(i => /[√∑∫π±²³√∞]/.test(i.prompt + i.answer));
  if (hasMath) return 'math';
  return 'vocab';
}

/** Generate a unique prompt/answer pair for duplicate detection. */
export function itemKey(item: StudyItem): string {
  return `${item.prompt.trim().toLowerCase()}|${item.answer.trim().toLowerCase()}`;
}

/** Check for duplicate items in a set (case-insensitive). */
export function findDuplicates(items: StudyItem[]): Map<string, number[]> {
  const map = new Map<string, number[]>();
  items.forEach((item, idx) => {
    const key = itemKey(item);
    const arr = map.get(key) ?? [];
    arr.push(idx);
    map.set(key, arr);
  });
  const dupes = new Map<string, number[]>();
  map.forEach((indices, key) => {
    if (indices.length > 1) dupes.set(key, indices);
  });
  return dupes;
}

/** Build language select options HTML. */
export function languageOptionsHtml(selectedTag?: string): string {
  return LANGUAGES.map(l => `<option value="${l.tag}" ${l.tag === selectedTag ? 'selected' : ''}>${esc(l.label)}</option>`).join('');
}

/** Build content type radio group HTML. */
export function contentTypeRadiosHtml(selectedType: ContentType, onChangeName: string): string {
  return CONTENT_TYPES.map(t => `
    <label class="flex items-center gap-3 p-3 rounded-lg border border-[var(--color-border)] hover:border-[var(--color-accent)] hover:bg-[var(--color-accent-soft)] cursor-pointer transition-colors">
      <input type="radio" name="${onChangeName}" value="${t.id}" ${t.id === selectedType ? 'checked' : ''} class="sr-only peer" />
      <div class="w-10 h-10 rounded-xl bg-[var(--color-accent-soft)] flex items-center justify-center peer-checked:ring-2 peer-checked:ring-[var(--color-accent)]"><i data-lucide="${t.icon}" class="w-5 h-5 text-[var(--color-accent)]"></i></div>
      <div class="flex-1 min-w-0"><div class="font-medium text-[var(--color-text)]">${esc(t.label)}</div><div class="text-xs text-[var(--color-muted)]">${esc(t.blurb)}</div></div>
      <i data-lucide="circle" class="w-5 h-5 text-[var(--color-border)] peer-checked:text-[var(--color-accent)] peer-checked:fill-[var(--color-accent)]"></i>
    </label>
  `).join('');
}

/** Build content type info for display. */
export function contentTypeInfoHtml(type: ContentType): string {
  const info = contentInfo(type);
  return `<div class="flex items-center gap-3 p-3 rounded-lg bg-[var(--color-panel)] border border-[var(--color-border)]"><div class="w-10 h-10 rounded-xl bg-[var(--color-accent-soft)] flex items-center justify-center"><i data-lucide="${info.icon}" class="w-5 h-5 text-[var(--color-accent)]"></i></div><div><div class="font-medium text-[var(--color-text)]">${esc(info.label)}</div><div class="text-sm text-[var(--color-muted)]">${esc(info.blurb)}</div></div></div>`;
}

/** Format item count with proper pluralization. */
export function formatItemCount(count: number): string {
  return `${count} item${count === 1 ? '' : 's'}`;
}

/** Compute set statistics. */
export function computeSetStats(set: StudySet): { totalChars: number; avgPromptLen: number; avgAnswerLen: number; withImages: number; withExamples: number; withHints: number; withExplanations: number } {
  let totalChars = 0;
  let withImages = 0;
  let withExamples = 0;
  let withHints = 0;
  let withExplanations = 0;
  for (const item of set.items) {
    totalChars += item.prompt.length + item.answer.length;
    if (item.imageId) withImages++;
    if (item.example) withExamples++;
    if (item.hint) withHints++;
    if (item.explanation) withExplanations++;
  }
  return {
    totalChars,
    avgPromptLen: set.items.length ? Math.round(set.items.reduce((s, i) => s + i.prompt.length, 0) / set.items.length) : 0,
    avgAnswerLen: set.items.length ? Math.round(set.items.reduce((s, i) => s + i.answer.length, 0) / set.items.length) : 0,
    withImages,
    withExamples,
    withHints,
    withExplanations,
  };
}

/** Sort functions for sets. */
export type SortMode = 'recent' | 'az' | 'size';

export function sortSets(sets: StudySet[], mode: SortMode): StudySet[] {
  const copy = [...sets];
  switch (mode) {
    case 'recent':
      return copy.sort((a, b) => b.updatedAt - a.updatedAt);
    case 'az':
      return copy.sort((a, b) => a.title.localeCompare(b.title));
    case 'size':
      return copy.sort((a, b) => b.items.length - a.items.length);
  }
}

/** Filter sets by content type. */
export function filterSetsByType(sets: StudySet[], type: ContentType | 'all'): StudySet[] {
  if (type === 'all') return sets;
  return sets.filter(s => s.type === type);
}

/** Search sets by title, subject, description, and items. */
export function searchSets(sets: StudySet[], query: string): StudySet[] {
  if (!query.trim()) return sets;
  const q = query.toLowerCase();
  return sets.filter(s =>
    s.title.toLowerCase().includes(q) ||
    (s.subject?.toLowerCase().includes(q) ?? false) ||
    (s.description?.toLowerCase().includes(q) ?? false) ||
    s.items.some(i => i.prompt.toLowerCase().includes(q) || i.answer.toLowerCase().includes(q))
  );
}

/** Build mastery ring SVG markup. */
export function masteryRingHtml(percent: number, size = 48, stroke = 4): string {
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - p / 100);
  const color = p === 100 ? 'var(--color-success)' : p >= 70 ? 'var(--color-accent)' : p >= 40 ? 'var(--color-warning)' : 'var(--color-danger)';
  return `
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" class="transform -rotate-90" role="img" aria-label="Mastery ${p}%">
      <circle cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="none" stroke="var(--color-border)" stroke-width="${stroke}" />
      <circle cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="none" stroke="${color}" stroke-width="${stroke}"
        stroke-dasharray="${circumference}" stroke-dashoffset="${offset}"
        stroke-linecap="round" class="transition-all duration-500" />
    </svg>
  `;
}

/** Build set card HTML for home view. */
export function setCardHtml(set: StudySet, masteryPercent: number, dueCount: number): string {
  const info = contentInfo(set.type);
  const updated = new Date(set.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  return `
    <article class="card p-4 hover:border-[var(--color-accent)] transition-colors group" data-set-id="${esc(set.id)}">
      <div class="flex items-start gap-3">
        <div class="w-12 h-12 rounded-xl bg-[var(--color-accent-soft)] flex items-center justify-center shrink-0"><i data-lucide="${info.icon}" class="w-6 h-6 text-[var(--color-accent)]"></i></div>
        <div class="flex-1 min-w-0">
          <div class="flex items-center justify-between gap-2">
            <h3 class="font-semibold text-[var(--color-text)] truncate">${esc(set.title)}</h3>
            <span class="badge badge-sm">${esc(info.label)}</span>
          </div>
          ${set.subject ? `<div class="text-xs text-[var(--color-muted)]">${esc(set.subject)}</div>` : ''}
          ${set.description ? `<div class="text-sm text-[var(--color-muted)] mt-1 line-clamp-2">${esc(set.description)}</div>` : ''}
          <div class="flex flex-wrap items-center gap-4 mt-3 text-xs text-[var(--color-muted)]">
            <span>${formatItemCount(set.items.length)}</span>
            ${masteryPercent > 0 ? `<span class="flex items-center gap-1">${masteryRingHtml(masteryPercent, 32, 3)} ${masteryPercent}%</span>` : ''}
            ${dueCount > 0 ? `<span class="badge badge-warning">${dueCount} due</span>` : ''}
            <span>Updated ${esc(updated)}</span>
          </div>
        </div>
      </div>
      <div class="flex flex-wrap gap-2 mt-4 pt-3 border-t border-[var(--color-border)]">
        <button type="button" data-action="study" class="btn-primary btn-sm flex-1 sm:flex-none"><i data-lucide="book-open" class="w-4 h-4"></i>Study</button>
        <button type="button" data-action="mastery" class="btn-secondary btn-sm flex-1 sm:flex-none"><i data-lucide="brain-circuit" class="w-4 h-4"></i>Mastery</button>
        <button type="button" data-action="arcade" class="btn-secondary btn-sm flex-1 sm:flex-none"><i data-lucide="gamepad-2" class="w-4 h-4"></i>Arcade</button>
        <button type="button" data-action="speak" class="btn-secondary btn-sm flex-1 sm:flex-none"><i data-lucide="mic" class="w-4 h-4"></i>Speak</button>
        <button type="button" data-action="edit" class="btn-ghost btn-sm"><i data-lucide="edit-2" class="w-4 h-4"></i></button>
        <button type="button" data-action="duplicate" class="btn-ghost btn-sm"><i data-lucide="copy" class="w-4 h-4"></i></button>
        <button type="button" data-action="export" class="btn-ghost btn-sm"><i data-lucide="download" class="w-4 h-4"></i></button>
        <button type="button" data-action="delete" class="btn-ghost btn-sm text-[var(--color-danger)] hover:bg-[var(--color-danger)]/10"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
      </div>
    </article>
  `;
}

/** Build set list item HTML for compact view. */
export function setListItemHtml(set: StudySet, masteryPercent: number, dueCount: number): string {
  const info = contentInfo(set.type);
  const updated = new Date(set.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `
    <button type="button" class="card p-3 hover:border-[var(--color-accent)] transition-colors w-full text-left gap-3" data-set-id="${esc(set.id)}">
      <div class="w-10 h-10 rounded-xl bg-[var(--color-accent-soft)] flex items-center justify-center shrink-0"><i data-lucide="${info.icon}" class="w-5 h-5 text-[var(--color-accent)]"></i></div>
      <div class="flex-1 min-w-0">
        <div class="flex items-center justify-between gap-2">
          <div class="font-medium text-[var(--color-text)] truncate">${esc(set.title)}</div>
          <span class="badge badge-sm">${esc(info.label)}</span>
        </div>
        <div class="flex flex-wrap items-center gap-3 mt-1 text-xs text-[var(--color-muted)]">
          ${set.subject ? `<span>${esc(set.subject)}</span>` : ''}
          <span>${formatItemCount(set.items.length)}</span>
          ${masteryPercent > 0 ? `<span>${masteryRingHtml(masteryPercent, 24, 2)} ${masteryPercent}%</span>` : ''}
          ${dueCount > 0 ? `<span class="badge badge-warning badge-sm">${dueCount} due</span>` : ''}
          <span>${esc(updated)}</span>
        </div>
      </div>
      <i data-lucide="chevron-right" class="w-5 h-5 text-[var(--color-muted)] shrink-0"></i>
    </button>
  `;
}

/** Build table row HTML for set editor. */
export function editorRowHtml(item: StudyItem, index: number, info: ReturnType<typeof contentInfo>): string {
  const imgHtml = item.imageId
    ? `<div class="relative w-16 h-16 rounded-lg overflow-hidden bg-[var(--color-panel)] flex items-center justify-center"><img data-blob="${esc(item.imageId)}" class="w-full h-full object-cover" alt="" loading="lazy"/><button type="button" data-remove-image class="absolute top-1 right-1 p-1 rounded bg-black/50 text-white hover:bg-black/70" aria-label="Remove image"><i data-lucide="x" class="w-3 h-3"></i></button></div>`
    : `<button type="button" data-add-image class="w-16 h-16 rounded-lg border-2 border-dashed border-[var(--color-border)] hover:border-[var(--color-accent)] flex items-center justify-center transition-colors" aria-label="Add image"><i data-lucide="image-plus" class="w-5 h-5 text-[var(--color-muted)]"></i></button>`;

  return `
    <tr data-index="${index}" class="border-b border-[var(--color-border)] last:border-0 transition-opacity" style="--row-index: ${index};">
      <td class="p-2 text-center text-[var(--color-muted)] font-mono text-xs">${index + 1}</td>
      <td class="p-2">${imgHtml}</td>
      <td class="p-2"><textarea data-field="prompt" class="w-full min-h-[44px] px-2 py-1.5 rounded bg-[var(--color-panel)] border border-[var(--color-border)] text-[var(--color-text)] text-sm resize-none focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)] ${info.mono ? 'font-mono' : ''}" placeholder="${esc(info.promptLabel)}" aria-label="${esc(info.promptLabel)}">${esc(item.prompt)}</textarea></td>
      <td class="p-2"><textarea data-field="answer" class="w-full min-h-[44px] px-2 py-1.5 rounded bg-[var(--color-panel)] border border-[var(--color-border)] text-[var(--color-text)] text-sm resize-none focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)] ${info.mono ? 'font-mono' : ''}" placeholder="${esc(info.answerLabel)}" aria-label="${esc(info.answerLabel)}">${esc(item.answer)}</textarea></td>
      <td class="p-2"><input data-field="example" type="text" class="w-full px-2 py-1.5 rounded bg-[var(--color-panel)] border border-[var(--color-border)] text-[var(--color-text)] text-sm focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]" placeholder="Example" value="${esc(item.example ?? '')}" aria-label="Example" /></td>
      <td class="p-2"><input data-field="hint" type="text" class="w-full px-2 py-1.5 rounded bg-[var(--color-panel)] border border-[var(--color-border)] text-[var(--color-text)] text-sm focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]" placeholder="Hint" value="${esc(item.hint ?? '')}" aria-label="Hint" /></td>
      <td class="p-2"><input data-field="explanation" type="text" class="w-full px-2 py-1.5 rounded bg-[var(--color-panel)] border border-[var(--color-border)] text-[var(--color-text)] text-sm focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]" placeholder="Explanation" value="${esc(item.explanation ?? '')}" aria-label="Explanation" /></td>
      <td class="p-2"><input data-field="distractors" type="text" class="w-full px-2 py-1.5 rounded bg-[var(--color-panel)] border border-[var(--color-border)] text-[var(--color-text)] text-sm focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]" placeholder="a, b, c" value="${esc((item.distractors ?? []).join(', '))}" aria-label="Distractors (comma-separated)" /></td>
      <td class="p-2 text-center">
        <div class="flex items-center justify-center gap-1">
          <button type="button" data-action="up" class="btn-ghost btn-sm p-1" aria-label="Move up" ${index === 0 ? 'disabled' : ''}><i data-lucide="chevron-up" class="w-4 h-4"></i></button>
          <button type="button" data-action="down" class="btn-ghost btn-sm p-1" aria-label="Move down"><i data-lucide="chevron-down" class="w-4 h-4"></i></button>
          <button type="button" data-action="duplicate" class="btn-ghost btn-sm p-1" aria-label="Duplicate"><i data-lucide="copy-plus" class="w-4 h-4"></i></button>
          <button type="button" data-action="delete" class="btn-ghost btn-sm p-1 text-[var(--color-danger)] hover:bg-[var(--color-danger)]/10" aria-label="Delete"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
        </div>
      </td>
    </tr>
  `;
}

/** Build import preview table row. */
export function importPreviewRowHtml(item: StudyItem, index: number, info: ReturnType<typeof contentInfo>): string {
  const imgHtml = item.imageId
    ? `<img data-blob="${esc(item.imageId)}" class="w-12 h-12 rounded object-cover" alt="" loading="lazy"/>`
    : `<span class="text-[var(--color-muted)]">—</span>`;
  return `
    <tr data-index="${index}">
      <td class="p-2 text-center text-[var(--color-muted)] font-mono text-xs">${index + 1}</td>
      <td class="p-2">${imgHtml}</td>
      <td class="p-2"><input type="text" class="w-full px-2 py-1 rounded bg-[var(--color-panel)] border border-[var(--color-border)] text-[var(--color-text)] text-sm" value="${esc(item.prompt)}" aria-label="${esc(info.promptLabel)}" /></td>
      <td class="p-2"><input type="text" class="w-full px-2 py-1 rounded bg-[var(--color-panel)] border border-[var(--color-border)] text-[var(--color-text)] text-sm" value="${esc(item.answer)}" aria-label="${esc(info.answerLabel)}" /></td>
      <td class="p-2"><input type="text" class="w-full px-2 py-1 rounded bg-[var(--color-panel)] border border-[var(--color-border)] text-[var(--color-text)] text-sm" value="${esc(item.example ?? '')}" aria-label="Example" /></td>
      <td class="p-2"><button type="button" data-action="remove" class="btn-ghost btn-sm p-1 text-[var(--color-danger)] hover:bg-[var(--color-danger)]/10" aria-label="Remove"><i data-lucide="trash-2" class="w-4 h-4"></i></button></td>
    </tr>
  `;
}

/** Build image import preview card. */
export function imageImportCardHtml(file: File, index: number, label: string): string {
  const preview = URL.createObjectURL(file);
  return `
    <div class="relative group" data-index="${index}">
      <img src="${preview}" class="w-full aspect-square object-cover rounded-lg" alt="" loading="lazy" />
      <div class="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
        <button type="button" data-action="remove" class="btn-danger btn-sm"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
      </div>
      <input type="text" class="mt-2 w-full px-2 py-1.5 rounded bg-[var(--color-panel)] border border-[var(--color-border)] text-[var(--color-text)] text-sm focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]" value="${esc(label)}" aria-label="Label for image ${index + 1}" data-label />
    </div>
  `;
}