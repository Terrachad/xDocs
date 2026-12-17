import { expect, test, type Browser, type Page } from '@playwright/test';

// Writing together over a slow connection: everything one person sends to the room, and everything the room
// sends them, arrives 400 ms late each way, and their other requests crawl at 400 kbit/s.

const ready = (page: Page) =>
  page.waitForFunction(() => document.querySelector('.surface-host .viewport') && !document.documentElement.classList.contains('is-loading'));

async function slowGuest(browser: Browser, link: string) {
  const context = await browser.newContext();
  await context.routeWebSocket(/\/rooms\//, (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((message) => setTimeout(() => server.send(message), 400));
    server.onMessage((message) => setTimeout(() => socket.send(message), 400));
    socket.onClose((code, reason) => server.close({ code, reason }));
    server.onClose((code, reason) => socket.close({ code, reason }));
  });
  const page = await context.newPage();
  await page.goto(link);
  await page.getByLabel('Name').fill('Slow Bea');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/s\/\w+$/);
  await ready(page);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 800, downloadThroughput: 50_000, uploadThroughput: 50_000 });
  return page;
}

test('on a slow connection both people’s stickies, words and moves reach each other, and nobody is told the connection is lost', async ({ browser }) => {
  test.setTimeout(120_000);
  const owner = await (await browser.newContext()).newPage();
  await owner.goto('/sign-in?mode=create');
  await owner.getByLabel('Name').fill('Quick Ada');
  await owner.getByLabel('Email').fill(`slow-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`);
  await owner.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await owner.keyboard.press('Enter');
  await expect(owner).toHaveURL('/surfaces');
  await owner.getByRole('button', { name: 'New surface' }).click();
  await owner.getByRole('button', { name: 'Blank surface' }).click();
  await ready(owner);
  await owner.locator('.share-button').click();
  const dialog = owner.getByRole('dialog', { name: 'Share' });
  await dialog.getByRole('radiogroup', { name: 'What people with the link can do' }).getByRole('radio', { name: 'Can edit' }).click();
  await dialog.getByRole('button', { name: /^Copy link$|^Copied$/ }).click();
  await expect(dialog.getByLabel('Share link')).toHaveValue(/\/join\/\w+$/);
  const link = await dialog.getByLabel('Share link').inputValue();
  await dialog.getByRole('button', { name: 'Close' }).click();
  const bea = await slowGuest(browser, link);

  // Both write at once, each on their own sticky.
  for (const [page, x, words] of [
    [owner, 600, 'Quick note'],
    [bea, 1300, 'Slow note'],
  ] as const) {
    await page.keyboard.press('s');
    await page.mouse.click(x, 500);
    await page.keyboard.type(words);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  }
  for (const page of [owner, bea]) {
    await expect(page.locator('.world > .sticky').filter({ hasText: 'Quick note' })).toHaveCount(1, { timeout: 15_000 });
    await expect(page.locator('.world > .sticky').filter({ hasText: 'Slow note' })).toHaveCount(1, { timeout: 15_000 });
  }

  // Bea moves the quick note while Ada rewrites it: both changes stay.
  const ownerTop = (await owner.locator('.world > .sticky').filter({ hasText: 'Quick note' }).boundingBox())!.y;
  const note = bea.locator('.world > .sticky').filter({ hasText: 'Quick note' });
  const start = (await note.boundingBox())!;
  await bea.mouse.move(start.x + 20, start.y + 10);
  await bea.mouse.down();
  await bea.mouse.move(start.x + 20, start.y + 210, { steps: 8 });
  await bea.mouse.up();
  await owner.locator('.world > .sticky').filter({ hasText: 'Quick note' }).dblclick();
  await owner.keyboard.press('End');
  await owner.keyboard.type(', rewritten');
  await owner.keyboard.press('Escape');
  for (const page of [owner, bea]) {
    const moved = page.locator('.world > .sticky').filter({ hasText: 'Quick note, rewritten' });
    await expect(moved).toHaveCount(1, { timeout: 15_000 });
  }
  const top = async (page: Page) => (await page.locator('.world > .sticky').filter({ hasText: 'rewritten' }).boundingBox())!.y;
  await expect.poll(() => top(bea), { timeout: 15_000 }).toBeGreaterThan(start.y + 150);
  await expect.poll(() => top(owner), { timeout: 15_000 }).toBeGreaterThan(ownerTop + 150);

  await expect(bea.locator('.surface-offline')).toHaveCount(0);
  await expect(owner.locator('.surface-offline')).toHaveCount(0);
  await owner.context().close();
  await bea.context().close();
});
