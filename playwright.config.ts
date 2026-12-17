import { createRequire } from 'node:module';
import { defineConfig } from '@playwright/test';

const require = createRequire(import.meta.url);
const { executablePath } = require('./prototype/checks/harness.cjs') as { executablePath: () => string | undefined };

const PORT = 3201;
const SYNC_PORT = 3211;
// The test sync server's own secret; it signs nothing outside a test run.
const SYNC_SECRET = 'check-secret-for-local-runs-0123456789abcdef';

/**
 * The browser tests run on their own server, their own local database and their own sync server (the
 * same Worker the site uses, run locally by Wrangler), with every outside service switched off, so a test
 * run never touches the Neon database or the deployed sync server.
 */
export default defineConfig({
  testDir: './e2e',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  outputDir: 'test-results',
  // A development server compiles each route the first time it is asked for; give it the time.
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1891, height: 884 },
    launchOptions: { executablePath: executablePath() },
  },
  projects: [
    { name: 'desktop', testIgnore: /phone[\w-]*\.spec/ },
    { name: 'phone', testMatch: /phone[\w-]*\.spec/, use: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } },
  ],
  webServer: [
    {
      command: `npx wrangler dev --config sync/wrangler.toml --port ${SYNC_PORT} --ip 127.0.0.1 --persist-to .data/test-sync --var SYNC_SECRET:${SYNC_SECRET} --show-interactive-dev-session=false`,
      url: `http://127.0.0.1:${SYNC_PORT}/health`,
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      command: `npx next dev --port ${PORT}`,
      url: `http://localhost:${PORT}/sign-in`,
      // Reuses a test server already running on this port, as started by the same command and env.
      reuseExistingServer: true,
      timeout: 120_000,
      // Empty values win over .env.local: Next never lets a file replace a variable that is already set.
      env: {
        NEXT_DIST_DIR: '.next-test',
        DATABASE_URL: '',
        LOCAL_DATABASE_DIR: '.data/test-db',
        BETTER_AUTH_URL: `http://localhost:${PORT}`,
        GITHUB_CLIENT_ID: '',
        GITHUB_CLIENT_SECRET: '',
        GOOGLE_CLIENT_ID: '',
        GOOGLE_CLIENT_SECRET: '',
        SYNC_URL: `ws://127.0.0.1:${SYNC_PORT}`,
        SYNC_SECRET,
        // Call mode, framed by a page of the app itself, stands in for a MeetSphere call.
        CALL_BOARD_SECRET: 'call-board-secret-for-local-runs-0123456789',
        CALL_BOARD_ORIGINS: `http://localhost:${PORT}`,
        // Access given by a call runs out within the test (12 hours on the site).
        CALL_ACCESS_SECONDS: '6',
      },
    },
  ],
});
