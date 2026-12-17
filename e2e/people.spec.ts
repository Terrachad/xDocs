import { expect, test, type Browser, type Page, type WebSocket } from '@playwright/test';

// Six people on one surface: who is here, whose pointer shows where, and a tab nobody is using that stays quiet.

const ready = (page: Page) =>
  page.waitForFunction(() => document.querySelector('.surface-host .viewport') && !document.documentElement.classList.contains('is-loading'));

async function guest(browser: Browser, link: string, name: string, watch?: (socket: WebSocket) => void) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  if (watch) page.on('websocket', watch);
  await page.goto(link);
  await expect(page.getByRole('heading', { name: 'Join this surface' })).toBeVisible();
  await page.getByLabel('Name').fill(name);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/s\/\w+$/);
  await ready(page);
  return page;
}

const intoInnerBoard = async (page: Page) => {
  const thumb = page.locator('.world > .board-card .thumb').first();
  const box = (await thumb.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(1600);
};

test('six people on a surface: four names and +1 in the row, pointers only on the board each is on, and a quiet tab sends nothing', async ({ browser }) => {
  test.setTimeout(180_000);
  const owner = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  await owner.goto('/sign-in?mode=create');
  await owner.getByLabel('Name').fill('Olena Owner');
  await owner.getByLabel('Email').fill(`people-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`);
  await owner.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await owner.keyboard.press('Enter');
  await expect(owner).toHaveURL('/surfaces');
  await owner.getByRole('button', { name: 'New surface' }).click();
  await owner.locator('[data-template="sprint"]').first().click();
  await expect(owner).toHaveURL(/\/s\/\w+$/);
  await ready(owner);
  await owner.locator('.share-button').click();
  const dialog = owner.getByRole('dialog', { name: 'Share' });
  await dialog.getByRole('radiogroup', { name: 'What people with the link can do' }).getByRole('radio', { name: 'Can edit' }).click();
  await dialog.getByRole('button', { name: /^Copy link$|^Copied$/ }).click();
  await expect(dialog.getByLabel('Share link')).toHaveValue(/\/join\/\w+$/);
  const link = await dialog.getByLabel('Share link').inputValue();
  await dialog.getByRole('button', { name: 'Close' }).click();

  // Eve's tab is the quiet one: everything it sends to the room is counted.
  const sent: string[] = [];
  let counting = false;
  const watch = (socket: WebSocket) => {
    if (socket.url().includes('/rooms/')) socket.on('framesent', (frame) => counting && sent.push(typeof frame.payload === 'string' ? frame.payload : `${frame.payload.length} bytes`));
  };
  const ada = await guest(browser, link, 'Ada');
  const ben = await guest(browser, link, 'Ben');
  const cat = await guest(browser, link, 'Cat');
  const dan = await guest(browser, link, 'Dan');
  const eve = await guest(browser, link, 'Eve', watch);

  const here = owner.locator('.here');
  await expect(here.locator('.here-tag')).toHaveCount(4);
  await expect(here.locator('.here-more')).toHaveText('+1');
  await expect(ada.locator('.here .here-more')).toHaveText('+1');
  await eve.waitForTimeout(1500);

  counting = true;
  // Ada points at the surface's own board; Ben goes into the board inside it and points there.
  await ada.mouse.move(500, 420, { steps: 6 });
  await intoInnerBoard(ben);
  await ben.mouse.move(640, 400, { steps: 6 });
  const pointer = (page: Page, name: string) => page.locator('.peers .peer').filter({ hasText: name });
  await expect(pointer(owner, 'Ada')).toHaveCount(1);
  await expect(pointer(owner, 'Ben')).toHaveCount(0);
  await expect(pointer(cat, 'Ada')).toHaveCount(1);

  // On the board inside, the owner sees Ben's pointer and no longer Ada's.
  await intoInnerBoard(owner);
  await ben.mouse.move(700, 430, { steps: 6 });
  await expect(pointer(owner, 'Ben')).toHaveCount(1);
  await expect(pointer(owner, 'Ada')).toHaveCount(0);

  // A page added meanwhile reaches the quiet tab, which says nothing back.
  const cards = await eve.locator('.world .card').count();
  await cat.keyboard.press('n');
  await expect(eve.locator('.world .card')).toHaveCount(cards + 1);
  await eve.waitForTimeout(2000);
  // Only the connection check every 30 seconds, which the server's host answers without waking the room.
  expect(sent.filter((frame) => frame !== 'ping')).toEqual([]);

  // Someone leaves: the row says so.
  await dan.context().close();
  await expect(here.locator('.here-tag')).toHaveCount(4);
  await expect(here.locator('.here-more')).toHaveCount(0);
  for (const page of [owner, ada, ben, cat, dan, eve]) await page.context().close().catch(() => {});
});
