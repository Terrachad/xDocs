import { expect, test, type Page } from '@playwright/test';

const ready = (page: Page) =>
  page.waitForFunction(() => document.querySelector('.surface-host .viewport') && !document.documentElement.classList.contains('is-loading'));

async function signUp(page: Page) {
  await page.goto('/sign-in?mode=create');
  await page.getByLabel('Name').fill('Home Tester');
  await page.getByLabel('Email').fill(`home-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`);
  await page.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/');
}

test('home shows a miniature of each surface, and the owner renames and deletes them', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await expect(page).toHaveURL(/\/s\//);
  await ready(page);
  const surface = new URL(page.url()).pathname;

  // Rename by typing over the board's title.
  const title = page.getByRole('heading', { name: 'Untitled surface', level: 1 });
  await title.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Trip to Milan');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Trip to Milan', level: 1 })).toBeVisible();

  await page.keyboard.press('s');
  await page.mouse.click(900, 520);
  await page.keyboard.type('Book the train');
  await page.keyboard.press('Escape');

  await page.locator('.wordmark').click();
  await expect(page).toHaveURL('/');
  await expect.poll(async () => {
    await page.reload();
    return page.locator(`a[href="${surface}"] svg`).count();
  }).toBe(1);
  await expect(page.locator(`a[href="${surface}"]`)).toContainText('Trip to Milan');

  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Delete Trip to Milan' }).click();
  await expect(page.locator(`a[href="${surface}"]`)).toHaveCount(0);
  const response = await page.goto(surface);
  expect(response?.status()).toBe(404);
});
