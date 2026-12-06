import * as Lucide from 'lucide';

// lucide's createIcons() throws on a bare call ("Please provide an icons
// object"), so it needs the registry. It also replaces EVERY [data-lucide]
// element with an <svg> — markup like
//   <button id="complete-btn" data-lucide="check">Get Started</button>
// was therefore turned into a bare icon, losing its label and every listener
// attached to it. To keep those elements (and their handlers) alive, non-icon
// elements get a child <i> and only that is swapped for the SVG.
const icons = (Lucide as unknown as { icons: Record<string, unknown> }).icons;
const createIconsWithRegistry = Lucide.createIcons as unknown as (opts: {
  icons: Record<string, unknown>;
}) => void;

function promoteToChildIcon(el: Element): void {
  const name = el.getAttribute('data-lucide');
  if (!name) return;

  const icon = document.createElement('i');
  icon.setAttribute('data-lucide', name);
  icon.setAttribute('aria-hidden', 'true');
  icon.className = 'w-4 h-4 inline-block align-[-0.125em]';

  el.removeAttribute('data-lucide');
  el.insertBefore(icon, el.firstChild);
  if (!el.textContent?.trim() || el.childNodes.length > 2) return;
  el.insertBefore(document.createTextNode(' '), icon.nextSibling);
}

export function createIcons(): void {
  document.querySelectorAll<HTMLElement>('[data-lucide]').forEach(el => {
    if (el.tagName.toLowerCase() !== 'i') promoteToChildIcon(el);
  });
  createIconsWithRegistry({ icons });
}
