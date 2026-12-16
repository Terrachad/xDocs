import { expect, test } from '@playwright/test';

test('sign in fits a phone without sideways scrolling', async ({ page }) => {
  await page.goto('/sign-in');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  // caret: 'initial' keeps the screenshot from styling inputs while the page may still be hydrating.
  await page.screenshot({ path: test.info().outputPath('sign-in-phone.png'), caret: 'initial' });
});

// A finger on the board: a tap picks, a drag moves what it lands on, the handle resizes, Delete in the pick's row
// removes, and a finger held on a page picks it without opening it. Touches go through the browser's own touch
// input, so the page sees pointerType "touch".
test('a finger picks, moves, resizes and deletes on the board, and holding a page picks it', async ({ page }) => {
  await page.goto('/sign-in?mode=create');
  await page.getByLabel('Name').fill('Touch Tester');
  await page.getByLabel('Email').fill(`touch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`);
  await page.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/surfaces');
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: /^Blank surface/ }).click();
  await expect(page).toHaveURL(/\/s\//);
  await page.waitForFunction(() => !document.documentElement.classList.contains('is-loading') && document.querySelector('.toolbar button'));
  await page.waitForTimeout(800);
  // A page, and a sticky under it, to work on: on a board of their own they are big enough for a finger.
  await page.keyboard.press('n');
  await expect(page.locator('.world > .card')).toHaveCount(1);
  await page.waitForTimeout(900);
  const page1 = (await page.locator('.world > .card').boundingBox())!;
  await page.keyboard.press('s');
  await page.touchscreen.tap(page1.x + page1.width / 2, page1.y + page1.height + 90);
  await page.keyboard.type('Plan');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(900);

  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: { x: number; y: number }[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })) });
  const drag = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
    await touch('touchStart', [from]);
    for (let i = 1; i <= 12; i += 1) {
      await page.waitForTimeout(16);
      await touch('touchMove', [{ x: from.x + ((to.x - from.x) * i) / 12, y: from.y + ((to.y - from.y) * i) / 12 }]);
    }
    await touch('touchEnd', []);
    await page.waitForTimeout(400);
  };
  const box = async (selector: string) => {
    const b = await page.locator(selector).first().boundingBox();
    if (!b) throw new Error(`${selector} is not on screen`);
    return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, top: b.y };
  };
  const sticky = '.world > .sticky >> nth=0';

  // A tap picks, and the pick's actions take the dock's place.
  const before = await box(sticky);
  await page.touchscreen.tap(before.x, before.y);
  await expect(page.locator('.world > .sticky').first()).toHaveClass(/is-selected/);
  await expect(page.locator('.selection-bar')).toBeVisible();
  await expect(page.locator('.toolbar')).toBeHidden();

  // A drag moves it, from where it is now: the board may have slid to keep it clear of its actions.
  await page.waitForTimeout(500);
  const start = await box(sticky);
  await drag(start, { x: start.x, y: start.y - 70 });
  const moved = await box(sticky);
  expect(start.top - moved.top).toBeGreaterThan(40);

  // The handle resizes it.
  const handle = await box('.resize-handle');
  await drag(handle, { x: handle.x + 40, y: handle.y + 40 });
  expect((await box(sticky)).w - moved.w).toBeGreaterThan(20);

  // Delete in the row removes it.
  const count = await page.locator('.world > .sticky').count();
  // (A scripted touch makes no click in a headless browser; the button itself is pressed like any button.)
  await page.locator('.selection-bar [data-action="remove"]').click();
  await expect(page.locator('.world > .sticky')).toHaveCount(count - 1);

  // A finger held on a page picks it, and the page stays shut.
  const card = await box('.world > .card .sheet');
  await touch('touchStart', [card]);
  await page.waitForTimeout(700);
  await touch('touchEnd', []);
  await expect(page.locator('.selection-bar [data-action="open"]')).toBeVisible();
  await expect(page.locator('html')).not.toHaveClass(/is-reading-page/);
});

test('on a phone, ⋯ brings the whole board back into view after moving far away', async ({ page }) => {
  await page.goto('/sign-in?mode=create');
  await page.getByLabel('Name').fill('Phone Tester');
  await page.getByLabel('Email').fill(`phone-fit-${Date.now()}@example.test`);
  await page.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/surfaces');
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: /^Project plan/ }).click();
  await page.waitForFunction(() => document.querySelector('.surface-host .viewport') && !document.documentElement.classList.contains('is-loading'));
  const card = page.locator('.card').first();
  // A finger drags the bare board far to one side: the page card leaves the screen.
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await touch('touchStart', 40, 640);
  for (let k = 1; k <= 12; k += 1) {
    await page.waitForTimeout(16);
    await touch('touchMove', 40 + k * 40, 640 - k * 10);
  }
  await touch('touchEnd', 0, 0);
  await expect.poll(async () => (await card.boundingBox())!.x).toBeGreaterThan(390);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Show everything' }).click();
  await expect.poll(async () => { const box = (await card.boundingBox())!; return box.x >= 0 && box.x + box.width <= 393; }).toBe(true);
});

// On a page a finger scrolls the words, but a tap on what sits on the page picks it: a board between paragraphs
// shows its actions in a sheet at the foot, and moves from there.
test('a finger picks a board on a page and moves it from its sheet, and the backdrop lets it go', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/sign-in?mode=create');
  await page.getByLabel('Name').fill('Touch Tester');
  await page.getByLabel('Email').fill(`touch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`);
  await page.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/surfaces');
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await page.waitForFunction(() => document.querySelector('.surface-host .viewport') && !document.documentElement.classList.contains('is-loading'));
  await page.keyboard.press('n');
  await page.locator('.card').tap();
  await page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));
  await page.waitForTimeout(900);
  await page.keyboard.type('Moves');
  for (const words of ['First', 'Second']) {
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
  await expect.poll(order).toEqual(['First', 'Second', 'Board']);

  await page.locator('.card.is-open .board-block-title').tap();
  const actions = page.getByRole('menu', { name: 'Board' });
  await expect(actions).toBeVisible();
  await expect(actions.getByRole('menuitem', { name: 'Move down' })).toBeDisabled();
  await actions.getByRole('menuitem', { name: 'Move up' }).tap();
  await expect.poll(order).toEqual(['First', 'Board', 'Second']);
  await page.locator('.chooser-backdrop').tap({ position: { x: 20, y: 140 } });
  await expect(actions).toBeHidden();
  await expect(page.locator('.chooser-backdrop')).toBeHidden();
  await expect(page.locator('.card.is-open .board-block.is-selected')).toHaveCount(0);
});
