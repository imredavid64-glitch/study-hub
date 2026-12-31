/**
 * Shared accessibility helpers for overlays (modal dialogs, the command palette, the mobile drawer):
 * focus trapping, a layer stack so Escape only closes the topmost layer, focus return, and a
 * reference-counted body scroll lock so two overlays never clobber each other's `overflow`.
 */

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])';

/** Tabbable elements inside `root`, in DOM order (skips hidden / inert subtrees). */
export function focusableIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    el => !el.closest('[hidden], [inert]') && el.getAttribute('tabindex') !== '-1',
  );
}

/** Keep Tab / Shift+Tab inside `root`. Call from a keydown handler. */
export function trapTab(e: KeyboardEvent, root: HTMLElement): void {
  if (e.key !== 'Tab') return;
  const items = focusableIn(root);
  if (!items.length) {
    e.preventDefault();
    focusContainer(root);
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (!active || !root.contains(active)) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  } else if (e.shiftKey && (active === first || active === root)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

function focusContainer(root: HTMLElement): void {
  if (!root.hasAttribute('tabindex')) root.setAttribute('tabindex', '-1');
  root.style.outline = 'none';
  root.focus();
}

/**
 * Move focus into `root`: an explicit `[data-autofocus]`, else the first form field, else the first
 * control that is not a close button (so a confirm dialog lands on its buttons), else the container.
 */
export function focusInitial(root: HTMLElement): void {
  if (root.contains(document.activeElement) && document.activeElement !== root) return;
  const target =
    root.querySelector<HTMLElement>('[data-autofocus]') ??
    root.querySelector<HTMLElement>('input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled])') ??
    focusableIn(root).find(el => !el.matches('[data-close], [data-modal-close]'));
  if (target) target.focus();
  else focusContainer(root);
}

// ------------------------------------------------------------------ scroll lock

const scrollOwners = new Set<object>();

/** Lock or unlock page scrolling on behalf of `owner`. The page scrolls again only when no owner remains. */
export function setScrollLock(owner: object, locked: boolean): void {
  if (locked) scrollOwners.add(owner);
  else scrollOwners.delete(owner);
  document.body.style.overflow = scrollOwners.size ? 'hidden' : '';
}

// ----------------------------------------------------------------------- layers

const layerStack: object[] = [];

export interface LayerOptions {
  /** Called when Escape is pressed while this layer is the topmost one. */
  onEscape?: () => void;
  /** Called once, the first time `root` is in the document (Modal is built before it is attached). */
  onAttach?: () => void;
  /** Lock page scroll while the layer is active. Default true. */
  lockScroll?: boolean;
  /** Put focus back on whatever had it before the layer opened. Default true. */
  restoreFocus?: boolean;
}

/**
 * Make `root` behave as a modal layer: traps Tab, closes on Escape (topmost layer only), locks page
 * scroll and returns focus when released. The layer also releases itself if `root` is removed from
 * the document by someone else (e.g. `container.innerHTML = ''`). Returns the release function.
 */
export function activateLayer(root: HTMLElement, opts: LayerOptions = {}): () => void {
  const { onEscape, onAttach, lockScroll = true, restoreFocus = true } = opts;
  const token = {};
  const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  let released = false;
  let attached = false;
  layerStack.push(token);
  if (lockScroll) setScrollLock(token, true);

  const onKey = (e: KeyboardEvent): void => {
    if (layerStack[layerStack.length - 1] !== token) return;
    if (e.key === 'Escape' && onEscape && !e.defaultPrevented) {
      onEscape();
    } else if (e.key === 'Tab') {
      trapTab(e, root);
    }
  };

  function release(): void {
    if (released) return;
    released = true;
    document.removeEventListener('keydown', onKey);
    observer.disconnect();
    const i = layerStack.indexOf(token);
    if (i !== -1) layerStack.splice(i, 1);
    if (lockScroll) setScrollLock(token, false);
    if (restoreFocus && prev && prev.isConnected) {
      const a = document.activeElement;
      if (!a || a === document.body || root.contains(a)) prev.focus();
    }
  }

  function checkAttached(): void {
    if (root.isConnected) {
      if (attached) return;
      attached = true;
      onAttach?.();
      // Deferred a tick: dialog helpers hand the shell back first and fill the body right after.
      queueMicrotask(() => {
        if (!released && root.isConnected) focusInitial(root);
      });
    } else if (attached) {
      release();
    }
  }

  const observer = new MutationObserver(checkAttached);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('keydown', onKey);
  checkAttached();
  return release;
}
