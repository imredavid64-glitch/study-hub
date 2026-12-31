/**
 * Tiny, safe Markdown renderer for AI replies and exported guides. Everything
 * is escaped FIRST, then a small whitelist of constructs is turned back into
 * tags, so model output can never inject markup. Pure: string in, string out.
 */
import { esc } from '../../core/util.js';

function inline(escaped: string): string {
  return escaped
    .replace(/`([^`\n]+)`/g, '<code class="px-1 rounded bg-[var(--color-accent-soft)] text-[0.85em]">$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
}

/** Headings, bullet/numbered lists, bold/italic/code and paragraphs. Anything else is plain escaped text. */
export function renderMarkdownLite(markdown: string): string {
  const lines = String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  const closeList = (): void => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      closeList();
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (heading) {
      closeList();
      const level = Math.min(4, heading[1].length + 1);
      out.push(`<h${level} class="font-semibold text-[var(--color-text)] mt-3 mb-1">${inline(esc(heading[2]))}</h${level}>`);
    } else if (bullet || numbered) {
      const kind = bullet ? 'ul' : 'ol';
      if (list !== kind) {
        closeList();
        out.push(kind === 'ul' ? '<ul class="list-disc pl-5 space-y-1">' : '<ol class="list-decimal pl-5 space-y-1">');
        list = kind;
      }
      out.push(`<li>${inline(esc((bullet ?? numbered)![1]))}</li>`);
    } else {
      closeList();
      out.push(`<p class="my-1">${inline(esc(line))}</p>`);
    }
  }
  closeList();
  return out.join('');
}

/** "My Topic: Cells!" -> "my-topic-cells.md" (safe for any file system). */
export function markdownFilename(title: string, fallback = 'study-notes'): string {
  const slug = title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${slug || fallback}.md`;
}
