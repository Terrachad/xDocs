// Runs every prototype check one after another and adds up the results.
//   npm run prototype:check            the prototype (start it first: npm run prototype)
//   npm run prototype:check -- --app   the same checks on a sample surface in the app's test server
// Names after the flags pick suites: npm run prototype:check -- share find
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { executablePath, outDir } = require('./harness.cjs');

const SUITES = ['more', 'editing', 'connect', 'stickers', 'find', 'share', 'motion-touch'];
const APP = (process.env.APP_URL || 'http://localhost:3201').replace(/\/$/, '');
const args = process.argv.slice(2);
const inApp = args.includes('--app');
const only = args.filter((arg) => !arg.startsWith('--'));

/** Makes a fresh account on the app's test server, opens a sample surface and keeps the session. */
async function appSession() {
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ headless: true, executablePath: executablePath() });
  const page = await (await browser.newContext()).newPage();
  await page.goto(`${APP}/sign-in?mode=create`);
  await page.getByLabel('Name').fill('Check Runner');
  await page.getByLabel('Email').fill(`checks-${Date.now()}@example.test`);
  await page.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await page.keyboard.press('Enter');
  await page.waitForURL(`${APP}/`);
  const storageState = path.join(outDir('app'), 'session.json');
  await page.context().storageState({ path: storageState });
  await page.getByRole('button', { name: /Open the sample/ }).click();
  await page.waitForURL(/\/s\/\w+$/);
  const surface = page.url();
  await browser.close();
  return { SURFACE_URL: surface, STORAGE_STATE: storageState };
}

(async () => {
  const env = { ...process.env, ...(inApp ? await appSession() : {}) };
  if (inApp) console.log(`On ${env.SURFACE_URL}\n`);
  let passed = 0;
  let failed = 0;
  // Sharing by copy belongs to the prototype; the app shares with roles instead.
  const suites = only.length ? only : SUITES.filter((suite) => !(inApp && suite === 'share'));
  for (const suite of suites) {
    const run = spawnSync(process.execPath, [path.join(__dirname, `${suite}.cjs`)], { encoding: 'utf8', env });
    const lines = (run.stdout || '').split('\n').filter(Boolean);
    const pass = lines.filter((line) => line.startsWith('PASS')).length;
    const fail = lines.filter((line) => line.startsWith('FAIL'));
    passed += pass;
    failed += fail.length + (run.status === 0 ? 0 : 1);
    console.log(`${suite}: ${pass} passed${fail.length ? `, ${fail.length} failed` : ''}${run.status === 0 ? '' : ', stopped early'}`);
    for (const line of fail) console.log(`  ${line}`);
    if (run.status !== 0) console.log((run.stderr || '').trim().split('\n').slice(0, 6).map((line) => `  ${line}`).join('\n'));
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (fs.existsSync(env.STORAGE_STATE || '')) fs.rmSync(env.STORAGE_STATE);
  process.exit(failed ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
