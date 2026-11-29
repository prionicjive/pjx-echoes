import { defineConfig } from 'vitest/config';

// Standalone on purpose: vite.config.ts carries the PWA plugin and the two-entry build input.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
