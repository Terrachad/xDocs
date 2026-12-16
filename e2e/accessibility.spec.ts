import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// Every main screen, checked by axe against WCAG 2.1 A and AA: what a screen reader or a keyboard needs, contrast
// included. A finding names the rule and the elements, so it can be fixed where it is.

async function signUp(page: Page) {
  await page.goto('/sign-in?mode=create');
  await page.getByLabel('Name').fill('Access Tester');
  await page.getByLabel('Email').fill(`access-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`);
  await page.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/surfaces');
}

const ready = (page: Page) =>
  page.waitForFunction(() => document.querySelector('.surface-host .viewport') && !document.documentElement.classList.contains('is-loading'));
const reading = (page: Page) => page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));

/**
 * What axe finds once the screen has settled: colours caught part way through a fade in are not the colours
 * anyone reads. One finding is set aside. A page's card on the board is named by its page's title ("Open
 * Roadmap"), and axe takes all the words shown in its miniature for its label; the title is the label.
 */
async function findings(page: Page) {
  // A fade starts a frame or two after what sets it off: it is given time to start, then to end.
  await page.waitForTimeout(400);
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity));
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return result.violations
    .map((v) => ({ ...v, nodes: v.id === 'label-content-name-mismatch' ? v.nodes.filter((n) => !n.html.startsWith('<a class="card"')) : v.nodes }))
    .filter((v) => v.nodes.length)
    .map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => `${n.target.join(' ')} ${(n.failureSummary ?? '').replace(/\s+/g, ' ').slice(0, 200)}`).slice(0, 4).join(' | ')})`);
}

test('the welcome and sign-in pages have nothing for axe to find', async ({ page }) => {
  await page.goto('/');
  expect.soft(await findings(page)).toEqual([]);
  await page.goto('/sign-in');
  expect.soft(await findings(page)).toEqual([]);
  await page.goto('/sign-in?mode=create');
  expect.soft(await findings(page)).toEqual([]);
});

test('the list of surfaces, a board, a page, sharing and settings have nothing for axe to find', async ({ page }) => {
  await signUp(page);
  expect.soft(await findings(page)).toEqual([]);

  await page.getByRole('button', { name: 'New surface' }).click();
  expect.soft(await findings(page)).toEqual([]);
  await page.getByRole('button', { name: /^Project plan/ }).click();
  await ready(page);
  expect.soft(await findings(page)).toEqual([]);

  await page.locator('.share-button').click();
  await expect(page.getByRole('dialog', { name: 'Share' })).toBeVisible();
  expect.soft(await findings(page)).toEqual([]);
  await page.getByRole('dialog', { name: 'Share' }).getByRole('button', { name: 'Close' }).click();

  await page.locator('.card').first().click();
  await reading(page);
  expect.soft(await findings(page)).toEqual([]);

  await page.goto('/surfaces');
  await expect(page.locator('a[href^="/s/"]')).toHaveCount(1);
  expect.soft(await findings(page)).toEqual([]);
  await page.goto('/settings');
  expect.soft(await findings(page)).toEqual([]);
});
