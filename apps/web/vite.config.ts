import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createWebResolveAliases } from './config/resolveAliases.ts';
import { studioApiPlugin } from './server/studioApiPlugin.ts';

export default defineConfig({
  plugins: [react(), studioApiPlugin()],
  resolve: {
    dedupe: ['react', 'react-dom', 'react-router'],
    alias: createWebResolveAliases(),
  },
  server: {
    port: 5173,
  },
  preview: {
    port: 4173,
  },
});
