import { createRequire } from 'node:module';
import { defineConfig } from '@playwright/test';

const require = createRequire(import.meta.url);
const { executablePath } = require('./prototype/checks/harness.cjs') as { executablePath: () => string | undefined };

const PORT = 3201;

/**
 * The browser tests run on their own server and their own local database, with every outside
 * service switched off, so a test run never touches the Neon database or the Liveblocks project.
 */
export default defineConfig({
  testDir: './e2e',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  outputDir: 'test-results',
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1891, height: 884 },
    launchOptions: { executablePath: executablePath() },
  },
  projects: [
    { name: 'desktop', testIgnore: /phone\.spec/ },
    { name: 'phone', testMatch: /phone\.spec/, use: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } },
  ],
  webServer: {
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
      LIVEBLOCKS_SECRET_KEY: '',
    },
  },
});
