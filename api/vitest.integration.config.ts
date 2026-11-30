import { defineConfig } from 'vitest/config';

// Integration tests: the HTTP API against a real Postgres at DATABASE_URL (nexa.yaml `integration`, service `postgres`).
// Files run one after another because they share the database.
export default defineConfig({
  test: {
    name: 'integration',
    root: import.meta.dirname,
    include: ['test/integration/**/*.int.test.ts'],
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 90_000,
  },
});
