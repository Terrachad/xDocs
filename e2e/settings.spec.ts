import { expect, test } from '@playwright/test';

test('the account page renames you, changes the password and deletes the account', async ({ page }) => {
  const email = `settings-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`;
  const first = `pw-${Math.random().toString(36).slice(2, 12)}`;
  const second = `pw-${Math.random().toString(36).slice(2, 12)}`;
  await page.goto('/sign-in?mode=create');
  await page.getByLabel('Name').fill('Ada');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel(/^Password/).fill(first);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/');

  await page.getByRole('link', { name: 'Ada' }).click();
  await expect(page).toHaveURL('/settings');
  await expect(page).toHaveTitle('Your account · xDocs');
  await page.getByLabel('Name', { exact: true }).fill('Ada Lovelace');
  await page.getByRole('button', { name: 'Save the name' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();

  await page.getByLabel('Current password').fill('wrong-password');
  await page.getByLabel(/^New password/).fill(second);
  await page.getByRole('button', { name: 'Change the password' }).click();
  await expect(page.getByText('The current password is not right.')).toBeVisible();
  await page.getByLabel('Current password').fill(first);
  await page.getByRole('button', { name: 'Change the password' }).click();
  await expect(page.getByText('Changed. Other sessions are signed out.')).toBeVisible();

  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Ada Lovelace' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel(/^Password/).fill(second);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/');

  await page.goto('/settings');
  await page.getByLabel('Your password, to confirm').fill(second);
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await page.getByRole('dialog', { name: 'Delete your account?' }).getByRole('button', { name: 'Delete my account' }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel(/^Password/).fill(second);
  await page.keyboard.press('Enter');
  await expect(page.locator('form [role="alert"]')).toHaveText('That email and password don’t match.');
});

test('signing out everywhere else ends the other session, and signing in there again works', async ({ browser }) => {
  const email = `sessions-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`;
  const password = `pw-${Math.random().toString(36).slice(2, 12)}`;
  const a = await (await browser.newContext()).newPage();
  await a.goto('/sign-in?mode=create');
  await a.getByLabel('Name').fill('Two Places');
  await a.getByLabel('Email').fill(email);
  await a.getByLabel(/^Password/).fill(password);
  await a.keyboard.press('Enter');
  await expect(a).toHaveURL('/');

  const b = await (await browser.newContext()).newPage();
  await b.goto('/sign-in');
  await b.getByLabel('Email').fill(email);
  await b.getByLabel(/^Password/).fill(password);
  await b.keyboard.press('Enter');
  await expect(b).toHaveURL('/');
  await b.goto('/settings');
  await b.getByRole('button', { name: 'Sign out everywhere else' }).click();
  await expect(b.getByText('Done. Only this browser is signed in.')).toBeVisible();

  // The first browser still holds a cookie for the session that ended: it is signed out, so the front door
  // is the landing page.
  await a.reload();
  await expect(a.getByRole('heading', { name: 'Pages and boards on one live surface.', level: 1 })).toBeVisible();
  await a.goto('/sign-in');
  await a.getByLabel('Email').fill(email);
  await a.getByLabel(/^Password/).fill(password);
  await a.keyboard.press('Enter');
  await expect(a).toHaveURL('/');
  await a.waitForTimeout(1500);
  await expect(a).toHaveURL('/');
  await expect(a.getByRole('button', { name: 'New surface' })).toBeVisible();
});
