import { defineConfig } from 'vitest/config';

// `pnpm test`: every unit project in one run, one JUnit report (reports/unit.xml, nexa.yaml `unit`).
// Integration tests (they need Postgres) are a separate config: api/vitest.integration.config.ts.
export default defineConfig({
  test: {
    projects: [
      'api/vitest.config.ts',
      'web/vite.config.ts',
      { test: { name: 'deploy', root: 'deploy', include: ['hook/**/*.test.mjs'], environment: 'node' } },
    ],
  },
});
