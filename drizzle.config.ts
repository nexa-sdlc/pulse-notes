import { defineConfig } from 'drizzle-kit';

// `pnpm db:generate` writes a new SQL migration to drizzle/ from the schema. Migrations are applied by the API on start.
export default defineConfig({
  dialect: 'postgresql',
  schema: './api/src/db/schema.ts',
  out: './drizzle',
});
