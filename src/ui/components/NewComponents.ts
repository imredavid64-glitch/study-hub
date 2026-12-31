import { cn } from '../theme.js';
import { esc } from '../../core/util.js';

export interface ErrorBoundaryProps {
  children: HTMLElement;
  onError?: (error: Error) => void;
  fallback?: (error: Error, reset: () => void) => HTMLElement;
}

export function ErrorBoundary({
  children,
  onError,
  fallback,
}: ErrorBoundaryProps): HTMLDivElement {
  const container = document.createElement('div');
  container.className = 'w-full min-h-[200px]';

  let hasError = false;
  let error: Error | null = null;

  const reset = () => {
    hasError = false;
    error = null;
    render();
  };

  const renderErrorUI = (): HTMLElement => {
    const fb = fallback?.(error!, reset);
    if (fb) return fb;

    const el = document.createElement('div');
    el.className = 'p-6 text-center rounded-2xl bg-[var(--color-card)] border border-[var(--color-border)] shadow-[var(--shadow-md)]';
    el.setAttribute('role', 'alert');
    el.innerHTML = `
      <div class="inline-flex items-center justify-center w-12 h-12 rounded-full bg-[var(--color-danger)]/10 text-[var(--color-danger)] mx-auto mb-4" aria-hidden="true">
        <i data-lucide="alert-triangle" class="w-6 h-6"></i>
      </div>
      <h3 class="text-lg font-semibold text-[var(--color-text)] mb-2">Something went wrong</h3>
      <p class="text-sm text-[var(--color-muted)] mb-4">${esc(error?.message ?? 'An unexpected error occurred')}</p>
      <button type="button" class="btn-primary" data-reset>Try Again</button>
    `;
    el.querySelector('[data-reset]')?.addEventListener('click', reset);
    return el;
  };

  const render = () => {
    container.innerHTML = '';
    if (hasError) {
      container.appendChild(renderErrorUI());
    } else {
      container.appendChild(children);
    }
    createIcons();
  };

  function createIcons(): void {
    container.querySelectorAll<HTMLElement>('i[data-lucide]').forEach(el => {
      const name = el.getAttribute('data-lucide')!;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${iconPath(name)}</svg>`;
      const svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svgEl.innerHTML = svg;
      svgEl.setAttribute('width', el.getAttribute('width') || '24');
      svgEl.setAttribute('height', el.getAttribute('height') || '24');
      el.replaceWith(svgEl);
    });
  }

  function iconPath(name: string): string {
    const paths: Record<string, string> = {
      'alert-triangle': '<path d="M10 29 5 1l6 15"/><circle cx="12" cy="16" r="1"/>',
      'x': '<path d="M18 6L6 18"/><path d="M6 6l12 12"/>',
    };
    return paths[name] || '<path d="M12 2L2 7l10 5 10-5L12 2"/>';
  }

  try {
    render();
  } catch (err) {
    hasError = true;
    error = err instanceof Error ? err : new Error(String(err));
    onError?.(error);
    renderErrorUI();
    container.appendChild(renderErrorUI());
  }

  return container;
}

export interface OfflineIndicatorProps {
  isOnline: boolean;
}

export function OfflineIndicator({ isOnline }: OfflineIndicatorProps): HTMLDivElement {
  const el = document.createElement('div');
  el.className = cn(
    'fixed top-0 left-0 right-0 z-[110] px-4 py-2 flex items-center justify-center gap-2 text-xs font-medium',
    'transition-opacity duration-300',
    isOnline ? 'opacity-0 pointer-events-none' : 'opacity-100 pointer-events-auto'
  );
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.innerHTML = `
    <i data-lucide="wifi-off" class="w-3 h-3 text-[var(--color-danger)]" aria-hidden="true"></i>
    <span class="text-[var(--color-danger)]">You're offline — changes will sync when you reconnect</span>
  `;
  return el;
}

export interface SyncStatusProps {
  status: 'synced' | 'syncing' | 'offline' | 'error';
  lastSyncAt?: number;
}

export function SyncStatus({ status, lastSyncAt }: SyncStatusProps): HTMLDivElement {
  const el = document.createElement('div');
  el.className = 'flex items-center gap-1.5 text-xs whitespace-nowrap';
  el.setAttribute('role', 'status');

  const statusConfig: Record<string, { icon: string; color: string; label: string }> = {
    synced: { icon: 'check-circle', color: 'text-[var(--color-success)]', label: 'Synced' },
    syncing: { icon: 'loader', color: 'text-[var(--color-accent)] animate-spin', label: 'Syncing...' },
    offline: { icon: 'wifi-off', color: 'text-[var(--color-muted)]', label: 'Offline' },
    error: { icon: 'alert-circle', color: 'text-[var(--color-danger)]', label: 'Sync error' },
  };

  const cfg = statusConfig[status];
  el.innerHTML = `
    <i data-lucide="${cfg.icon}" class="w-3 h-3 ${cfg.color}" aria-hidden="true"></i>
    <span class="${cfg.color}">${cfg.label}</span>
    ${lastSyncAt ? `<span class="hidden sm:inline text-[var(--color-muted)]">• ${new Date(lastSyncAt).toLocaleTimeString()}</span>` : ''}
  `;

  return el;
}

export interface AvatarDropdownProps {
  user: NonNullable<AppState['user']>;
  onProfile?: () => void;
  onSettings?: () => void;
  onLogout?: () => void;
}

type AppState = import('../../core/types.js').AppState;

export function AvatarDropdown({
  user,
  onProfile,
  onSettings,
  onLogout,
}: AvatarDropdownProps): HTMLDivElement {
  const container = document.createElement('div');
  container.className = 'relative inline-block';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'flex items-center gap-2 p-1.5 rounded-lg hover:bg-[var(--color-border)] transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]';
  const menuId = `avatar-menu-${Math.random().toString(36).slice(2, 8)}`;
  btn.setAttribute('aria-label', 'Account menu');
  btn.setAttribute('aria-haspopup', 'menu');
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-controls', menuId);

  const avatar = document.createElement('div');
  avatar.setAttribute('aria-hidden', 'true');
  avatar.className = 'w-8 h-8 rounded-full bg-[var(--color-accent)] flex items-center justify-center text-white font-bold text-xs overflow-hidden';
  avatar.textContent = user.name.charAt(0).toUpperCase();

  const icon = document.createElement('i');
  icon.className = 'w-4 h-4 text-[var(--color-muted)]';
  icon.setAttribute('data-lucide', 'chevron-down');
  icon.setAttribute('aria-hidden', 'true');

  btn.appendChild(avatar);
  btn.appendChild(icon);

  const menu = document.createElement('div');
  menu.id = menuId;
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Account');
  menu.setAttribute('inert', '');
  menu.className = 'absolute right-0 mt-2 w-48 rounded-xl bg-[var(--color-card)] border border-[var(--color-border)] shadow-[var(--shadow-xl)] opacity-0 pointer-events-none transition-all duration-200';

  const header = document.createElement('div');
  header.className = 'p-3 border-b border-[var(--color-border)]';
  const nameEl = document.createElement('p');
  nameEl.className = 'text-sm font-medium text-[var(--color-text)]';
  nameEl.textContent = user.name;
  const majorEl = document.createElement('p');
  majorEl.className = 'text-xs text-[var(--color-muted)] truncate';
  majorEl.textContent = user.major;
  header.appendChild(nameEl);
  header.appendChild(majorEl);

  const items = document.createElement('div');
  items.className = 'py-1';

  const makeItem = (label: string, handler: () => void, danger = false): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    b.className = `w-full text-left px-3 py-2 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-accent)] ${danger
      ? 'text-[var(--color-danger)] hover:bg-[var(--color-danger)]/10 hover:text-[var(--color-danger)]'
      : 'text-[var(--color-text)] hover:bg-[var(--color-accent-soft)] hover:text-[var(--color-accent)]'}`;
    b.textContent = label;
    b.addEventListener('click', handler);
    return b;
  };

  if (onProfile) items.appendChild(makeItem('Profile', () => { onProfile(); toggle(); }));
  if (onSettings) items.appendChild(makeItem('Settings', () => { onSettings(); toggle(); }));
  items.appendChild(makeItem('Sign Out', () => { onLogout?.(); toggle(); }, true));

  menu.appendChild(header);
  menu.appendChild(items);

  let open = false;
  /** Single place that keeps the visuals, aria-expanded and the (inert) closed menu in sync. */
  const setOpen = (next: boolean, returnFocus = false) => {
    open = next;
    menu.classList.toggle('opacity-0', !open);
    menu.classList.toggle('pointer-events-none', !open);
    if (open) menu.removeAttribute('inert');
    else menu.setAttribute('inert', '');
    btn.setAttribute('aria-expanded', String(open));
    icon.setAttribute('data-lucide', open ? 'chevron-up' : 'chevron-down');
    if (open) menu.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    else if (returnFocus) btn.focus();
  };
  const toggle = () => setOpen(!open, true);

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggle();
  });

  container.addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false, true);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const entries = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]'));
      const i = entries.indexOf(document.activeElement as HTMLElement);
      const next = e.key === 'ArrowDown' ? (i + 1) % entries.length : (i <= 0 ? entries.length - 1 : i - 1);
      entries[next]?.focus();
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  });

  document.addEventListener('click', (e) => {
    if (open && !container.contains(e.target as Node)) setOpen(false);
  });

  container.appendChild(btn);
  container.appendChild(menu);
  return container;
}
