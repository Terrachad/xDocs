import { expect, test, type Page } from '@playwright/test';

async function signUp(page: Page) {
  await page.goto('/sign-in?mode=create');
  await page.getByLabel('Name').fill('Blocks Tester');
  await page.getByLabel('Email').fill(`blocks-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`);
  await page.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/surfaces');
}

const ready = (page: Page) =>
  page.waitForFunction(() => document.querySelector('.surface-host .viewport') && !document.documentElement.classList.contains('is-loading'));

const blocks = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelector('.card.is-open .sheet')!.querySelectorAll(':scope > [data-block]')]
      .filter((el) => !['title', 'meta'].includes((el as HTMLElement).dataset.block!))
      .map((el) => el.textContent),
  );

/** Hovers a block by its words and presses its handle, with Shift when asked. */
async function pick(page: Page, words: string, shift = false) {
  const block = page.locator('.card.is-open .sheet > [data-block]').filter({ hasText: new RegExp(`^${words}$`) }).first();
  const box = (await block.boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + 8);
  const grip = page.getByRole('button', { name: 'Select this block' });
  await expect(grip).toBeVisible();
  await grip.click({ modifiers: shift ? ['Shift'] : [] });
}

test('blocks on a page are picked by their handle, moved, deleted, brought back and duplicated', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  await page.keyboard.press('n');
  await page.locator('.card').click();
  await page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));
  await page.waitForTimeout(900);
  await page.keyboard.type('Blocks');
  await page.keyboard.press('Enter');
  for (const [k, words] of ['One', 'Two', 'Three'].entries()) {
    if (k) await page.keyboard.press('Enter');
    await page.keyboard.insertText(words);
  }
  await page.keyboard.press('Escape');
  await expect.poll(() => blocks(page)).toEqual(['One', 'Two', 'Three']);

  await pick(page, 'Two');
  const actions = page.getByRole('menu', { name: 'Block' });
  await expect(actions).toBeVisible();
  await expect(page.locator('.card.is-open .sheet > .is-picked')).toHaveText(['Two']);
  await actions.getByRole('menuitem', { name: 'Move up' }).click();
  await expect.poll(() => blocks(page)).toEqual(['Two', 'One', 'Three']);
  await expect(page.locator('.card.is-open .sheet > .is-picked')).toHaveText(['Two']);

  // Shift picks a range; Delete takes it out; one undo brings it back.
  await pick(page, 'One');
  await pick(page, 'Three', true);
  await expect(page.locator('.card.is-open .sheet > .is-picked')).toHaveText(['One', 'Three']);
  await expect(actions).toContainText('2 blocks');
  await page.keyboard.press('Delete');
  await expect.poll(() => blocks(page)).toEqual(['Two']);
  await page.keyboard.press('Control+z');
  await expect.poll(() => blocks(page)).toEqual(['Two', 'One', 'Three']);

  // Ctrl+D copies the picked block below it.
  await pick(page, 'Three');
  await page.keyboard.press('Control+d');
  await expect.poll(() => blocks(page)).toEqual(['Two', 'One', 'Three', 'Three']);
  await page.keyboard.press('Escape');
  await expect(page.locator('.card.is-open .sheet > .is-picked')).toHaveCount(0);
});

test('a right click picks a page card without opening it, and the bar deletes it after asking', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  await page.keyboard.press('n');
  await page.waitForTimeout(600);
  await page.keyboard.press('Escape');
  const card = page.locator('.card');
  await expect(card).toHaveCount(1);
  await card.click({ button: 'right' });
  await expect(page.locator('.card.is-selected')).toHaveCount(1);
  await expect(page.locator('html')).not.toHaveClass(/is-reading-page/);
  const bar = page.getByRole('toolbar', { name: 'Selection' });
  await bar.getByRole('button', { name: 'Delete page' }).click();
  const ask = page.getByRole('dialog');
  await expect(ask).toContainText('Undo');
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await expect(card).toHaveCount(1);
  await bar.getByRole('button', { name: 'Delete page' }).click();
  await ask.getByRole('button', { name: 'Delete page' }).click();
  await expect(card).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(card).toHaveCount(1);
});

test('a drag from one paragraph into others picks them all, and typing, Shift with the arrows, copy and cut act on them', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  await page.keyboard.press('n');
  await page.locator('.card').click();
  await page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));
  await page.waitForTimeout(900);
  await page.keyboard.type('Across');
  await page.keyboard.press('Enter');
  for (const [k, words] of ['One', 'Two', 'Three', 'Four'].entries()) {
    if (k) await page.keyboard.press('Enter');
    await page.keyboard.insertText(words);
  }
  await expect.poll(() => blocks(page)).toEqual(['One', 'Two', 'Three', 'Four']);
  const at = async (words: string) => (await page.locator('.card.is-open .sheet > [data-block]').filter({ hasText: new RegExp(`^${words}$`) }).first().boundingBox())!;
  const picked = () => page.evaluate(() => [...document.querySelectorAll('.card.is-open .sheet > [data-block].is-picked')].map((el) => el.textContent));

  // A drag from the words of One down into Three picks One, Two and Three, whole.
  const one = await at('One');
  const three = await at('Three');
  await page.mouse.move(one.x + 12, one.y + one.height / 2);
  await page.mouse.down();
  await page.mouse.move(three.x + 20, three.y + three.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect.poll(picked).toEqual(['One', 'Two', 'Three']);

  // Copied, they paste back as three paragraphs; typing over them leaves one paragraph with what was typed.
  await page.keyboard.press('Control+c');
  await page.keyboard.type('N');
  await expect.poll(() => blocks(page)).toEqual(['N', 'Four']);
  await page.keyboard.type('ew');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+v');
  await expect.poll(() => blocks(page)).toEqual(['New', 'One', 'Two', 'Three', 'Four']);
  await page.keyboard.press('Control+z');
  await expect.poll(() => blocks(page)).toEqual(['New', '', 'Four']);

  // Shift with the down arrow at the end of a paragraph picks it and the next; cut takes them away.
  const four = await at('Four');
  await page.mouse.click(four.x + four.width - 4, four.y + four.height / 2);
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+ArrowUp');
  await page.keyboard.press('Shift+ArrowUp');
  await expect.poll(picked).toEqual(['', 'Four']);
  await page.keyboard.press('Control+x');
  await expect.poll(() => blocks(page)).toEqual(['New']);
});
