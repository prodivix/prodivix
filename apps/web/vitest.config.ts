import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { createWebResolveAliases } from './config/resolveAliases.ts';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: createWebResolveAliases(),
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
  },
});
