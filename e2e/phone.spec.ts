import { expect, test } from '@playwright/test';

test('sign in fits a phone without sideways scrolling', async ({ page }) => {
  await page.goto('/sign-in');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  // caret: 'initial' keeps the screenshot from styling inputs while the page may still be hydrating.
  await page.screenshot({ path: test.info().outputPath('sign-in-phone.png'), caret: 'initial' });
});
