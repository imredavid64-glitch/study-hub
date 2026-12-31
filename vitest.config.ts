import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/unit/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: ['node_modules/', 'tests/', '*.config.ts', 'convex/'],
    },
    // Per-file environment override via environmentMatchGlobs
    environmentMatchGlobs: [
      ['tests/unit/anki-apkg.test.ts', 'node'],
    ],
  },
});