import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@prodivix/ai': fileURLToPath(
        new URL('../ai/src/index.ts', import.meta.url)
      ),
      '@prodivix/code-pir': fileURLToPath(
        new URL('../code-pir/src/index.ts', import.meta.url)
      ),
      '@prodivix/shared/canonical': fileURLToPath(
        new URL('../shared/src/canonical/index.ts', import.meta.url)
      ),
      '@prodivix/shared/safety': fileURLToPath(
        new URL('../shared/src/safety/index.ts', import.meta.url)
      ),
      '@prodivix/shared': fileURLToPath(
        new URL('../shared/src/index.ts', import.meta.url)
      ),
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60_000,
    hookTimeout: 30_000,
  },
});
