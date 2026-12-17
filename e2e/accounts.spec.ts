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

test('an email already taken, a short password, a name too long for the form and a return address off the site are each turned away', async ({ page, browser }) => {
  const address = email('edges');
  const secret = password();
  // A link that would send someone elsewhere once signed in lands on their surfaces instead.
  await page.goto(`/sign-in?mode=create&next=${encodeURIComponent('/\t/evil.test/x')}`);
  await page.getByLabel('Name').fill('Ōta 🌻 Юлія');
  await page.getByLabel('Email').fill(address);
  await page.getByLabel(/^Password/).fill(secret);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/surfaces');
  await expect(page.getByText('Ōta 🌻 Юлія')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in/);

  await page.goto(`/sign-in?next=${encodeURIComponent('https://evil.test/')}`);
  await page.getByLabel('Email').fill(address);
  await page.getByLabel(/^Password/).fill(secret);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/surfaces');

  const other = await (await browser.newContext()).newPage();
  await other.goto('/sign-in?mode=create');
  await other.getByLabel('Name').fill('Someone Else');
  await other.getByLabel('Email').fill(address);
  await other.getByLabel(/^Password/).fill(password());
  await other.keyboard.press('Enter');
  await expect(other.locator('form').getByRole('alert')).toHaveText('There’s already an account with that email. Sign in instead.');
  // The browser holds a password under eight characters back; asked directly, the server says no too.
  await other.getByLabel('Email').fill(email('short'));
  await other.getByLabel(/^Password/).fill('seven77');
  await other.keyboard.press('Enter');
  await expect(other).toHaveURL(/mode=create/);
  const short = await other.request.post('/api/auth/sign-up/email', { data: { name: 'Short', email: email('short'), password: 'seven77' } });
  expect(short.status()).toBe(400);

  // A name sent past the form is kept to its length, a character never cut in half.
  const long = await other.request.post('/api/auth/sign-up/email', { data: { name: `${'🌻'.repeat(30)}${'x'.repeat(170)}`, email: email('long'), password: password() } });
  expect(long.status()).toBe(200);
  const session = await (await other.request.get('/api/auth/get-session')).json();
  expect(Array.from(session.user.name as string)).toHaveLength(60);
  expect(session.user.name).toBe(`${'🌻'.repeat(30)}${'x'.repeat(30)}`);
  await other.context().close();
});
