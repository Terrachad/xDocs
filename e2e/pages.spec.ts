import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

async function signUp(page: Page) {
  await page.goto('/sign-in?mode=create');
  await page.getByLabel('Name').fill('Pages Tester');
  await page.getByLabel('Email').fill(`pages-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`);
  await page.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/surfaces');
}

const ready = (page: Page) =>
  page.waitForFunction(() => document.querySelector('.surface-host .viewport') && !document.documentElement.classList.contains('is-loading'));
const reading = (page: Page) => page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));
const onBoard = (page: Page) => page.waitForFunction(() => !document.documentElement.classList.contains('is-reading-page') && !location.hash);

test('a page is named from its card, undo brings the old name back, and the tab says where you are', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  await expect(page).toHaveTitle('Untitled surface · xDocs');
  await expect(page.locator('.chrome .place')).toHaveClass(/is-untitled/);
  await page.keyboard.press('n');
  const label = page.locator('.label .t');
  await expect(label).toHaveText('Untitled');
  await expect(label).toHaveClass(/is-untitled/);

  // The new card is selected: F2 names it.
  await page.keyboard.press('F2');
  await page.keyboard.type('Field notes');
  await page.keyboard.press('Enter');
  await expect(label).toHaveText('Field notes');
  await expect(page.locator('.card .sheet h1')).toHaveText('Field notes');
  await page.keyboard.press('Control+z');
  await expect(label).toHaveText('Untitled');
  await page.keyboard.press('Control+Shift+z');
  await expect(label).toHaveText('Field notes');

  await page.locator('.card').click();
  await reading(page);
  await expect(page).toHaveTitle('Field notes · Untitled surface · xDocs');
});

test('the page menu counts words, exports Markdown, copies the page and deletes it', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  await page.keyboard.press('n');
  await page.locator('.card').click();
  await reading(page);
  await page.waitForTimeout(900);
  await page.keyboard.type('Export me');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Some **bold** words');
  await page.keyboard.press('Enter');
  await page.keyboard.type('- an item');

  await page.getByRole('button', { name: 'More', exact: true }).click();
  const menu = page.getByRole('menu', { name: 'Page' });
  await expect(menu).toContainText('7 words · 1 min read');
  const [download] = await Promise.all([page.waitForEvent('download'), menu.getByRole('menuitem', { name: 'Export as Markdown' }).click()]);
  expect(download.suggestedFilename()).toBe('Export-me.md');
  const markdown = await readFile((await download.path())!, 'utf8');
  expect(markdown).toBe('# Export me\n\nSome **bold** words\n\n- an item\n');

  // A pen mark and a sticky on the page go with its copy.
  await page.locator('.card.is-open .sheet .li.is-bullet').click();
  await page.keyboard.press('Escape');
  const sheet = (await page.locator('.card.is-open .sheet').boundingBox())!;
  await page.keyboard.press('Alt+KeyP');
  await expect(page.locator('.toolbar button[data-tool="pen"]')).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(sheet.x + sheet.width * 0.3, sheet.y + 140);
  await page.mouse.down();
  await page.mouse.move(sheet.x + sheet.width * 0.6, sheet.y + 150, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.press('Alt+KeyS');
  await page.mouse.click(sheet.x + sheet.width * 0.75, sheet.y + 200);
  await page.keyboard.type('Side note');
  await page.keyboard.press('Escape');
  await expect(page.locator('.card.is-open .page-ink')).toHaveCount(1);
  await expect(page.locator('.card.is-open .page-sticky')).toHaveText('Side note');
  await page.locator('.card.is-open .sheet .li.is-bullet').click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Alt+KeyB');
  await page.keyboard.type('Sketches');
  await page.keyboard.press('Escape');
  await expect(page.locator('.card.is-open .board-block')).toHaveCount(1);
  const boardOf = () => page.evaluate(() => (document.querySelector('.card.is-open .board-block') as HTMLElement).dataset.id);
  const originalBoard = await boardOf();

  await page.getByRole('button', { name: 'More', exact: true }).click();
  await menu.getByRole('menuitem', { name: 'Duplicate page' }).click();
  await onBoard(page);
  await expect(page.locator('.label .t')).toHaveText(['Export me', 'Export me copy']);
  await page.locator('.card').nth(1).click();
  await reading(page);
  await expect(page.locator('.card.is-open .sheet strong')).toHaveText('bold');
  await expect(page.locator('.card.is-open .sheet .li.is-bullet')).toHaveText('an item');
  await expect(page.locator('.card.is-open .page-ink')).toHaveCount(1);
  await expect(page.locator('.card.is-open .page-sticky')).toHaveText('Side note');
  // The copy's board is a board of its own, under the same name.
  await expect(page.locator('.card.is-open .board-block')).toHaveCount(1);
  await expect(page.locator('.card.is-open .board-block-title')).toHaveText('Sketches');
  expect(await boardOf()).not.toBe(originalBoard);

  await page.getByRole('button', { name: 'More', exact: true }).click();
  await menu.getByRole('menuitem', { name: 'Delete page' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete page' }).click();
  await onBoard(page);
  await expect(page.locator('.label .t')).toHaveText(['Export me']);
});

test('a board between paragraphs moves up and down the page by its menu and Alt with the arrows, and undo puts it back', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  await page.keyboard.press('n');
  await page.locator('.card').click();
  await reading(page);
  await page.waitForTimeout(900);
  await page.keyboard.type('Moves');
  for (const words of ['First', 'Second', 'Third']) {
    await page.keyboard.press('Enter');
    await page.keyboard.type(words);
  }
  await page.locator('.card.is-open .sheet > [data-block]', { hasText: 'First' }).click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Alt+KeyB');
  await page.keyboard.type('Sketches');
  await page.keyboard.press('Escape');
  const order = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.card.is-open .sheet > [data-block]:not([data-block="title"]):not([data-block="meta"]), .card.is-open .sheet > .board-block')].map((el) =>
        el.matches('.board-block') ? 'Board' : el.textContent,
      ),
    );
  await expect.poll(order).toEqual(['First', 'Board', 'Second', 'Third']);

  // Picked, it shows its actions beside it.
  await page.locator('.card.is-open .board-block-title').click();
  const actions = page.getByRole('menu', { name: 'Board' });
  await expect(actions).toBeVisible();
  await page.keyboard.press('Alt+ArrowDown');
  await expect.poll(order).toEqual(['First', 'Second', 'Board', 'Third']);
  await actions.getByRole('menuitem', { name: /^Move down/ }).click();
  await expect.poll(order).toEqual(['First', 'Second', 'Third', 'Board']);
  await expect(actions.getByRole('menuitem', { name: /^Move down/ })).toBeDisabled();
  for (let k = 0; k < 3; k += 1) await page.keyboard.press('Alt+ArrowUp');
  await expect.poll(order).toEqual(['Board', 'First', 'Second', 'Third']);
  await page.keyboard.press('Alt+ArrowUp');
  await expect.poll(order).toEqual(['Board', 'First', 'Second', 'Third']);
  await expect(actions.getByRole('menuitem', { name: /^Move up/ })).toBeDisabled();
  await expect(page.locator('.card.is-open .board-block-title')).toHaveText('Sketches');

  // Undo takes the moves back one by one; the place stays after a reload.
  await page.keyboard.press('Escape');
  await expect(actions).toBeHidden();
  await page.keyboard.press('Control+z');
  await expect.poll(order).toEqual(['First', 'Board', 'Second', 'Third']);
  await page.keyboard.press('Control+z');
  await expect.poll(order).toEqual(['First', 'Second', 'Board', 'Third']);
  await page.reload();
  await ready(page);
  await page.locator('.card').click();
  await reading(page);
  await expect.poll(order).toEqual(['First', 'Second', 'Board', 'Third']);
});

test('the line under a page title is written like any text, shows on its card and stays after a reload', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: /^Project plan/ }).click();
  await ready(page);
  await expect(page.locator('.label .m')).toHaveText('March to April');
  await page.locator('.card').click();
  await reading(page);
  const line = page.locator('.card.is-open .sheet > .meta');
  await expect(line).toHaveText('March to April');
  // A title and Enter start the page; the line under the title is one arrow down from it.
  await page.locator('.card.is-open .sheet > h1').click();
  await page.keyboard.press('ArrowDown');
  await expect(line).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(', then live');
  // Enter leaves the line for the first block; nothing new appears under the title.
  await page.keyboard.press('Enter');
  await expect(line).toHaveText('March to April, then live');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await onBoard(page);
  await expect(page.locator('.label .m')).toHaveText('March to April, then live');
  await page.reload();
  await ready(page);
  await expect(page.locator('.label .m')).toHaveText('March to April, then live');
});

test('on a page an image goes in from the chooser, and arrows, tape and stickers go on it, kept after a reload', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  await page.keyboard.press('n');
  await page.locator('.card').click();
  await reading(page);
  await page.waitForTimeout(900);
  await page.keyboard.type('Notes');
  await page.keyboard.press('Enter');
  await page.keyboard.type('What we saw');
  await page.keyboard.press('Enter');

  // An image from the chooser: it goes in after the paragraph, and the page goes on after it.
  await page.keyboard.type('/image');
  await expect(page.locator('.block-menu .choice[aria-selected="true"]')).toContainText('Image');
  const picked = page.waitForEvent('filechooser');
  await page.keyboard.press('Enter');
  await (await picked).setFiles('e2e/fixtures/gradient.png');
  const image = page.locator('.card.is-open .image-block img');
  await expect(image).toHaveAttribute('src', /^\/api\/surfaces\/\w+\/images\/[0-9a-f]{64}$/);
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(64);

  // An arrow and tape drawn by dragging, and a sticker stamped, with the words out of focus.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const sheet = (await page.locator('.card.is-open .sheet').boundingBox())!;
  const drag = async (from: [number, number], to: [number, number]) => {
    await page.mouse.move(sheet.x + from[0], sheet.y + from[1]);
    await page.mouse.down();
    await page.mouse.move(sheet.x + to[0], sheet.y + to[1], { steps: 6 });
    await page.mouse.up();
  };
  await page.keyboard.press('Alt+KeyL');
  await drag([500, 200], [380, 260]);
  await page.keyboard.press('Alt+KeyW');
  await drag([90, 120], [260, 110]);
  await page.keyboard.press('Alt+KeyK');
  await page.mouse.click(sheet.x + 600, sheet.y + 150);
  const marks = () =>
    page.evaluate(() => ({
      arrows: document.querySelectorAll('.card.is-open .page-ink.is-arrow .head').length,
      tape: document.querySelectorAll('.card.is-open .page-ink.is-tape').length,
      stickers: [...document.querySelectorAll('.card.is-open .page-sticker')].map((el) => el.getAttribute('aria-label')),
    }));
  await expect.poll(marks).toEqual({ arrows: 1, tape: 1, stickers: ['+1'] });

  await page.reload();
  await ready(page);
  await page.locator('.card').click();
  await reading(page);
  await expect.poll(marks).toEqual({ arrows: 1, tape: 1, stickers: ['+1'] });
  await expect(page.locator('.card.is-open .image-block img')).toHaveCount(1);

  // A sticker is picked and deleted like any mark on the page.
  await page.keyboard.press('Alt+KeyV');
  await page.locator('.card.is-open .page-sticker').click();
  await expect(page.locator('.card.is-open .page-sticker.is-selected')).toHaveCount(1);
  await page.keyboard.press('Delete');
  await expect.poll(marks).toEqual({ arrows: 1, tape: 1, stickers: [] });
});

test("on a wide screen a page's tools stand in a column at the side, and ⋯ brings every tool to the bottom row, kept", async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  await page.keyboard.press('n');
  await page.locator('.card').click();
  await reading(page);
  const tools = () => page.locator('.toolbar [data-tool]').evaluateAll((buttons) => buttons.map((b) => (b as HTMLElement).dataset.tool));
  const bar = page.locator('.toolbar');
  await expect(page.locator('html')).toHaveClass(/page-bar-side/);
  await expect.poll(tools).toEqual(['select', 'insert', 'blocks', 'pen', 'marker', 'eraser', 'sticky', 'board']);
  // Just beside the page's left edge, level with its top.
  const column = (await bar.boundingBox())!;
  const sheet = (await page.locator('.card.is-open .sheet').boundingBox())!;
  expect(column.x + column.width).toBeLessThanOrEqual(sheet.x);
  expect(sheet.x - (column.x + column.width)).toBeLessThan(40);
  expect(Math.abs(column.y - sheet.y)).toBeLessThan(12);
  expect(column.height).toBeGreaterThan(column.width * 3);

  await page.getByRole('button', { name: 'All page tools along the bottom' }).click();
  await expect(page.locator('html')).not.toHaveClass(/page-bar-side/);
  await expect.poll(tools).toEqual(['select', 'insert', 'blocks', 'pen', 'marker', 'arrow', 'tape', 'eraser', 'sticky', 'sticker', 'image', 'board']);
  const row = (await bar.boundingBox())!;
  expect(row.width).toBeGreaterThan(row.height * 5);
  expect(row.y).toBeGreaterThan(700);

  // Kept for the next page read in this browser.
  await page.reload();
  await ready(page);
  await page.locator('.card').click();
  await reading(page);
  await expect(page.locator('html')).not.toHaveClass(/page-bar-side/);
  await page.getByRole('button', { name: 'Page tools at the side' }).click();
  await expect(page.locator('html')).toHaveClass(/page-bar-side/);
});

test('a board between paragraphs is carried by the mouse to another place on the page, one undo puts it back, and a click still opens it', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  await page.keyboard.press('n');
  await page.locator('.card').click();
  await reading(page);
  await page.waitForTimeout(900);
  await page.keyboard.type('Carry');
  for (const words of ['First', 'Second', 'Third']) {
    await page.keyboard.press('Enter');
    await page.keyboard.type(words);
  }
  await page.keyboard.press('Escape');
  await page.keyboard.press('Alt+KeyB');
  await page.keyboard.type('Sketches');
  await page.keyboard.press('Escape');
  const order = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.card.is-open .sheet > [data-block]:not([data-block="title"]):not([data-block="meta"]), .card.is-open .sheet > .board-block')].map((el) =>
        el.matches('.board-block') ? 'Board' : el.textContent,
      ),
    );
  await expect.poll(async () => (await order()).length).toBe(4);
  const placed = await order();
  // A press low on the picture that wobbles before letting go moves nothing, and opens nothing.
  const picture = (await page.locator('.card.is-open .board-block .thumb').boundingBox())!;
  await page.mouse.move(picture.x + picture.width / 2, picture.y + picture.height - 12);
  await page.mouse.down();
  await page.mouse.move(picture.x + picture.width / 2, picture.y + picture.height - 2, { steps: 4 });
  await expect(page.locator('.card.is-open .sheet > .board-drop')).toBeHidden();
  await page.mouse.up();
  await expect.poll(order).toEqual(placed);
  await expect(page.locator('html')).toHaveClass(/is-reading-page/);
  const carry = async (from: 'title' | 'picture', below: string) => {
    const handle = page.locator(from === 'title' ? '.card.is-open .board-block-title' : '.card.is-open .board-block .thumb');
    const box = (await handle.boundingBox())!;
    const target = (await page.locator('.card.is-open .sheet > p').filter({ hasText: below }).boundingBox())!;
    await page.mouse.move(box.x + 20, box.y + Math.min(20, box.height / 2));
    await page.mouse.down();
    await page.mouse.move(box.x + 20, target.y + target.height + 6, { steps: 14 });
    await expect(page.locator('.card.is-open .sheet > .board-drop')).toBeVisible();
    await page.mouse.up();
    await expect(page.locator('.card.is-open .sheet > .board-drop')).toHaveCount(0);
  };

  // By its name, to the end of the page.
  await carry('title', 'Third');
  await expect.poll(order).toEqual(['First', 'Second', 'Third', 'Board']);
  await page.keyboard.press('Control+z');
  await expect.poll(order).toEqual(placed);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(order).toEqual(['First', 'Second', 'Third', 'Board']);

  await page.waitForTimeout(800);
  await page.reload();
  await ready(page);
  await reading(page);
  await expect.poll(order).toEqual(['First', 'Second', 'Third', 'Board']);
  // By its picture, up after the first paragraph; and a click on the picture, without a move, opens the board.
  await carry('picture', 'First');
  await expect.poll(order).toEqual(['First', 'Board', 'Second', 'Third']);
  await page.locator('.card.is-open .board-block .thumb').click();
  await page.waitForFunction(() => !document.documentElement.classList.contains('is-reading-page'));
});
