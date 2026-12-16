/* eslint-disable @typescript-eslint/no-require-imports -- a plain Node script, run with node */
// The pictures in the README: surfaces made from the templates, framed as someone would show them. Each run makes a
// fresh account on the app (a local one: the test server on port 3201 unless APP says otherwise), so the pictures
// always show the app as it is now.
//
//   npm run showcase -- [out dir]        (docs/showcase unless given)
const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');
const { executablePath } = require('../prototype/checks/harness.cjs');

const OUT = path.resolve(process.argv[2] || path.join('docs', 'showcase'));
const APP = process.env.APP || 'http://localhost:3201';
const DESK = { viewport: { width: 1600, height: 900 } };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

async function account(browser, options, colour) {
  const context = await browser.newContext(options);
  if (colour) await context.addInitScript(() => localStorage.setItem('xdocs-colour', 'on'));
  const page = await context.newPage();
  await page.goto(`${APP}/sign-in?mode=create`);
  await page.getByLabel('Name').fill('Ada Park');
  await page.getByLabel('Email').fill(`showcase-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`);
  await page.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await page.keyboard.press('Enter');
  await page.waitForURL(`${APP}/surfaces`, { timeout: 30000 });
  return { context, page };
}

/** A new surface from a template, open on its board once it has settled. */
async function fromTemplate(page, template) {
  await page.goto(`${APP}/surfaces`);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.locator(`[data-template="${template}"]`).first().click();
  await page.waitForURL(/\/s\//, { timeout: 30000 });
  await page.waitForFunction(() => !document.documentElement.classList.contains('is-loading') && document.querySelector('.toolbar button'), null, { timeout: 45000 });
  await page.waitForTimeout(1500);
  return page.url();
}

async function openPage(page) {
  await page.locator('.card').first().click();
  await page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));
  await page.waitForTimeout(1200);
}

const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: executablePath() });

  // Black and white, the look xDocs opens in.
  {
    const { context, page } = await account(browser, DESK, false);
    await fromTemplate(page, 'sprint');
    await shot(page, 'sprint-board');
    // Into the board inside the board.
    const thumb = page.locator('.world > .board-card .thumb').first();
    const box = await thumb.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(1600);
    await shot(page, 'sprint-prototype');
    await fromTemplate(page, 'brainstorm');
    await shot(page, 'brainstorm-board');
    await context.close();
  }

  // Colour.
  {
    const { context, page } = await account(browser, DESK, true);
    await fromTemplate(page, 'journey');
    await shot(page, 'journey-board');
    await fromTemplate(page, 'plan');
    await shot(page, 'plan-board');
    await fromTemplate(page, 'sprint');
    await openPage(page);
    // Down to the map: a board between the paragraphs and a note on the page.
    await page.evaluate(() => {
      const board = document.querySelector('.card.is-open .board-block');
      if (board) window.scrollBy(0, board.getBoundingClientRect().top - 150);
    });
    await page.waitForTimeout(900);
    await shot(page, 'sprint-page');
    await fromTemplate(page, 'launch');
    await page.goto(`${APP}/surfaces`);
    await page.getByRole('button', { name: 'Tiles' }).click();
    await page.waitForTimeout(1200);
    await shot(page, 'surfaces');
    await context.close();
  }

  // A phone, reading the sprint's page.
  {
    const { context, page } = await account(browser, PHONE, false);
    await fromTemplate(page, 'sprint');
    await page.locator('.card').first().tap();
    await page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));
    await page.waitForTimeout(1200);
    await shot(page, 'phone-page');
    await context.close();
  }

  await browser.close();
  console.log(`Pictures in ${OUT}`);
})();
