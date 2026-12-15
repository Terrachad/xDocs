import { expect, test, type Page } from '@playwright/test';

async function signUp(page: Page) {
  await page.goto('/sign-in?mode=create');
  await page.getByLabel('Name').fill('Surface Tester');
  await page.getByLabel('Email').fill(`surface-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`);
  await page.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/surfaces');
}

// The surface is ready once the engine has drawn into its host and lifted the loading veil.
const ready = (page: Page) =>
  page.waitForFunction(() => document.querySelector('.surface-host .viewport') && !document.documentElement.classList.contains('is-loading'));
const stickies = (page: Page) => page.locator('.world > .sticky');

test('two tabs of one surface follow each other, and the board outlives a reload', async ({ context, page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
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
  await page.getByRole('button', { name: 'Blank surface' }).click();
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

test('a new page appears on the board and in the other tab, and deleting it takes it away', async ({ context, page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await expect(page).toHaveURL(/\/s\//);
  await ready(page);
  const other = await context.newPage();
  await other.goto(page.url());
  await ready(other);

  await page.keyboard.press('n');
  await expect(page.locator('.card')).toHaveCount(1);
  // A new page has no title yet: its card says so, and its title waits to be written.
  await expect(page.locator('.card .sheet h1')).toHaveText('');
  await expect(page.locator('.label .t')).toHaveText('Untitled');
  await expect(other.locator('.card')).toHaveCount(1);

  await page.reload();
  await ready(page);
  await expect(page.locator('.card')).toHaveCount(1);
  await page.locator('.card').click();
  await expect(page).toHaveURL(/#\/p\w+$/);
  // Escape waits until the page has finished opening.
  await page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));
  await page.waitForTimeout(900);
  // The first Escape stops typing in the untitled title; the second leaves the page.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/#\/p/);
  await page.waitForTimeout(1200);

  // Box-select the card from the empty board around it, then delete it.
  const box = (await page.locator('.card').boundingBox())!;
  await page.mouse.move(box.x - 40, box.y - 40);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 40, box.y + box.height + 40, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('.card.is-selected')).toHaveCount(1);
  await page.keyboard.press('Delete');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete page' }).click();
  await expect(page.locator('.card')).toHaveCount(0);
  await expect(other.locator('.card')).toHaveCount(0);
});

test('two tabs write on one page together: titles, new paragraphs and words in the same paragraph', async ({ context, page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await expect(page).toHaveURL(/\/s\//);
  await ready(page);
  await page.keyboard.press('n');
  await page.locator('.card').click();
  await page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));
  await page.waitForTimeout(900);
  const sheet = page.locator('.sheet').first();

  // The title of a new page is ready to be typed over.
  await page.keyboard.type('Field notes');
  await page.keyboard.press('Enter');
  await page.keyboard.type('First line');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Second line');
  await expect(sheet.locator('h1')).toHaveText('Field notes');
  await expect(sheet.locator(':scope > p:not(.meta)')).toHaveText(['First line', 'Second line']);

  const other = await context.newPage();
  await other.goto(page.url());
  await ready(other);
  await other.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));
  const otherSheet = other.locator('.sheet').first();
  await expect(otherSheet.locator('h1')).toHaveText('Field notes');
  await expect(otherSheet.locator(':scope > p:not(.meta)')).toHaveText(['First line', 'Second line']);

  // The other tab adds to the first paragraph while the first tab keeps typing in the second.
  const firstLine = otherSheet.locator(':scope > p:not(.meta)').first();
  await firstLine.click();
  await other.keyboard.press('End');
  await other.keyboard.type(' and more');
  await page.keyboard.type(' too');
  await expect(sheet.locator(':scope > p:not(.meta)')).toHaveText(['First line and more', 'Second line too']);
  await expect(otherSheet.locator(':scope > p:not(.meta)')).toHaveText(['First line and more', 'Second line too']);

  await page.reload();
  await ready(page);
  await expect(page.locator('.sheet').first().locator(':scope > p:not(.meta)')).toHaveText(['First line and more', 'Second line too']);
  await expect(page.locator('.label .t')).toHaveText('Field notes');
});

test('a board moved away and back lands where it was made, and a move lines up with its neighbours', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  await page.keyboard.press('b');
  await page.mouse.move(500, 300);
  await page.mouse.down();
  await page.mouse.move(800, 520, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.type('Inner');
  await page.keyboard.press('Escape');
  const card = page.locator('.world > .board-card').first();
  const at = async () => {
    const box = await card.boundingBox();
    return { x: Math.round(box!.x), y: Math.round(box!.y) };
  };
  const start = await at();
  const drag = async (dx: number, dy: number) => {
    const box = await card.locator('.thumb').boundingBox();
    const x = box!.x + box!.width / 2;
    const y = box!.y + box!.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 12 });
    await page.mouse.up();
  };
  await drag(300, 120);
  expect(await at()).toEqual({ x: start.x + 300, y: start.y + 120 });
  await drag(-300, -120);
  expect(await at()).toEqual(start);
  // A sticky placed nearby, moved to within a few pixels of the board's top edge, lines up with it exactly.
  await page.keyboard.press('s');
  await page.mouse.click(start.x + 500, start.y + 200);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  const sticky = page.locator('.world > .sticky').first();
  const s = (await sticky.boundingBox())!;
  await page.mouse.move(s.x + s.width / 2, s.y + s.height / 2);
  await page.mouse.down();
  await page.mouse.move(s.x + s.width / 2, s.y + s.height / 2 - (s.y - start.y) + 3, { steps: 12 });
  await page.mouse.up();
  expect(Math.round((await sticky.boundingBox())!.y)).toBe(start.y);
});

test('cut takes the things it copied and leaves picked pages where they are', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  await page.keyboard.press('n');
  await expect(page.locator('.card')).toHaveCount(1);
  await page.keyboard.press('s');
  await page.mouse.click(300, 700);
  await page.keyboard.type('Cut me');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+x');
  await expect(stickies(page)).toHaveCount(0);
  await expect(page.locator('.card')).toHaveCount(1);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(stickies(page)).toHaveText(['Cut me']);
  await expect(page.locator('.card')).toHaveCount(1);
});

test('an image the server turns down is not placed, and the board says so', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  await page.route('**/api/surfaces/*/images', (route) => route.fulfill({ status: 503, body: '' }));
  const picked = page.waitForEvent('filechooser');
  await page.keyboard.press('i');
  await (await picked).setFiles('e2e/fixtures/gradient.png');
  await expect(page.getByRole('status')).toHaveText("That image couldn't be uploaded. Try again in a moment.");
  await expect(page.locator('.world .image')).toHaveCount(0);
});
