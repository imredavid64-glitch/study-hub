import { state, subscribeToState } from '../../core/state.js';
import { router } from './../../core/router.js';
import { TABS, TAB_GROUPS } from '../../core/config.js';
import { Avatar } from '../components/Avatar.js';
import { Button, IconButton } from '../components/Button.js';
import { createIcons } from '../icons.js';
import { Badge } from '../components/Badge.js';
import { OfflineIndicator, SyncStatus } from '../components/NewComponents.js';
import { activateLayer } from '../a11y.js';
import { esc } from '../../core/util.js';

export function AppShell(): HTMLDivElement {
  const shell = document.createElement('div');
  shell.className = 'min-h-screen bg-[var(--color-bg)] flex';
  shell.innerHTML = `
    <aside id="sidebar" class="sidebar fixed inset-y-0 left-0 z-40 w-64 bg-[var(--color-panel)] border-r border-[var(--color-border)] transform transition-transform duration-200 lg:translate-x-0 -translate-x-full">
      <div class="flex h-full flex-col">
        <div class="p-5 border-b border-[var(--color-border)]">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-xl bg-[var(--color-accent)] flex items-center justify-center">
              <i data-lucide="book-open" class="w-6 h-6 text-white"></i>
            </div>
            <div>
              <h1 class="font-semibold text-lg text-[var(--color-text)]">Study Hub</h1>
              <p class="text-xs text-[var(--color-muted)]">AI-Powered Learning</p>
            </div>
          </div>
        </div>
        <nav id="nav-tabs" class="flex-1 p-3 space-y-1 overflow-y-auto" role="navigation" aria-label="Main navigation"></nav>
        <div class="p-3 border-t border-[var(--color-border)]">
          <div id="user-status" class="flex items-center gap-3 p-2 rounded-xl bg-[var(--color-border)]/50"></div>
        </div>
      </div>
    </aside>

    <div class="flex-1 flex flex-col min-w-0 lg:ml-64">
      <header id="topbar" class="sticky top-0 z-30 bg-[var(--color-panel)]/80 backdrop-blur-md border-b border-[var(--color-border)]">
        <div class="flex items-center justify-between h-16 px-4 lg:px-6">
          <div class="flex items-center gap-4 min-w-0">
            <button id="mobile-menu-btn" class="lg:hidden p-2 rounded-lg text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-border)] transition-colors" aria-label="Toggle menu" aria-controls="sidebar" aria-expanded="false">
              <i data-lucide="menu" class="w-6 h-6"></i>
            </button>
            <div class="min-w-0">
              <h2 id="page-title" class="text-lg font-semibold text-[var(--color-text)] truncate">Today</h2>
              <p id="page-subtitle" class="text-xs text-[var(--color-muted)] truncate"></p>
            </div>
          </div>
          <div class="flex items-center gap-2 shrink-0" id="topbar-actions"></div>
        </div>
      </header>
      <main id="main-content" class="flex-1 overflow-y-auto p-4 lg:p-6" role="main"></main>
    </div>

    <div id="sidebar-overlay" class="fixed inset-0 z-30 bg-black/50 lg:hidden opacity-0 pointer-events-none transition-opacity duration-200" aria-hidden="true"></div>
  `;

  const sidebar = shell.querySelector('#sidebar') as HTMLDivElement;
  const navTabs = shell.querySelector('#nav-tabs') as HTMLDivElement;
  const mobileMenuBtn = shell.querySelector('#mobile-menu-btn') as HTMLButtonElement;
  const sidebarOverlay = shell.querySelector('#sidebar-overlay') as HTMLDivElement;
  const pageTitle = shell.querySelector('#page-title') as HTMLHeadingElement;
  const pageSubtitle = shell.querySelector('#page-subtitle') as HTMLParagraphElement;
  const topbarActions = shell.querySelector('#topbar-actions') as HTMLDivElement;
  const userStatus = shell.querySelector('#user-status') as HTMLDivElement;

  function renderNav(): void {
    const currentTab = state.getState().currentTab;
    const showAdvanced = state.getState().settings.dataSync === 'cloud';
    const visibleTabs = TABS.filter(t => !t.advanced || showAdvanced || t.id === currentTab);

    navTabs.innerHTML = TAB_GROUPS.map(group => {
      const tabs = visibleTabs.filter(t => t.group === group.id);
      if (!tabs.length) return '';
      return `
        <div class="mb-3" role="group" aria-label="${group.label}">
          <p class="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-muted)]">${group.label}</p>
          ${tabs.map(t => {
            const active = t.id === currentTab;
            return `<button type="button" data-nav="${t.id}" ${active ? 'aria-current="page"' : ''}
              class="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium transition-colors text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]
              ${active ? 'bg-[var(--color-accent)] text-white' : 'text-[var(--color-text)] hover:bg-[var(--color-border)]'}">
              <i data-lucide="${t.icon}" class="w-4 h-4 shrink-0"></i><span class="truncate">${t.label}</span></button>`;
          }).join('')}
        </div>`;
    }).join('');

    navTabs.querySelectorAll<HTMLButtonElement>('[data-nav]').forEach(btn => {
      btn.addEventListener('click', () => {
        router.navigate(btn.dataset.nav as any);
        toggleSidebar(false);
      });
    });
    createIcons();
  }

  function renderUserStatus(): void {
    const { user, settings } = state.getState();
    userStatus.innerHTML = '';
    if (user) {
      const avatar = Avatar({ name: user.name, size: 'sm', status: 'online' });
      const info = document.createElement('div');
      info.className = 'flex-1 min-w-0';
      info.innerHTML = `
        <p class="text-sm font-medium text-[var(--color-text)] truncate">${esc(user.name)}</p>
        <p class="text-xs text-[var(--color-muted)] truncate">${esc(user.major)}</p>
      `;
      const syncBadge = Badge({
        children: settings.dataSync === 'cloud' ? 'Synced' : 'Local',
        variant: settings.dataSync === 'cloud' ? 'success' : 'outline',
        size: 'sm',
        dot: settings.dataSync === 'cloud',
      });
      userStatus.append(avatar, info, syncBadge);
    } else {
      const btn = Button({
        variant: 'primary',
        size: 'sm',
        children: 'Get Started',
        onClick: () => router.navigate('today' as any),
      });
      userStatus.appendChild(btn);
    }
  }

  function renderTopbarActions(): void {
    topbarActions.innerHTML = '';
    const { user, settings } = state.getState();

    if (user) {
      const themeBtn = IconButton({
        icon: 'sun',
        onClick: () => {
          const current = state.getState().settings.darkMode;
          state.updateSettings({ darkMode: !current });
        },
        'aria-label': 'Toggle theme',
        variant: 'ghost',
      });
      themeBtn.querySelector('i')!.setAttribute('data-lucide', settings.darkMode ? 'moon' : 'sun');

      const searchBtn = IconButton({
        icon: 'search',
        onClick: () => openCommandPalette(),
        'aria-label': 'Search (Cmd+K)',
        variant: 'ghost',
      });
      const timerBtn = Button({
        variant: 'primary',
        size: 'sm',
        leftIcon: 'timer',
        children: `${settings.sessionMinutes}m Sprint`,
        onClick: () => router.navigate('learn' as any),
      });

      topbarActions.append(searchBtn, themeBtn, timerBtn);
    }

    // Sync / offline indicators
    const { isOnline, syncStatus, lastSyncAt } = state.getState();
    if (!isOnline) {
      const offlineIndicator = OfflineIndicator({ isOnline: false });
      topbarActions.appendChild(offlineIndicator);
    } else if (syncStatus !== 'synced') {
      const syncIndicator = SyncStatus({ status: syncStatus, lastSyncAt });
      topbarActions.appendChild(syncIndicator);
    }
  }

  function updatePageTitle(): void {
    const tab = TABS.find(t => t.id === state.getState().currentTab);
    if (tab) {
      pageTitle.textContent = tab.label;
      pageSubtitle.textContent = getPageSubtitle(tab.id);
    }
  }

  function getPageSubtitle(tabId: string): string {
    return TABS.find(t => t.id === tabId)?.blurb ?? '';
  }

  const isDesktop = (): boolean => window.innerWidth >= 1024;
  const drawerIsOpen = (): boolean => !sidebar.classList.contains('-translate-x-full');
  let releaseDrawer: (() => void) | null = null;

  /** Off-canvas drawer is unreachable (inert) while closed on narrow screens; the menu button mirrors its state. */
  function syncDrawerA11y(): void {
    const open = drawerIsOpen();
    mobileMenuBtn.setAttribute('aria-expanded', String(open));
    if (!open && !isDesktop()) sidebar.setAttribute('inert', '');
    else sidebar.removeAttribute('inert');
  }

  function toggleSidebar(open?: boolean): void {
    const isOpen = open ?? !drawerIsOpen();
    if (isOpen) {
      sidebar.classList.remove('-translate-x-full');
      sidebarOverlay.classList.remove('opacity-0', 'pointer-events-none');
      sidebarOverlay.classList.add('opacity-100', 'pointer-events-auto');
      syncDrawerA11y();
      // On narrow screens the open drawer is modal: trap Tab, Escape closes, scroll locks, focus returns to the menu button.
      if (!releaseDrawer && !isDesktop()) {
        releaseDrawer = activateLayer(sidebar, { onEscape: () => toggleSidebar(false) });
      }
    } else {
      sidebar.classList.add('-translate-x-full');
      sidebarOverlay.classList.add('opacity-0', 'pointer-events-none');
      sidebarOverlay.classList.remove('opacity-100', 'pointer-events-auto');
      const release = releaseDrawer;
      releaseDrawer = null;
      release?.();
      syncDrawerA11y();
    }
  }

  mobileMenuBtn.addEventListener('click', () => toggleSidebar());
  sidebarOverlay.addEventListener('click', () => toggleSidebar(false));

  subscribeToState(s => s.currentTab, () => {
    renderNav();
    updatePageTitle();
  });

  subscribeToState(s => s.user, () => {
    renderUserStatus();
    renderTopbarActions();
  });

  subscribeToState(s => s.settings, () => {
    renderUserStatus();
    renderTopbarActions();
  });

  window.addEventListener('resize', () => {
    if (isDesktop()) toggleSidebar(false);
    else syncDrawerA11y();
  });

  function openCommandPalette(): void {
    // Already open: just keep focus in the search box instead of stacking a second palette.
    const existing = document.getElementById('command-palette-overlay');
    if (existing) {
      existing.querySelector<HTMLInputElement>('#cmd-input')?.focus();
      return;
    }

    const overlay = document.createElement('div');
    overlay.id = 'command-palette-overlay';
    overlay.className = 'fixed inset-0 z-[100] flex items-start justify-center pt-20 px-4 bg-black/50 backdrop-blur-sm animate-fade-in';
    overlay.innerHTML = `
      <div role="dialog" aria-modal="true" aria-label="Command palette" class="w-full max-w-xl rounded-2xl bg-[var(--color-card)] border border-[var(--color-border)] shadow-2xl overflow-hidden">
        <div class="p-4 border-b border-[var(--color-border)] flex items-center gap-3">
          <i data-lucide="search" class="w-5 h-5 text-[var(--color-muted)]" aria-hidden="true"></i>
          <input id="cmd-input" type="text" role="combobox" aria-expanded="true" aria-controls="cmd-results" aria-autocomplete="list" aria-label="Search tabs and actions" placeholder="Search tabs, actions, or jump to page..." class="w-full bg-transparent text-base text-[var(--color-text)] focus:outline-none" data-autofocus autocomplete="off" />
          <span class="text-xs px-2 py-1 rounded bg-[var(--color-border)] text-[var(--color-muted)] font-mono" aria-hidden="true">ESC</span>
        </div>
        <div id="cmd-results" role="listbox" aria-label="Commands" class="p-2 max-h-80 overflow-y-auto space-y-1"></div>
      </div>
    `;

    document.body.appendChild(overlay);

    const dialog = overlay.querySelector('[role="dialog"]') as HTMLElement;
    const input = overlay.querySelector('#cmd-input') as HTMLInputElement;
    const results = overlay.querySelector('#cmd-results') as HTMLDivElement;

    // Escape, Tab trap and focus return come from the layer; it also releases itself if the overlay is removed.
    const release = activateLayer(dialog, { onEscape: () => close(), lockScroll: false });
    let closed = false;
    function close(): void {
      if (closed) return;
      closed = true;
      overlay.remove();
      release();
    }

    const commands = [
      ...TABS.map(t => ({ label: `Go to ${t.label} — ${t.blurb}`, icon: t.icon, action: () => router.navigate(t.id as any) })),
      { label: 'Toggle Dark Mode', icon: 'moon', action: () => state.updateSettings({ darkMode: !state.getState().settings.darkMode }) },
    ];
    let filtered = commands;

    function run(idx: number): void {
      const cmd = filtered[idx];
      if (!cmd) return;
      close();
      cmd.action();
    }

    function renderCmds(filter = ''): void {
      const q = filter.trim().toLowerCase();
      filtered = commands.filter(c => c.label.toLowerCase().includes(q));
      if (!filtered.length) {
        results.innerHTML = `<p class="p-4 text-sm text-center text-[var(--color-muted)]" role="status">No matching commands</p>`;
        return;
      }
      results.innerHTML = filtered.map((c, idx) => `
        <button type="button" role="option" aria-selected="false" data-cmd-idx="${idx}" class="w-full text-left p-3 rounded-xl hover:bg-[var(--color-accent-soft)]/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] transition-colors flex items-center gap-3 text-sm font-medium text-[var(--color-text)]">
          <i data-lucide="${esc(c.icon)}" class="w-4 h-4 text-[var(--color-accent)]" aria-hidden="true"></i>
          <span>${esc(c.label)}</span>
        </button>
      `).join('');
      createIcons();

      results.querySelectorAll<HTMLElement>('[data-cmd-idx]').forEach((btn, idx) => {
        btn.addEventListener('click', () => run(idx));
      });
    }

    input.addEventListener('input', () => renderCmds(input.value));
    // Enter runs the first match; ArrowDown/ArrowUp walk the result buttons.
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        run(0);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        results.querySelector<HTMLElement>('[data-cmd-idx]')?.focus();
      }
    });
    results.addEventListener('keydown', e => {
      const items = Array.from(results.querySelectorAll<HTMLElement>('[data-cmd-idx]'));
      const i = items.indexOf(document.activeElement as HTMLElement);
      if (i === -1) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        items[Math.min(i + 1, items.length - 1)].focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        (i === 0 ? input : items[i - 1]).focus();
      }
    });
    overlay.addEventListener('click', e => {
      if (e.target === overlay) close();
    });

    renderCmds();
  }

  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
      e.preventDefault();
      openCommandPalette();
    }
  });

  syncDrawerA11y();

  renderNav();
  renderUserStatus();
  renderTopbarActions();
  updatePageTitle();

  return shell;
}