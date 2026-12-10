import 'server-only';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { schema } from './schema';

export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;

const MIGRATIONS = path.join(process.cwd(), 'drizzle');
const LOCAL_DATA = process.env.LOCAL_DATABASE_DIR ?? path.join(process.cwd(), '.data', 'db');

/** Neon when DATABASE_URL is set. Otherwise a Postgres file on this machine, migrated on first use. */
async function connect(): Promise<Database> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const [{ Pool }, { drizzle }] = await Promise.all([
      import('@neondatabase/serverless'),
      import('drizzle-orm/neon-serverless'),
    ]);
    return drizzle({ client: new Pool({ connectionString: url }), schema }) as unknown as Database;
  }

  const [{ PGlite }, { drizzle }, { migrate }] = await Promise.all([
    import('@electric-sql/pglite'),
    import('drizzle-orm/pglite'),
    import('drizzle-orm/pglite/migrator'),
  ]);
  mkdirSync(LOCAL_DATA, { recursive: true });
  const db = drizzle({ client: new PGlite(LOCAL_DATA), schema });
  await migrate(db, { migrationsFolder: MIGRATIONS });
  return db as unknown as Database;
}

// Opened on first use, never at import: the build loads this module in several workers at once.
// Kept on globalThis because Next bundles route handlers and pages as separate copies of this module,
// and the local database file must have exactly one owner per process.
const shared = globalThis as typeof globalThis & { xdocsDb?: Promise<Database> };

export function getDb(): Promise<Database> {
  shared.xdocsDb ??= connect().catch((error) => {
    shared.xdocsDb = undefined;
    throw error;
  });
  return shared.xdocsDb;
}
