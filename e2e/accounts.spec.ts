import { expect, test } from '@playwright/test';

const password = () => `pw-${Math.random().toString(36).slice(2, 12)}`;
const email = (tag: string) => `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`;

test('signed out, the front door is the landing page and every other screen leads to sign in', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Pages and boards on one live surface.', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Make an account' }).first()).toHaveAttribute('href', '/sign-in?mode=create');
  await page.getByRole('navigation', { name: 'Account' }).getByRole('link', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.goto('/settings');
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fsettings/);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  // No keys in the test server, so no third-party buttons.
  await expect(page.getByText(/Continue with/)).toHaveCount(0);
});

test('make an account, make a surface, sign out, sign back in', async ({ page }) => {
  const address = email('maker');
  const secret = password();
  await page.goto('/sign-in');
  await page.getByRole('link', { name: 'Make an account' }).click();
  await expect(page.getByRole('heading', { name: 'Make an account' })).toBeVisible();
  await page.getByLabel('Name').fill('Олена Тест');
  await page.getByLabel('Email').fill(address);
  await page.getByLabel(/^Password/).fill(secret);
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL('/surfaces');
  await expect(page.getByRole('heading', { name: 'Your surfaces', exact: true })).toBeVisible();
  await expect(page.getByText('Олена Тест')).toBeVisible();

  await page.getByRole('button', { name: 'New surface' }).click();

  await page.getByRole('button', { name: 'Blank surface' }).click();
  await expect(page).toHaveURL(/\/s\/[0-9a-zA-Z]{14}$/);
  await page.goto('/surfaces');
  await expect(page.locator('a[href^="/s/"]')).toHaveCount(1);

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in/);

  await page.getByLabel('Email').fill(address);
  await page.getByLabel(/^Password/).fill('not-the-password');
  await page.keyboard.press('Enter');
  await expect(page.locator('form').getByRole('alert')).toHaveText('That email and password don’t match.');

  await page.getByLabel(/^Password/).fill(secret);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/surfaces');
  await expect(page.locator('a[href^="/s/"]')).toHaveCount(1);
});

test('nobody else can open your surface', async ({ browser, page }) => {
  await page.goto('/sign-in?mode=create');
  await page.getByLabel('Name').fill('Owner');
  await page.getByLabel('Email').fill(email('owner'));
  await page.getByLabel(/^Password/).fill(password());
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await expect(page).toHaveURL(/\/s\//);
  const surface = new URL(page.url()).pathname;

  const other = await (await browser.newContext()).newPage();
  await other.goto('/sign-in?mode=create');
  await other.getByLabel('Name').fill('Someone else');
  await other.getByLabel('Email').fill(email('other'));
  await other.getByLabel(/^Password/).fill(password());
  await other.keyboard.press('Enter');
  await expect(other).toHaveURL('/surfaces');
  const response = await other.goto(surface);
  expect(response?.status()).toBe(404);
});
