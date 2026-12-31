import { describe, it, expect } from 'vitest';
import {
  detectPlatform,
  installInstructions,
  resolveInstallState,
  resolveOfflineStatus,
  type OfflineInput,
  type PwaPlatform,
} from '../../src/core/pwa';

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  ipadOs: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36',
  chrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
  edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36 Edg/120.0',
  firefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:120.0) Gecko/20100101 Firefox/120.0',
  safari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
};

describe('detectPlatform', () => {
  it('detects iPhone', () => expect(detectPlatform(UA.iphone)).toBe('ios'));
  it('detects iPadOS posing as a Mac via touch points', () => expect(detectPlatform(UA.ipadOs, 5)).toBe('ios'));
  it('treats a real Mac Safari as desktop-safari', () => expect(detectPlatform(UA.safari, 0)).toBe('desktop-safari'));
  it('detects Android', () => expect(detectPlatform(UA.android)).toBe('android'));
  it('detects desktop Chrome and Edge as chromium', () => {
    expect(detectPlatform(UA.chrome)).toBe('desktop-chromium');
    expect(detectPlatform(UA.edge)).toBe('desktop-chromium');
  });
  it('detects Firefox', () => expect(detectPlatform(UA.firefox)).toBe('desktop-firefox'));
  it('falls back to other', () => {
    expect(detectPlatform('')).toBe('other');
    expect(detectPlatform('curl/8.0')).toBe('other');
  });
});

describe('resolveInstallState', () => {
  it('standalone wins over a pending prompt', () => {
    expect(resolveInstallState({ standalone: true, hasPrompt: true })).toBe('installed');
  });
  it('promptable when the browser gave us a prompt', () => {
    expect(resolveInstallState({ standalone: false, hasPrompt: true })).toBe('promptable');
  });
  it('manual otherwise', () => {
    expect(resolveInstallState({ standalone: false, hasPrompt: false })).toBe('manual');
  });
});

describe('installInstructions', () => {
  const platforms: PwaPlatform[] = ['ios', 'android', 'desktop-chromium', 'desktop-safari', 'desktop-firefox', 'other'];
  it('returns at least one step for every platform', () => {
    for (const p of platforms) expect(installInstructions(p).length).toBeGreaterThan(0);
  });
  it('iOS instructions mention Add to Home Screen', () => {
    expect(installInstructions('ios').join(' ')).toContain('Add to Home Screen');
  });
});

describe('resolveOfflineStatus', () => {
  const base: OfflineInput = { supported: true, secure: true, registered: false, active: false, installing: false, controlled: false };

  it('unsupported browser', () => expect(resolveOfflineStatus({ ...base, supported: false }).level).toBe('unsupported'));
  it('insecure context', () => {
    const s = resolveOfflineStatus({ ...base, secure: false });
    expect(s.level).toBe('unsupported');
    expect(s.label).toMatch(/HTTPS/);
  });
  it('ready when active and controlling the page', () => {
    expect(resolveOfflineStatus({ ...base, registered: true, active: true, controlled: true }).level).toBe('ready');
  });
  it('needs a reload when active but not yet controlling', () => {
    expect(resolveOfflineStatus({ ...base, registered: true, active: true }).level).toBe('needs-reload');
  });
  it('preparing while installing', () => {
    expect(resolveOfflineStatus({ ...base, registered: true, installing: true }).level).toBe('preparing');
  });
  it('unavailable with no registration', () => {
    expect(resolveOfflineStatus(base).level).toBe('unavailable');
  });
});
