import { expect, test, type Page } from '@playwright/test';

async function signUp(page: Page) {
  await page.goto('/sign-in?mode=create');
  await page.getByLabel('Name').fill('Surface Tester');
  await page.getByLabel('Email').fill(`surface-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`);
  await page.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/');
}

// The surface is ready once the engine has drawn into its host and lifted the loading veil.
const ready = (page: Page) =>
  page.waitForFunction(() => document.querySelector('.surface-host .viewport') && !document.documentElement.classList.contains('is-loading'));
const stickies = (page: Page) => page.locator('.world > .sticky');

test('two tabs of one surface follow each other, and the board outlives a reload', async ({ context, page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await expect(page).toHaveURL(/\/s\//);
  await ready(page);

  const other = await context.newPage();
  await other.goto(page.url());
  await ready(other);

  await page.keyboard.press('s');
  await page.mouse.click(760, 420);
  await page.keyboard.type('Written in the first tab');
  await page.keyboard.press('Escape');
  await expect(stickies(other)).toHaveText(['Written in the first tab']);

  const box = (await stickies(other).boundingBox())!;
  const before = await stickies(page).getAttribute('style');
  await other.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await other.mouse.down();
  await other.mouse.move(box.x + box.width / 2 + 220, box.y + box.height / 2 + 90, { steps: 8 });
  await other.mouse.up();
  await expect.poll(() => stickies(page).getAttribute('style')).not.toBe(before);

  // Moving it back in the first tab, after taking in the other tab's move, writes that one sticky only.
  const back = (await stickies(page).boundingBox())!;
  await page.mouse.move(back.x + back.width / 2, back.y + back.height / 2);
  await page.mouse.down();
  await page.mouse.move(back.x + back.width / 2 - 120, back.y + back.height / 2 - 40, { steps: 8 });
  await page.mouse.up();
  expect(await page.evaluate(() => (document.querySelector('.surface-host') as HTMLElement & { lastCommitSize?: number }).lastCommitSize)).toBe(1);

  await page.reload();
  await ready(page);
  await expect(stickies(page)).toHaveText(['Written in the first tab']);
});

test('undo takes back only your own last change', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await ready(page);
  for (const [x, text] of [[600, 'Kept'], [1100, 'Undone']] as const) {
    await page.keyboard.press('s');
    await page.mouse.click(x, 420);
    await page.keyboard.type(text);
    await page.keyboard.press('Escape');
  }
  await page.mouse.click(1820, 560);
  // Writing on a new sticky is its own step, after placing it.
  await page.keyboard.press('Control+z');
  await expect(stickies(page)).toHaveText(['Kept', '']);
  await page.keyboard.press('Control+z');
  await expect(stickies(page)).toHaveText(['Kept']);
  await page.keyboard.press('Control+Shift+z');
  await page.keyboard.press('Control+Shift+z');
  await expect(stickies(page)).toHaveText(['Kept', 'Undone']);
});
