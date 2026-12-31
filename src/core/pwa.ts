/**
 * PWA install + offline-readiness helpers.
 *
 * The pure functions (platform detection, install state, offline status, instructions)
 * are unit-tested; the runtime half captures `beforeinstallprompt` early (initPwa is called
 * from main.ts, long before the lazy Settings tab loads) and exposes it to the UI.
 */

export type PwaPlatform = 'ios' | 'android' | 'desktop-chromium' | 'desktop-safari' | 'desktop-firefox' | 'other';

/** 'installed' = running as an app; 'promptable' = browser offered a native prompt; 'manual' = show instructions. */
export type InstallState = 'installed' | 'promptable' | 'manual';

export type OfflineLevel = 'ready' | 'preparing' | 'needs-reload' | 'unsupported' | 'unavailable';

export interface OfflineStatus {
  level: OfflineLevel;
  label: string;
  detail: string;
}

export function detectPlatform(userAgent: string, maxTouchPoints = 0): PwaPlatform {
  const ua = userAgent || '';
  // iPadOS 13+ reports itself as a Mac but has touch points.
  const isIpadOs = /Macintosh/i.test(ua) && maxTouchPoints > 1;
  if (/iPhone|iPad|iPod/i.test(ua) || isIpadOs) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  if (/Firefox\//i.test(ua)) return 'desktop-firefox';
  if (/Edg\/|Chrome\/|Chromium\//i.test(ua)) return 'desktop-chromium';
  if (/Safari\//i.test(ua)) return 'desktop-safari';
  return 'other';
}

export function resolveInstallState(opts: { standalone: boolean; hasPrompt: boolean }): InstallState {
  if (opts.standalone) return 'installed';
  return opts.hasPrompt ? 'promptable' : 'manual';
}

/** Manual install steps for browsers that never fire `beforeinstallprompt` (or before it fires). */
export function installInstructions(platform: PwaPlatform): string[] {
  switch (platform) {
    case 'ios':
      return [
        'Open Study Hub in Safari (other iOS browsers cannot install apps on older iOS versions).',
        'Tap the Share button, then choose "Add to Home Screen".',
        'Tap "Add". Study Hub now opens like a normal app.',
      ];
    case 'android':
      return [
        'Open the browser menu (three dots).',
        'Choose "Install app" or "Add to Home screen".',
        'Confirm to add Study Hub to your launcher.',
      ];
    case 'desktop-safari':
      return ['In the menu bar choose File, then "Add to Dock".', 'Study Hub opens in its own window from the Dock.'];
    case 'desktop-firefox':
      return [
        'Firefox on desktop does not support installing web apps.',
        'Use Chrome, Edge or Safari to install, or keep Study Hub pinned as a tab.',
      ];
    case 'desktop-chromium':
      return [
        'Look for the install icon at the right end of the address bar, or open the browser menu.',
        'Choose "Install Study Hub" (Chrome) or "Apps, Install this site as an app" (Edge).',
        'Confirm to open Study Hub in its own window.',
      ];
    default:
      return [
        'Open your browser menu and look for "Install app" or "Add to Home Screen".',
        'If there is no such option, your browser does not support installing web apps; Study Hub still works in a tab.',
      ];
  }
}

export interface OfflineInput {
  /** `'serviceWorker' in navigator` */
  supported: boolean;
  /** Secure context (https or localhost) — service workers need it. */
  secure: boolean;
  /** A registration exists. */
  registered: boolean;
  /** Registration has an active worker. */
  active: boolean;
  /** An installing/waiting worker exists (first install in progress). */
  installing: boolean;
  /** The current page is controlled by a worker (navigator.serviceWorker.controller). */
  controlled: boolean;
}

export function resolveOfflineStatus(i: OfflineInput): OfflineStatus {
  if (!i.supported) {
    return { level: 'unsupported', label: 'Not supported', detail: 'This browser cannot cache the app for offline use.' };
  }
  if (!i.secure) {
    return { level: 'unsupported', label: 'Needs HTTPS', detail: 'Offline mode only works on a secure (https) connection.' };
  }
  if (i.active && i.controlled) {
    return { level: 'ready', label: 'Ready for offline use', detail: 'The app is cached on this device and will open without a connection.' };
  }
  if (i.active) {
    return { level: 'needs-reload', label: 'Almost ready', detail: 'Reload the page once so the cached app takes over.' };
  }
  if (i.installing || i.registered) {
    return { level: 'preparing', label: 'Preparing offline copy…', detail: 'Downloading the app to this device. This only takes a moment.' };
  }
  return { level: 'unavailable', label: 'Not available yet', detail: 'The offline helper has not started. Reload the page to try again.' };
}

// ---------------------------------------------------------------------------
// Runtime
// ---------------------------------------------------------------------------

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform?: string }>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installedThisSession = false;
let initialised = false;
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach(fn => {
    try { fn(); } catch { /* a bad listener must not break the others */ }
  });
}

/** Call once, early (main.ts). Safe to call repeatedly and outside a browser. */
export function initPwa(): void {
  if (initialised || typeof window === 'undefined') return;
  initialised = true;
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installedThisSession = true;
    emit();
  });
  window.addEventListener('sw-controllerchange', emit);
  try {
    window.matchMedia?.('(display-mode: standalone)').addEventListener?.('change', emit);
  } catch { /* ignore */ }
}

export function subscribePwa(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  if (installedThisSession) return true;
  try {
    if (window.matchMedia?.('(display-mode: standalone)').matches) return true;
  } catch { /* ignore */ }
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function currentPlatform(): PwaPlatform {
  if (typeof navigator === 'undefined') return 'other';
  return detectPlatform(navigator.userAgent, navigator.maxTouchPoints ?? 0);
}

export function currentInstallState(): InstallState {
  return resolveInstallState({ standalone: isStandalone(), hasPrompt: deferredPrompt !== null });
}

/** Shows the native install prompt. Returns the user's choice, or 'unavailable' if there is no prompt. */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const evt = deferredPrompt;
  if (!evt) return 'unavailable';
  deferredPrompt = null; // a prompt can only be used once
  try {
    await evt.prompt();
    const choice = await evt.userChoice;
    emit();
    return choice.outcome;
  } catch {
    emit();
    return 'unavailable';
  }
}

export async function currentOfflineStatus(): Promise<OfflineStatus> {
  const supported = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
  const secure = typeof window !== 'undefined' ? window.isSecureContext !== false : false;
  let registered = false;
  let active = false;
  let installing = false;
  if (supported) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        registered = true;
        active = !!reg.active;
        installing = !!(reg.installing || reg.waiting);
      }
    } catch { /* treat as no registration */ }
  }
  return resolveOfflineStatus({
    supported,
    secure,
    registered,
    active,
    installing,
    controlled: supported && !!navigator.serviceWorker.controller,
  });
}
