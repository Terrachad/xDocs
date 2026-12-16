import { expect, test, type Page } from '@playwright/test';

// With no sync server the browser keeps each surface itself: everything written stays through a reload.

async function signUp(page: Page) {
  await page.goto('/sign-in?mode=create');
  await page.getByLabel('Name').fill('Local Tester');
  await page.getByLabel('Email').fill(`local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`);
  await page.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/surfaces');
}

const ready = (page: Page) =>
  page.waitForFunction(() => document.querySelector('.surface-host .viewport') && !document.documentElement.classList.contains('is-loading'));
const reading = (page: Page) => page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));

test('with no sync server a page, its words and a sticky are kept in the browser through a reload, and undo works', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  // No one else can be here: the row of who is here stays empty.
  await expect(page.locator('.here .here-tag')).toHaveCount(0);

  await page.keyboard.press('n');
  await page.locator('.card').click();
  await reading(page);
  await page.waitForTimeout(900);
  await page.keyboard.type('Kept here');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Written with no server.');
  await page.locator('.back').click();
  await page.waitForFunction(() => !document.documentElement.classList.contains('is-reading-page'));

  await page.keyboard.press('s');
  await page.mouse.click(1300, 500);
  await page.keyboard.type('Local note');
  await page.keyboard.press('Escape');
  await expect(page.locator('.world > .sticky')).toHaveText(['Local note']);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect(page.locator('.world > .sticky')).toHaveText(['']);
  await page.keyboard.press('Control+Shift+z');
  await expect(page.locator('.world > .sticky')).toHaveText(['Local note']);

  await page.reload();
  await ready(page);
  await expect(page.locator('.world > .sticky')).toHaveText(['Local note']);
  await expect(page.locator('.label .t')).toHaveText(['Kept here']);
  await page.locator('.card').click();
  await reading(page);
  await expect(page.locator('.card.is-open .sheet > p').filter({ hasText: 'Written with no server.' })).toHaveCount(1);
});
