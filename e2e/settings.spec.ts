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
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel(/^Password/).fill(second);
  await page.keyboard.press('Enter');
  await expect(page.locator('form [role="alert"]')).toHaveText('That email and password don’t match.');
});
