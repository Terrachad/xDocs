import { expect, test, type Page } from '@playwright/test';

// Writing, commenting and the page's menu as a phone does them: taps, the phone's own keys, sheets from the
// bottom edge, and controls placed clear of the system's own menu over selected words.

const ready = (page: Page) =>
  page.waitForFunction(() => document.querySelector('.surface-host .viewport') && !document.documentElement.classList.contains('is-loading'));
const reading = (page: Page) => page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));
const paragraphs = '.card.is-open .sheet > p:not(.meta)';

async function newPage(page: Page) {
  await page.goto('/sign-in?mode=create');
  await page.getByLabel('Name').fill('Phone Writer');
  await page.getByLabel('Email').fill(`phone-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`);
  await page.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/surfaces');
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  await page.keyboard.press('n');
  await page.locator('.card').tap();
  await reading(page);
  await page.waitForTimeout(900);
}

const selectWords = (page: Page, start: number, end: number) =>
  page.evaluate(
    ([sel, a, b]) => {
      const node = document.querySelector(sel as string)!.firstChild!;
      const range = document.createRange();
      range.setStart(node, a as number);
      range.setEnd(node, b as number);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(range);
      return range.getBoundingClientRect().bottom;
    },
    [paragraphs, start, end],
  );

test('on a phone: words, Enter and Backspace, the chooser as a sheet, and the format bar below the words, kept after a reload', async ({ page }) => {
  await newPage(page);
  await page.keyboard.type('Phone notes');
  await page.keyboard.press('Enter');
  await page.keyboard.type('First line here');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Backspace');
  await expect(page.locator(paragraphs)).toHaveText(['First line here', '']);

  // The chooser comes up from the bottom edge, with no backdrop while the words are still being typed, and a tap
  // on a choice turns the paragraph.
  await page.keyboard.type('/head');
  const chooser = page.locator('.block-menu:visible').filter({ has: page.locator('.choice') });
  await expect(chooser).toBeVisible();
  await expect(chooser).toHaveClass(/is-sheet/);
  await expect(page.locator('.chooser-backdrop')).toBeHidden();
  const box = (await chooser.boundingBox())!;
  expect(box.y + box.height).toBeGreaterThan(844 - 60);
  await chooser.locator('.choice').filter({ hasText: 'Heading 2' }).tap();
  await expect(chooser).toBeHidden();
  await page.keyboard.type('Section');
  // The page's title is its h1, so a second-level heading in it is an h3.
  await expect(page.locator('.card.is-open .sheet > h3')).toHaveText('Section');

  // Picked words: the format bar sits under them, where the phone's own menu over them is not.
  const bottom = await selectWords(page, 0, 5);
  const bar = page.getByRole('toolbar', { name: 'Text style' });
  await expect(bar).toBeVisible();
  expect((await bar.boundingBox())!.y).toBeGreaterThanOrEqual(bottom);
  await bar.getByRole('button', { name: /^Bold/ }).tap();
  await expect(page.locator(`${paragraphs} strong`)).toHaveText('First');

  await page.waitForTimeout(800);
  await page.reload();
  await ready(page);
  await reading(page);
  await expect(page.locator('.card.is-open .sheet > h3')).toHaveText('Section');
  await expect(page.locator(`${paragraphs} strong`)).toHaveText('First');
});

test('on a phone: a comment left on words, and the comments listed in their panel', async ({ page }) => {
  await newPage(page);
  await page.keyboard.type('Review');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Read this sentence twice please');
  await selectWords(page, 10, 18);
  await page.getByRole('toolbar', { name: 'Text style' }).getByRole('button', { name: 'Comment' }).tap();
  const card = page.getByRole('dialog', { name: 'Comment thread' });
  await expect(card.locator('.thread-quote')).toHaveText('sentence');
  await card.getByRole('textbox', { name: 'Comment' }).fill('Shorter, maybe?');
  await card.getByRole('button', { name: 'Comment', exact: true }).tap();
  await expect(card.locator('.thread-body')).toHaveText(['Shorter, maybe?']);
  // The card fits the screen.
  const fits = (await card.boundingBox())!;
  expect(fits.x).toBeGreaterThanOrEqual(0);
  expect(fits.x + fits.width).toBeLessThanOrEqual(390);
  await card.getByRole('button', { name: 'Close' }).tap();
  await expect(card).toBeHidden();

  await page.getByRole('button', { name: /^Comments/ }).tap();
  const panel = page.getByRole('complementary', { name: 'Comments' });
  await expect(panel.locator('.panel-thread')).toHaveCount(1);
  await panel.locator('.panel-thread').tap();
  await expect(card.locator('.thread-body')).toHaveText(['Shorter, maybe?']);
});

test("on a phone: the page's menu is a sheet from the bottom edge, and a tap beside it lets it go", async ({ page }) => {
  await newPage(page);
  await page.keyboard.type('Menu page');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Four words in here');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'More', exact: true }).tap();
  const menu = page.getByRole('menu', { name: 'Page' });
  await expect(menu).toBeVisible();
  await expect(menu).toContainText('6 words');
  const box = (await menu.boundingBox())!;
  expect(box.y + box.height).toBeGreaterThan(844 - 60);
  expect(box.width).toBeGreaterThan(300);
  await page.mouse.click(195, 120);
  await expect(menu).toBeHidden();
});
