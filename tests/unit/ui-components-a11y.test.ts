import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Input, Textarea, Select } from '../../src/ui/components/Input.js';
import { Button, IconButton } from '../../src/ui/components/Button.js';
import { toast, dismissAll } from '../../src/ui/components/Toast.js';
import { AvatarDropdown, ErrorBoundary, SyncStatus } from '../../src/ui/components/NewComponents.js';

const tick = async (n = 3) => {
  for (let i = 0; i < n; i++) await Promise.resolve();
};

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('Input / Textarea / Select', () => {
  it('links the label, the error and aria-invalid', () => {
    const el = Input({ id: 'email', label: 'Email', error: 'Required', required: true });
    const input = el.querySelector('input')!;
    expect(el.querySelector('label')!.getAttribute('for')).toBe('email');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('email-error');
    const err = el.querySelector('#email-error')!;
    expect(err.getAttribute('role')).toBe('alert');
    expect(err.textContent).toContain('Required');
    // the visual required star must not be read out
    expect(el.querySelector('label [aria-hidden="true"]')?.textContent).toBe('*');
  });

  it('describes the field by its helper text when there is no error', () => {
    const el = Input({ id: 'n', helperText: 'Any name' });
    const input = el.querySelector('input')!;
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(input.getAttribute('aria-describedby')).toBe('n-help');
  });

  it('escapes value, placeholder and name', () => {
    const el = Input({ id: 'x', value: '"><script>1</script>', placeholder: 'a"b', name: 'n"m' });
    const input = el.querySelector('input')!;
    expect(el.querySelector('script')).toBeNull();
    expect(input.value).toBe('"><script>1</script>');
    expect(input.getAttribute('placeholder')).toBe('a"b');
    expect(input.getAttribute('name')).toBe('n"m');
  });

  it('stringifies to markup for template interpolation', () => {
    expect(`${Input({ id: 'q' })}`).toContain('<input');
  });

  it('Textarea applies name and escapes its content', () => {
    const el = Textarea({ id: 't', name: 'notes', value: '</textarea><b>x</b>' });
    const ta = el.querySelector('textarea')!;
    expect(ta.getAttribute('name')).toBe('notes');
    expect(ta.value).toBe('</textarea><b>x</b>');
    expect(el.querySelector('b')).toBeNull();
  });

  it('Select honours value and escapes options', () => {
    const el = Select({
      id: 's',
      value: 'b',
      options: [
        { value: 'a', label: 'A' },
        { value: 'b', label: '<i>B</i>' },
      ],
      error: 'Pick one',
    });
    const sel = el.querySelector('select')!;
    expect(sel.value).toBe('b');
    expect(sel.getAttribute('aria-invalid')).toBe('true');
    expect(el.querySelector('option i')).toBeNull();
  });

  it('Select shows the placeholder when there is no value', () => {
    const el = Select({ id: 's2', options: [{ value: 'a', label: 'A' }], placeholder: 'Choose' });
    const sel = el.querySelector('select')!;
    expect(sel.value).toBe('');
    expect(sel.selectedOptions[0].textContent).toBe('Choose');
  });
});

describe('Button / IconButton', () => {
  it('keeps an HTMLElement child when icons are given', () => {
    const child = document.createElement('strong');
    child.textContent = 'Save';
    const b = Button({ children: child, leftIcon: 'save', rightIcon: 'arrow-right' });
    expect(b.querySelector('strong')).toBe(child);
    const order = Array.from(b.children).map(c => c.tagName);
    expect(order).toEqual(['SPAN', 'STRONG', 'SPAN']);
    expect(b.querySelectorAll('[aria-hidden="true"]').length).toBe(2);
  });

  it('marks the loading state busy and disabled', () => {
    const b = Button({ children: 'Go', loading: true });
    expect(b.getAttribute('aria-busy')).toBe('true');
    expect(b.disabled).toBe(true);
  });

  it('IconButton is labelled and hides its icon from assistive tech', () => {
    const b = IconButton({ icon: 'x', onClick: () => {}, 'aria-label': 'Close' });
    expect(b.getAttribute('aria-label')).toBe('Close');
    expect(b.querySelector('i')!.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('Toast', () => {
  it('announces through one real live region and escapes the message', () => {
    vi.useFakeTimers();
    try {
      toast('<img src=x onerror=1> saved', 'success', { duration: 0 });
      const live = document.getElementById('toast-live-region')!;
      expect(live).not.toBeNull();
      expect(live.getAttribute('role')).toBe('status');
      expect(live.textContent).toContain('saved');
      const region = document.querySelector('[aria-label="Notifications"]')!;
      expect(region.hasAttribute('aria-live')).toBe(false);
      expect(region.querySelector('img')).toBeNull();
      expect(region.querySelector('[data-dismiss]')!.getAttribute('aria-label')).toBe('Dismiss notification');
      dismissAll();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('NewComponents', () => {
  it('SyncStatus is a status region', () => {
    expect(SyncStatus({ status: 'syncing' }).getAttribute('role')).toBe('status');
  });

  it('ErrorBoundary escapes the error message', () => {
    // Make the first appendChild (the boundary mounting its child) throw, so the default error UI renders.
    const spy = vi.spyOn(Node.prototype, 'appendChild').mockImplementationOnce(() => {
      throw new Error('<img src=x onerror=1>');
    });
    const bad = ErrorBoundary({ children: document.createElement('div') });
    spy.mockRestore();
    document.body.appendChild(bad);
    expect(bad.querySelector('img')).toBeNull();
    expect(bad.textContent).toContain('<img src=x onerror=1>');
    expect(bad.querySelector('[role="alert"]')).not.toBeNull();
  });

  describe('AvatarDropdown', () => {
    const make = () => {
      const onLogout = vi.fn();
      const el = AvatarDropdown({ user: { name: 'Ada', major: 'Math' } as never, onProfile: () => {}, onLogout });
      document.body.appendChild(el);
      const btn = el.querySelector('button[aria-haspopup]') as HTMLButtonElement;
      const menu = el.querySelector('[role="menu"]') as HTMLElement;
      return { el, btn, menu, onLogout };
    };

    it('exposes menu semantics and keeps the closed menu out of the tab order', () => {
      const { btn, menu } = make();
      expect(btn.getAttribute('aria-label')).toBe('Account menu');
      expect(btn.getAttribute('aria-expanded')).toBe('false');
      expect(btn.getAttribute('aria-controls')).toBe(menu.id);
      expect(menu.hasAttribute('inert')).toBe(true);
      expect(menu.querySelectorAll('[role="menuitem"]').length).toBe(2);
    });

    it('opens, focuses the first item, and closes on Escape returning focus to the button', async () => {
      const { btn, menu } = make();
      btn.click();
      await tick();
      expect(btn.getAttribute('aria-expanded')).toBe('true');
      expect(menu.hasAttribute('inert')).toBe(false);
      expect(document.activeElement).toBe(menu.querySelector('[role="menuitem"]'));
      menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(btn.getAttribute('aria-expanded')).toBe('false');
      expect(menu.hasAttribute('inert')).toBe(true);
      expect(document.activeElement).toBe(btn);
    });

    it('closes on an outside click and updates aria-expanded', () => {
      const { btn } = make();
      btn.click();
      expect(btn.getAttribute('aria-expanded')).toBe('true');
      document.body.click();
      expect(btn.getAttribute('aria-expanded')).toBe('false');
    });

    it('arrow keys move between items and choosing an item closes the menu', () => {
      const { btn, menu, onLogout } = make();
      btn.click();
      const items = menu.querySelectorAll<HTMLElement>('[role="menuitem"]');
      menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      expect(document.activeElement).toBe(items[1]);
      items[1].click();
      expect(onLogout).toHaveBeenCalled();
      expect(btn.getAttribute('aria-expanded')).toBe('false');
    });
  });
});
