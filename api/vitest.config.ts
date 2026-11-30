import { defineConfig } from 'vitest/config';

// Unit tests: no database, no network (they use MemoryNoteStore).
export default defineConfig({
  test: {
    name: 'api',
    root: import.meta.dirname,
    include: ['test/**/*.test.ts'],
    exclude: ['test/integration/**'],
  },
});
