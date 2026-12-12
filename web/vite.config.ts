/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://localhost:3000', '/health': 'http://localhost:3000' } },
  test: { name: 'web', root: import.meta.dirname, environment: 'jsdom', globals: true, setupFiles: ['./src/setup.ts'] },
});
