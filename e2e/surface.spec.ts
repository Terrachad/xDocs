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
const reading = (page: Page) => page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));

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
  await page.mouse.click(900, 450);
  const picked = page.waitForEvent('filechooser');
  await page.locator('.toolbar [data-tool="image"]').click();
  await (await picked).setFiles('e2e/fixtures/gradient.png');
  await expect(page.getByRole('status')).toHaveText("That image couldn't be uploaded. Try again in a moment.");
  await expect(page.locator('.world .image')).toHaveCount(0);
});

test('the grid shows everywhere or only around what moves, kept per browser, and the hand moves the board, not what is on it', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: /^Brainstorm/ }).click();
  await ready(page);
  const grid = page.locator('.zoom-control [data-zoom="grid"]');
  const guides = page.locator('.guides');
  await expect(grid).toHaveAttribute('aria-pressed', 'false');
  await grid.click();
  await expect(grid).toHaveAttribute('aria-pressed', 'true');
  await expect(guides).toHaveClass(/is-everywhere/);
  await page.reload();
  await ready(page);
  await expect(guides).toHaveClass(/is-everywhere/);
  await page.keyboard.press('Shift+G');
  await expect(grid).toHaveAttribute('aria-pressed', 'false');
  await expect(guides).not.toHaveClass(/is-everywhere/);

  // The hand: H, then a drag over a sticky moves the board and leaves the sticky where it is on it.
  await page.keyboard.press('h');
  await expect(page.locator('.toolbar button[data-tool="hand"]')).toHaveAttribute('aria-pressed', 'true');
  const sticky = stickies(page).first();
  const placed = await sticky.getAttribute('style');
  const camera = () => page.locator('.world').first().getAttribute('style');
  const before = await camera();
  const box = (await sticky.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 40, { steps: 6 });
  await page.mouse.up();
  await expect.poll(camera).not.toBe(before);
  expect(await sticky.getAttribute('style')).toBe(placed);
  await expect(sticky).not.toHaveClass(/is-selected/);

  // The highlighter is on M now.
  await page.keyboard.press('m');
  await expect(page.locator('.toolbar button[data-tool="marker"]')).toHaveAttribute('aria-pressed', 'true');
});

test('the eraser takes the lines it passes over as one step, tape goes on in a strip, and a thick pen draws thick', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  const inks = page.locator('.world .marks .ink');
  const draw = async (y: number) => {
    await page.mouse.move(500, y);
    await page.mouse.down();
    await page.mouse.move(700, y + 20, { steps: 8 });
    await page.mouse.move(900, y, { steps: 8 });
    await page.mouse.up();
  };
  await page.keyboard.press('p');
  await draw(300);
  await page.keyboard.press('p');
  await page.locator('[data-ink-size="thick"]').first().click();
  await draw(420);
  await expect(inks).toHaveCount(2);
  await expect(inks.nth(1)).toHaveClass(/is-thick/);

  await page.keyboard.press('w');
  await page.mouse.move(500, 560);
  await page.mouse.down();
  await page.mouse.move(900, 600, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('.world .marks .ink.is-tape')).toHaveCount(1);

  // One sweep down across all three takes them all; one undo brings them all back.
  await page.keyboard.press('e');
  await page.mouse.move(700, 250);
  await page.mouse.down();
  await page.mouse.move(700, 650, { steps: 12 });
  await page.mouse.up();
  await expect(inks).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(inks).toHaveCount(3);

  // Stickers on the surface's own board: all thirteen to choose from, and one placed lands with its pop.
  await page.keyboard.press('k');
  const picks = page.locator('.toolbar .sticker-pick:visible, .tool-tray .sticker-pick:visible');
  await expect(picks).toHaveCount(13);
  await picks.filter({ has: page.locator('svg') }).nth(9).click();
  await page.mouse.click(1200, 300);
  await expect(page.locator('.world > .sticker')).toHaveCount(1);
  await expect(page.locator('.world > .sticker')).toHaveAttribute('aria-label', 'Party');
});

test('a colour picked in black and white keeps the look, and the wheel gives any colour, to a pick and to a tool', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: /^Brainstorm/ }).click();
  await ready(page);
  const colourOf = () =>
    page.evaluate(() => {
      const host = document.querySelector('.surface-host') as HTMLElement & { surfaceDoc: () => { spaces: { root: { items: { type: string; color?: string }[] } } } };
      return host.surfaceDoc().spaces.root.items.filter((item) => item.type === 'sticky').map((item) => item.color);
    });
  await expect(page.locator('html')).not.toHaveClass(/is-vivid/);
  await stickies(page).first().click();
  const bar = page.getByRole('toolbar', { name: 'Selection' });
  await bar.getByRole('button', { name: 'Colour', exact: true }).click();
  await expect(bar.getByRole('group', { name: 'Colours' })).toBeVisible();
  await bar.getByRole('button', { name: 'Coral' }).click();
  expect(await colourOf()).toContain('coral');
  await expect(page.locator('html')).not.toHaveClass(/is-vivid/);
  await expect(page.getByRole('status')).toContainText('Colours show when Colour is on');

  await bar.getByRole('button', { name: /Colour wheel/ }).click();
  const wheel = page.getByRole('dialog', { name: 'Colour wheel' });
  await expect(wheel).toBeVisible();
  await wheel.getByLabel('Hex value').fill('#1E90AA');
  await wheel.getByLabel('Hex value').press('Enter');
  await expect(wheel).toBeHidden();
  expect(await colourOf()).toContain('#1e90aa');
  await expect(bar.getByRole('button', { name: 'Your colour #1E90AA' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Control+z');
  expect(await colourOf()).toContain('coral');

  // A tool takes a colour from the wheel too.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('s');
  await page.locator('.toolbar, .tool-tray').getByRole('button', { name: /Colour wheel/ }).first().click();
  await wheel.getByLabel('Hex value').fill('#336699');
  await wheel.getByLabel('Hex value').press('Enter');
  await expect(wheel).toBeHidden();
  await page.mouse.click(300, 650);
  await page.keyboard.type('Blue one');
  await page.keyboard.press('Escape');
  expect(await colourOf()).toContain('#336699');
});

test('the ⋯ menu opens and closes from its button, closes on a press outside it or Escape, and its items work', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: /^Brainstorm/ }).click();
  await ready(page);
  const more = page.getByRole('button', { name: 'More', exact: true });
  const menu = page.locator('.page-menu');
  await more.click();
  await expect(menu).toBeVisible();
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  await more.click();
  await expect(menu).toBeHidden();
  await more.click();
  await page.mouse.click(700, 450);
  await expect(menu).toBeHidden();
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await more.click();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(more).toBeFocused();

  await more.click();
  await menu.getByRole('menuitem', { name: 'Keyboard shortcuts' }).click();
  await expect(page.getByRole('dialog', { name: 'Keyboard' })).toBeVisible();
  await page.keyboard.press('Escape');
  await more.click();
  await menu.getByRole('menuitemcheckbox', { name: /Colour/ }).click();
  await expect(page.locator('html')).toHaveClass(/is-vivid/);
  // Colour is a switch: the menu stays to show it on.
  await expect(menu.getByRole('menuitemcheckbox', { name: /Colour/ })).toHaveAttribute('aria-checked', 'true');
  await page.mouse.click(700, 450);
  await expect(menu).toBeHidden();
});

test('a FigJam link shows the board live, double-click works in it, and a copied board lands as one step', async ({ page }) => {
  // Figma itself stays out of the test: its embed and the app's reading of a board are stood in for.
  await page.route('https://embed.figma.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<p>FigJam stand-in</p>' }));
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  const link = 'https://www.figma.com/board/BAZsTPbh6W1r66Bdo/Team-retro';
  await page.mouse.move(800, 400);
  await page.evaluate((text) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data }));
  }, link);
  const card = page.locator('.world > .embed');
  await expect(card).toHaveCount(1);
  await expect(card.locator('.embed-title')).toHaveText('Team retro');
  await expect(card.locator('iframe')).toHaveAttribute('src', 'https://embed.figma.com/board/BAZsTPbh6W1r66Bdo?embed-host=xdocs&footer=false');
  await card.dblclick();
  await expect(card).toHaveClass(/is-live/);
  await page.mouse.click(300, 700);
  await expect(card).not.toHaveClass(/is-live/);

  // No Figma token on the server: copying says so and leaves the board as it is.
  const more = page.getByRole('button', { name: 'More', exact: true });
  await more.click();
  await page.getByRole('menuitem', { name: 'Copy a FigJam board here' }).click();
  await page.getByLabel('FigJam board link').fill(link);
  await page.getByRole('button', { name: 'Copy it here' }).click();
  await expect(page.getByRole('status')).toContainText('needs a Figma token');

  await page.route('**/api/surfaces/*/figjam', (route) =>
    route.fulfill({
      json: {
        name: 'Team retro',
        items: [
          { kind: 'sticky', id: '1:2', x: 0, y: 0, w: 240, h: 240, text: 'Went well', colour: 'mint' },
          { kind: 'shape', id: '1:3', x: 400, y: 0, w: 200, h: 200, text: 'Decide', shape: 'diamond', colour: 'sky' },
          { kind: 'link', id: '1:5', from: '1:2', to: '1:3', style: 'elbow', text: '' },
        ],
      },
    }),
  );
  await more.click();
  await page.getByRole('menuitem', { name: 'Copy a FigJam board here' }).click();
  await page.getByLabel('FigJam board link').fill(link);
  await page.getByRole('button', { name: 'Copy it here' }).click();
  await expect(stickies(page)).toHaveText(['Went well']);
  await expect(page.locator('.world .marks .shape')).toHaveCount(1);
  await expect(page.locator('.world .marks .link')).toHaveCount(1);
  await expect(page.getByRole('status')).toContainText('3 things from “Team retro”');
  await page.keyboard.press('Control+z');
  await expect(stickies(page)).toHaveCount(0);
  await expect(card).toHaveCount(1);
});

test("a pick's actions fit a phone's row at 280 px and on a phone held sideways, Delete always in reach", async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: /^Project plan/ }).click();
  await ready(page);
  for (const { width, height } of [{ width: 280, height: 653 }, { width: 844, height: 390 }]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(600);
    // A resize keeps the place on the board; the test asks for all of it.
    await page.keyboard.press('Shift+Digit1');
    await page.waitForTimeout(600);
    await stickies(page).first().click();
    const bar = page.locator('.selection-bar.is-docked');
    await expect(bar).toBeVisible();
    await expect(page.locator('.toolbar')).toBeHidden();
    for (const action of ['done', 'remove']) {
      const box = (await bar.locator(`[data-action="${action}"]`).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    const row = bar.locator('.bar-row');
    expect(await row.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await bar.locator('[data-action="done"]').click();
  }
});

test('a delete offers Undo, Undo and Redo show when there is nothing to take, and a phone dock has New page at hand', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  await page.setViewportSize({ width: 393, height: 873 });
  await page.waitForTimeout(600);
  const undoButton = page.locator('.toolbar [data-history="undo"]');
  await expect(undoButton).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('.toolbar [data-tool="page"]')).toBeVisible();

  await page.locator('.toolbar [data-tool="sticky"]').click();
  await page.mouse.click(200, 400);
  await page.keyboard.type('Keep me');
  await page.keyboard.press('Escape');
  await expect(stickies(page)).toHaveText(['Keep me']);
  await expect(undoButton).toHaveAttribute('aria-disabled', 'false');

  await stickies(page).first().click();
  await page.locator('.selection-bar [data-action="remove"]').click();
  await expect(stickies(page)).toHaveCount(0);
  const note = page.getByRole('status');
  await expect(note).toContainText('Deleted');
  await note.getByRole('button', { name: 'Undo' }).click();
  await expect(stickies(page)).toHaveText(['Keep me']);
});

test('a resize keeps your place: the middle of the board stays in the middle at its size, and a page read stays where it was', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: /^Brainstorm/ }).click();
  await ready(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(600);
  const middle = () =>
    page.evaluate(() => {
      let best = { text: '', dx: 0, dy: 0, w: 0, d: Infinity };
      for (const el of document.querySelectorAll('.world > .sticky')) {
        const r = el.getBoundingClientRect();
        const dx = r.x + r.width / 2 - innerWidth / 2;
        const dy = r.y + r.height / 2 - innerHeight / 2;
        if (Math.hypot(dx, dy) < best.d) best = { text: el.textContent ?? '', dx, dy, w: r.width, d: Math.hypot(dx, dy) };
      }
      return best;
    });
  const before = await middle();
  await page.setViewportSize({ width: 900, height: 700 });
  await page.waitForTimeout(800);
  const after = await middle();
  expect(after.text).toBe(before.text);
  expect(Math.abs(after.dx - before.dx)).toBeLessThan(4);
  expect(Math.abs(after.dy - before.dy)).toBeLessThan(4);
  expect(Math.abs(after.w - before.w)).toBeLessThan(2);

  await page.locator('.card').first().click();
  await page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));
  await page.waitForTimeout(900);
  await page.mouse.wheel(0, 500);
  await page.waitForTimeout(400);
  // The words at the top of the screen are where reading picks up again.
  const first = await page.evaluate(() => [...document.querySelectorAll('.card.is-open [data-text]')].findIndex((el) => el.getBoundingClientRect().bottom > 0));
  const words = page.locator('.card.is-open [data-text]').nth(first);
  const top = (await words.boundingBox())!.y;
  await page.setViewportSize({ width: 1200, height: 760 });
  await page.waitForTimeout(800);
  expect(Math.abs((await words.boundingBox())!.y - top)).toBeLessThan(40);

  // A change of height alone (a phone's address bar) moves nothing: scrolling on through it goes on from there.
  const scrolled = await page.evaluate(() => scrollY);
  await page.setViewportSize({ width: 1200, height: 700 });
  await page.mouse.wheel(0, -200);
  await page.waitForTimeout(800);
  expect(Math.abs((await page.evaluate(() => scrollY)) - (scrolled - 200))).toBeLessThan(60);

  // Opened again from the top, a page starts from the top whatever was read before.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.documentElement.classList.contains('is-reading-page'));
  await page.waitForTimeout(900);
  await page.locator('.card').first().click();
  await page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));
  await page.waitForTimeout(900);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.setViewportSize({ width: 1100, height: 700 });
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test('a frame moves by its rim as by its name, its name stays in reach under a sticky, and a press inside it passes through', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  await page.keyboard.press('f');
  await page.mouse.move(400, 300);
  await page.mouse.down();
  await page.mouse.move(800, 600, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.type('Plan');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  const frame = page.locator('.world > .frame');
  const at = async () => (await frame.boundingBox())!;
  const drag = async (x: number, y: number, dx: number, dy: number) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.press('Escape');
  };

  // By its rim: the top edge, and the right one.
  let box = await at();
  await drag(box.x + box.width / 2, box.y, 60, 40);
  let moved = await at();
  expect(Math.round(moved.x - box.x)).toBeGreaterThan(40);
  expect(Math.round(moved.y - box.y)).toBeGreaterThan(20);
  box = moved;
  await drag(box.x + box.width, box.y + box.height / 2, -50, 0);
  moved = await at();
  expect(Math.round(box.x - moved.x)).toBeGreaterThan(30);

  // A press inside it is the board's: a box selection, not a move.
  box = moved;
  await drag(box.x + box.width / 2, box.y + box.height / 2, 30, 30);
  expect((await at()).x).toBeCloseTo(box.x, 0);

  // A sticky over its name: the name is still on top, and still moves the frame.
  const label = (await page.locator('.world > .frame-label').boundingBox())!;
  await page.keyboard.press('s');
  await page.mouse.click(label.x + 20, label.y + label.height / 2);
  await page.keyboard.type('Over');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  const top = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.className, { x: label.x + 12, y: label.y + label.height / 2 });
  expect(top).toContain('frame-label');
  box = await at();
  await drag(label.x + 12, label.y + label.height / 2, 0, 80);
  expect(Math.round((await at()).y - box.y)).toBeGreaterThan(50);
});

test('a board keeps the places things were put inside it: its picture and its opening view hold the frame it was made with', async ({ page }) => {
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
  const thumb = page.locator('.world > .board-card .thumb').first();
  const open = async () => {
    const box = (await thumb.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator('.back')).toHaveAttribute('aria-label', /^Back to the board/);
    await page.waitForTimeout(900);
  };
  await open();

  // A sticky put in the top left of the new board's view, well inside it.
  await page.keyboard.press('s');
  await page.mouse.click(650, 300);
  await page.keyboard.type('Corner');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  const inside = page.locator('.viewport > .world:not([style*="display: none"]) > .sticky');
  const placed = (await inside.boundingBox())!;
  await page.keyboard.press('Escape');
  await expect(page.locator('.back')).toHaveAttribute('aria-label', 'All surfaces');
  await page.waitForTimeout(900);

  // In the board's picture it sits in the top left quarter, not in the middle, blown up.
  const picture = (await thumb.boundingBox())!;
  const mini = (await thumb.locator('.sticky').boundingBox())!;
  expect(mini.x + mini.width / 2).toBeLessThan(picture.x + picture.width / 2);
  expect(mini.y + mini.height / 2).toBeLessThan(picture.y + picture.height / 2);
  expect(mini.width).toBeLessThan(picture.width / 3);

  // Opened again, after a reload too, the board shows it where it was put.
  await page.reload();
  await ready(page);
  await open();
  const again = (await inside.boundingBox())!;
  expect(Math.abs(again.x - placed.x)).toBeLessThan(4);
  expect(Math.abs(again.y - placed.y)).toBeLessThan(4);
});

test('a Design sprint opens on its map, its votes, a board inside the board, and a board and a note on its page', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: /^Design sprint/ }).click();
  await ready(page);
  const board = page.locator('.viewport > .world');
  await expect(board.locator(':scope > .shape-text')).toHaveText(['Hears of it', 'Signs up', 'First board', 'Invites the team', 'Shares a link', 'Five teams on Friday']);
  await expect(board.locator(':scope > .sticky')).toHaveCount(3);
  await expect(board.locator(':scope > .sticker')).toHaveCount(5);
  // The target circled by pen, the winner taped up, and arrows along the map and on to the test.
  await expect(board.locator(':scope > .marks .ink')).toHaveCount(2);
  await expect(board.locator(':scope > .marks .ink.is-tape')).toHaveCount(1);
  await expect(board.locator(':scope > .marks .link')).toHaveCount(5);
  // The prototype is a board of its own, drawn live in its card.
  await expect(board.locator(':scope > .board-card .thumb .shape-text')).toHaveText(['Pick your kind of work', 'Your first board, filled in', 'Invite your team']);

  await page.locator('.card').first().click();
  await reading(page);
  await expect(page.locator('.card.is-open .board-block-title')).toHaveText('Map sketch');
  await expect(page.locator('.card.is-open .board-block .thumb .shape-text')).toHaveText(['Hears of it', 'Signs up', 'First board', 'Shares']);
  await expect(page.locator('.card.is-open .page-sticky')).toHaveText('Ask about phones too');
});

test('a Customer journey opens on its stages, its lanes and the line of how it feels', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: /^Customer journey/ }).click();
  await ready(page);
  const board = page.locator('.viewport > .world');
  await expect(board.locator(':scope > .shape-text')).toHaveText(['Discover', 'Try', 'Buy', 'Stay']);
  await expect(board.locator(':scope > .sticky')).toHaveCount(8);
  await expect(board.locator(':scope > .sticker')).toHaveCount(5);
  await expect(board.locator(':scope > .marks .ink')).toHaveCount(1);
  await expect(page.locator('.label .t')).toHaveText(['Journey: a team’s first month']);
});
