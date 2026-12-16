import { createRequire } from 'node:module';
import { defineConfig } from '@playwright/test';

const require = createRequire(import.meta.url);
const { executablePath } = require('./prototype/checks/harness.cjs') as { executablePath: () => string | undefined };

const PORT = 3202;

/**
 * xDocs with no sync server at all, as `npm run dev:app` runs it: each browser keeps its surfaces itself. A run of
 * its own (`npm run test:e2e:local`), on its own server, port and local database, apart from the live-sync tests.
 */
export default defineConfig({
  testDir: './e2e-local',
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: 'test-results/local',
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1891, height: 884 },
    launchOptions: { executablePath: executablePath() },
  },
  webServer: {
    command: `npx next dev --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: true,
    timeout: 180_000,
    // Empty values win over .env.local: no sync server, no outside sign-in, no call boards.
    env: {
      NEXT_DIST_DIR: '.next-local',
      DATABASE_URL: '',
      LOCAL_DATABASE_DIR: '.data/test-db-local',
      BETTER_AUTH_URL: `http://localhost:${PORT}`,
      GITHUB_CLIENT_ID: '',
      GITHUB_CLIENT_SECRET: '',
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
      SYNC_URL: '',
      SYNC_SECRET: '',
      CALL_BOARD_SECRET: '',
      CALL_BOARD_ORIGINS: '',
    },
  },
});
