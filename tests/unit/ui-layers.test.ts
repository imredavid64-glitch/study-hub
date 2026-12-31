import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { activateLayer, focusableIn } from '../../src/ui/a11y.js';
import { Modal, AlertDialog } from '../../src/ui/components/Modal.js';
import { openDialog, confirmDialog } from '../../src/ui/kit.js';

const tick = async (n = 3) => {
  for (let i = 0; i < n; i++) await Promise.resolve();
};

const key = (k: string, init: KeyboardEventInit = {}) =>
  document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));

function makeRoot(html: string): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = html;
  document.body.appendChild(root);
  return root;
}

beforeEach(() => {
  document.body.innerHTML = '';
  document.body.style.overflow = '';
});

afterEach(() => {
  document.body.innerHTML = '';
  document.body.style.overflow = '';
});

describe('activateLayer', () => {
  it('moves focus to [data-autofocus] first', async () => {
    const root = makeRoot('<input id="a"><button id="b" data-autofocus>ok</button>');
    activateLayer(root);
    await tick();
    expect(document.activeElement?.id).toBe('b');
  });

  it('falls back to the first field, then to a non-close control', async () => {
    const r1 = makeRoot('<button data-close>x</button><input id="f"><button>go</button>');
    const rel = activateLayer(r1);
    await tick();
    expect(document.activeElement?.id).toBe('f');
    rel();
    r1.remove();

    const r2 = makeRoot('<button data-close id="c">x</button><button id="go">go</button>');
    activateLayer(r2);
    await tick();
    expect(document.activeElement?.id).toBe('go');
  });

  it('only the topmost layer reacts to Escape', async () => {
    const a = makeRoot('<button>a</button>');
    const b = makeRoot('<button>b</button>');
    const escA = vi.fn();
    const escB = vi.fn();
    activateLayer(a, { onEscape: escA });
    const relB = activateLayer(b, { onEscape: escB });
    await tick();
    key('Escape');
    expect(escB).toHaveBeenCalledTimes(1);
    expect(escA).not.toHaveBeenCalled();
    relB();
    key('Escape');
    expect(escA).toHaveBeenCalledTimes(1);
  });

  it('wraps Tab and Shift+Tab at the edges', async () => {
    const root = makeRoot('<button id="first">1</button><button id="last">2</button>');
    activateLayer(root);
    await tick();
    (document.getElementById('last') as HTMLElement).focus();
    key('Tab');
    expect(document.activeElement?.id).toBe('first');
    key('Tab', { shiftKey: true });
    expect(document.activeElement?.id).toBe('last');
  });

  it('returns focus to the opener on release', async () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    const root = makeRoot('<input id="i">');
    const release = activateLayer(root);
    await tick();
    expect(document.activeElement?.id).toBe('i');
    release();
    expect(document.activeElement).toBe(opener);
  });

  it('ref-counts the scroll lock across layers', () => {
    const a = makeRoot('<button>a</button>');
    const b = makeRoot('<button>b</button>');
    const relA = activateLayer(a);
    const relB = activateLayer(b);
    expect(document.body.style.overflow).toBe('hidden');
    relB();
    expect(document.body.style.overflow).toBe('hidden');
    relA();
    expect(document.body.style.overflow).toBe('');
  });

  it('releases itself (scroll lock, escape) when its root is detached by someone else', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = document.createElement('div');
    root.innerHTML = '<button>x</button>';
    host.appendChild(root);
    const onEscape = vi.fn();
    activateLayer(root, { onEscape });
    await tick();
    expect(document.body.style.overflow).toBe('hidden');
    host.innerHTML = '';
    await tick();
    expect(document.body.style.overflow).toBe('');
    key('Escape');
    expect(onEscape).not.toHaveBeenCalled();
  });

  it('focusableIn skips inert and hidden subtrees', () => {
    const root = makeRoot('<button id="a">a</button><div inert><button id="b">b</button></div><div hidden><button id="c">c</button></div>');
    expect(focusableIn(root).map(e => e.id)).toEqual(['a']);
  });
});

describe('Modal / AlertDialog', () => {
  it('labels the dialog by its title and escapes the title', () => {
    const m = Modal({ isOpen: true, onClose: () => {}, title: '<b>Hi</b>', description: 'desc', children: 'body' });
    document.body.appendChild(m);
    const dlg = m.querySelector('[role="dialog"]') as HTMLElement;
    const labelledBy = dlg.getAttribute('aria-labelledby')!;
    expect(m.querySelector(`#${labelledBy}`)?.textContent).toBe('<b>Hi</b>');
    expect(m.querySelector('h2 b')).toBeNull();
    expect(dlg.getAttribute('aria-describedby')).toBeTruthy();
  });

  it('uses unique ids for two modals', () => {
    const a = Modal({ isOpen: false, onClose: () => {}, title: 'A', children: '' });
    const b = Modal({ isOpen: false, onClose: () => {}, title: 'B', children: '' });
    const ida = a.querySelector('[role="dialog"]')!.getAttribute('aria-labelledby');
    const idb = b.querySelector('[role="dialog"]')!.getAttribute('aria-labelledby');
    expect(ida).not.toBe(idb);
  });

  it('falls back to aria-label when there is no title', () => {
    const m = Modal({ isOpen: false, onClose: () => {}, children: 'x' });
    expect(m.querySelector('[role="dialog"]')!.getAttribute('aria-label')).toBe('Dialog');
  });

  it('closes on Escape unless closeOnEscape is false, and focuses inside when opened', async () => {
    const onClose = vi.fn();
    const m = Modal({ isOpen: true, onClose, title: 'T', children: '<input id="f">' });
    document.body.appendChild(m);
    await tick();
    expect(document.activeElement?.id).toBe('f');
    key('Escape');
    expect(onClose).toHaveBeenCalledTimes(1);

    document.body.innerHTML = '';
    await tick();
    const off = vi.fn();
    const m2 = Modal({ isOpen: true, onClose: off, title: 'T', children: 'x', closeOnEscape: false });
    document.body.appendChild(m2);
    await tick();
    key('Escape');
    expect(off).not.toHaveBeenCalled();
  });

  it('AlertDialog focuses Cancel first and honours the primary variant', async () => {
    const d = AlertDialog({ isOpen: true, onClose: () => {}, onConfirm: () => {}, title: 'Delete?', message: 'm', variant: 'primary' });
    document.body.appendChild(d);
    await tick();
    expect(document.activeElement?.hasAttribute('data-cancel')).toBe(true);
    expect(d.querySelector('[data-confirm]')!.className).toContain('--color-accent');
  });

  it('AlertDialog escapes button labels', () => {
    const d = AlertDialog({ isOpen: false, onClose: () => {}, onConfirm: () => {}, title: 't', message: 'm', confirmText: '<i>go</i>' });
    expect(d.querySelector('[data-confirm] i')).toBeNull();
  });
});

describe('openDialog / confirmDialog', () => {
  it('opens a labelled dialog, closes on Escape, backdrop and the close button, and restores focus', async () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    const onClose = vi.fn();
    const d = openDialog('My <title>', { onClose });
    const dlg = d.el.querySelector('[role="dialog"]')!;
    expect(dlg.getAttribute('aria-label')).toBe('My <title>');
    expect(dlg.getAttribute('aria-modal')).toBe('true');
    d.body.innerHTML = '<input id="field">';
    await tick();
    expect(document.activeElement?.id).toBe('field');
    key('Escape');
    expect(document.body.contains(d.el)).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(opener);

    const d2 = openDialog('Two');
    (d2.el.querySelector('[data-close]') as HTMLElement).click();
    expect(document.body.contains(d2.el)).toBe(false);

    const d3 = openDialog('Three');
    d3.el.click();
    expect(document.body.contains(d3.el)).toBe(false);
  });

  it('stacked dialogs close one at a time with Escape', async () => {
    const a = openDialog('A');
    const b = openDialog('B');
    await tick();
    key('Escape');
    expect(document.body.contains(b.el)).toBe(false);
    expect(document.body.contains(a.el)).toBe(true);
    key('Escape');
    expect(document.body.contains(a.el)).toBe(false);
  });

  it('close() is idempotent and onClose fires once', () => {
    const onClose = vi.fn();
    const d = openDialog('X', { onClose });
    d.close();
    d.close();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('confirmDialog resolves false on Escape, true on confirm, and focuses Cancel', async () => {
    const p1 = confirmDialog('Really?', 'Delete');
    await tick();
    expect((document.activeElement as HTMLElement).hasAttribute('data-no')).toBe(true);
    key('Escape');
    await expect(p1).resolves.toBe(false);

    const p2 = confirmDialog('Really?');
    await tick();
    (document.querySelector('[data-yes]') as HTMLElement).click();
    await expect(p2).resolves.toBe(true);
  });
});
