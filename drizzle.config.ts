import { loadEnvConfig } from '@next/env';
import { defineConfig } from 'drizzle-kit';

// The same .env files the app reads, so `npm run db:migrate` reaches the database the app uses.
loadEnvConfig(process.cwd());

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/server/db/schema.ts',
  out: './drizzle',
  ...(process.env.DATABASE_URL ? { dbCredentials: { url: process.env.DATABASE_URL } } : {}),
});
