import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  clampStep,
  TUTORIAL_STEPS,
  hasSeenTutorial,
  markTutorialSeen,
} from '../../src/features/tutorial/steps.js';

describe('clampStep', () => {
  it('clamps to bounds', () => {
    expect(clampStep(-1)).toBe(0);
    expect(clampStep(TUTORIAL_STEPS.length)).toBe(TUTORIAL_STEPS.length - 1);
  });
  it('rounds floats', () => {
    expect(clampStep(1.2)).toBe(1);
    expect(clampStep(1.8)).toBe(2);
  });
});

describe('TUTORIAL_STEPS', () => {
  it('has the expected six steps', () => expect(TUTORIAL_STEPS.length).toBe(6));
  it('each step has title, body, icon', () => {
    for (const s of TUTORIAL_STEPS) {
      expect(s.title.length).toBeGreaterThan(0);
      expect(s.body.length).toBeGreaterThan(0);
      expect(s.icon.length).toBeGreaterThan(0);
    }
  });
});

describe('persistence via db (in-memory fallback)', () => {
  beforeEach(() => {
    vi.resetModules(); // clear module-level caches
  });

  it('defaults to false', async () => {
    expect(await hasSeenTutorial()).toBe(false);
  });

  it('mark then read back true', async () => {
    await markTutorialSeen();
    expect(await hasSeenTutorial()).toBe(true);
  });
});