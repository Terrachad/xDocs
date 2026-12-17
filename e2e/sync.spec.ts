import { expect, test, type Browser, type Page } from '@playwright/test';

// Two people on one surface, through the sync server: what one does reaches the other as it happens.

const unique = (tag: string) => `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`;
const ready = (page: Page) =>
  page.waitForFunction(() => document.querySelector('.surface-host .viewport') && !document.documentElement.classList.contains('is-loading'));
const reading = (page: Page) => page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));

async function account(browser: Browser, name: string) {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/sign-in?mode=create');
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Email').fill(unique(name.toLowerCase()));
  await page.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/surfaces');
  return page;
}

async function shareLink(page: Page, role: 'Can comment' | 'Can edit') {
  await page.locator('.share-button').click();
  const dialog = page.getByRole('dialog', { name: 'Share' });
  await dialog.getByRole('radiogroup', { name: 'What people with the link can do' }).getByRole('radio', { name: role }).click();
  // A link is made when Copy link is pressed, not when its role is chosen.
  await dialog.getByRole('button', { name: /^Copy link$|^Copied$/ }).click();
  await expect(dialog.getByLabel('Share link')).toHaveValue(/\/join\/\w+$/);
  const link = await dialog.getByLabel('Share link').inputValue();
  await dialog.getByRole('button', { name: 'Close' }).click();
  return link;
}

test('an image placed by one person shows for the other, served with the surface, and goes with a copy', async ({ browser }) => {
  const owner = await account(browser, 'Ada');
  await owner.getByRole('button', { name: 'New surface' }).click();
  await owner.getByRole('button', { name: 'Blank surface' }).click();
  await ready(owner);
  const link = await shareLink(owner, 'Can edit');
  const guest = await account(browser, 'Bea');
  await guest.goto(link);
  await ready(guest);

  await owner.mouse.click(900, 450);
  // The Image button rather than I: under load a key press now and then does not open the picker.
  const picked = owner.waitForEvent('filechooser');
  await owner.locator('.toolbar [data-tool="image"]').click();
  await (await picked).setFiles('e2e/fixtures/gradient.png');
  const image = guest.locator('.world .image img');
  await expect(image).toHaveCount(1);
  await expect(image).toHaveAttribute('src', /^\/api\/surfaces\/\w+\/images\/[0-9a-f]{64}$/);
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(64);

  // A copy of the surface has its own copy of the image, at its own address.
  await owner.goto('/surfaces');
  await owner.getByRole('button', { name: /^Options for Untitled surface/ }).click();
  await owner.getByRole('menuitem', { name: 'Duplicate' }).click();
  await expect(owner).toHaveURL(/\/s\/\w+$/);
  await ready(owner);
  const copy = new URL(owner.url()).pathname.split('/')[2];
  const copied = owner.locator('.world .image img');
  await expect(copied).toHaveAttribute('src', new RegExp(`^/api/surfaces/${copy}/images/[0-9a-f]{64}$`));
  await expect.poll(() => copied.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(64);
});

test('someone who can only comment comments on page words, and the owner sees it arrive', async ({ browser }) => {
  const owner = await account(browser, 'Owner');
  await owner.getByRole('button', { name: 'New surface' }).click();
  await owner.getByRole('button', { name: 'Blank surface' }).click();
  await ready(owner);
  await owner.keyboard.press('n');
  await owner.locator('.card').click();
  await reading(owner);
  await owner.waitForTimeout(900);
  await owner.keyboard.type('Launch notes');
  await owner.keyboard.press('Enter');
  await owner.keyboard.type('We ship on Friday after the review.');
  await owner.keyboard.press('Escape');
  await owner.keyboard.press('Escape');
  await owner.waitForFunction(() => !document.documentElement.classList.contains('is-reading-page'));
  const link = await shareLink(owner, 'Can comment');
  await owner.locator('.card').click();
  await reading(owner);

  const commenter = await account(browser, 'Commenter');
  await commenter.goto(link);
  await ready(commenter);
  await commenter.locator('.card').click();
  await reading(commenter);
  const words = commenter.locator('.card.is-open .sheet > p:not(.meta)').first();
  await expect(words).toHaveText('We ship on Friday after the review.');
  await expect(commenter.locator('.card.is-open [contenteditable]')).toHaveCount(0);
  await words.evaluate((p) => {
    const range = document.createRange();
    range.setStart(p.firstChild!, 11);
    range.setEnd(p.firstChild!, 17);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
  });
  await commenter.locator('.format-bar').getByRole('button', { name: 'Comment' }).click();
  await commenter.getByRole('dialog', { name: 'Comment thread' }).getByRole('textbox', { name: 'Comment' }).fill('Friday or Monday?');
  await commenter.keyboard.press('Control+Enter');

  // No reload and no change of window on the owner's side.
  await expect(owner.locator('.comments-button .count')).toHaveText('1');
  await expect.poll(() => owner.evaluate(() => (CSS.highlights.get('xdocs-comment') as Highlight | undefined)?.size ?? 0)).toBe(1);
});

test('an access note that ends while someone works is replaced without them noticing', async ({ browser }) => {
  const { signToken } = await import('../src/lib/sync-token');
  const owner = await account(browser, 'Ada');
  await owner.getByRole('button', { name: 'New surface' }).click();
  await owner.getByRole('button', { name: 'Blank surface' }).click();
  await ready(owner);
  const surface = owner.url();
  const link = await shareLink(owner, 'Can edit');
  const other = await account(browser, 'Bea');
  await other.goto(link);
  await ready(other);

  // Bea's first note is cut to a few seconds, signed as the test sync server would.
  let notes = 0;
  await other.route('**/api/surfaces/*/sync', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { url: string; token: string };
    notes += 1;
    if (notes === 1) {
      const claims = JSON.parse(Buffer.from(body.token.split('.')[0]!, 'base64url').toString());
      body.token = await signToken({ ...claims, e: Math.floor(Date.now() / 1000) + 4 }, 'check-secret-for-local-runs-0123456789abcdef');
    }
    await route.fulfill({ response, json: body });
  });
  await other.goto(surface);
  await ready(other);
  await other.keyboard.press('s');
  await other.mouse.click(700, 420);
  await other.keyboard.type('Before');
  await other.keyboard.press('Escape');
  await expect(owner.locator('.world > .sticky')).toHaveText(['Before']);
  await other.waitForTimeout(5000);
  await other.keyboard.press('s');
  await other.mouse.click(1100, 420);
  await other.keyboard.type('After');
  await other.keyboard.press('Escape');
  await expect(owner.locator('.world > .sticky')).toHaveText(['Before', 'After']);
  expect(notes).toBeGreaterThan(1);
  // Across the new connection both still see each other, Ada without having moved.
  await expect(other.locator('.here-tag')).toHaveText(['Ada']);
  await expect(owner.locator('.here-tag')).toHaveText(['Bea']);
});

test('deleting rows and pages, and undoing it, shows the same for the other person', async ({ browser }) => {
  const owner = await account(browser, 'Ada');
  await owner.getByRole('button', { name: 'New surface' }).click();
  await owner.getByRole('button', { name: /^Project plan/ }).click();
  await ready(owner);
  const link = await shareLink(owner, 'Can edit');
  const other = await account(browser, 'Bea');
  await other.goto(link);
  await ready(other);
  await owner.locator('.card').click();
  await reading(owner);
  await other.locator('.card').click();
  await reading(other);
  const milestones = (page: Page) => page.locator('.card.is-open .table-block').nth(1);
  await expect(milestones(other).locator('tr')).toHaveCount(4);

  await milestones(owner).locator('tr').nth(1).locator('.cell').first().click({ button: 'right' });
  await owner.locator('.table-menu').getByRole('menuitem', { name: 'Delete row' }).click();
  await expect(milestones(other).locator('tr')).toHaveCount(3);
  await owner.keyboard.press('Control+z');
  await expect(milestones(other).locator('tr')).toHaveCount(4);
  await expect(milestones(other).locator('td').first()).toHaveText('Design agreed');

  await owner.getByRole('button', { name: 'More', exact: true }).click();
  await owner.getByRole('menu', { name: 'Page' }).getByRole('menuitem', { name: 'Delete page' }).click();
  await owner.getByRole('dialog').getByRole('button', { name: 'Delete page' }).click();
  await owner.waitForFunction(() => !document.documentElement.classList.contains('is-reading-page') && !location.hash);
  await other.keyboard.press('Escape');
  await other.keyboard.press('Escape');
  await expect(other.locator('.card')).toHaveCount(0);
  await owner.keyboard.press('Control+z');
  await expect(other.locator('.card')).toHaveCount(1);
  await other.locator('.card').click();
  await reading(other);
  await expect(milestones(other).locator('td').first()).toHaveText('Design agreed');
});

test('an open surface nobody touches sends only pings, keeps its connection, and still shows its person to a newcomer', async ({ browser }) => {
  // A room on the sync server is billed for every second it is awake: a quiet tab must send nothing that
  // wakes it. Its pings are answered by Cloudflare (here, workerd) without the room.
  test.setTimeout(150_000);
  const owner = await account(browser, 'Ada');
  const errors: string[] = [];
  owner.on('pageerror', (error) => errors.push(error.message));
  const sockets: string[][] = [];
  owner.on('websocket', (socket) => {
    if (!socket.url().includes('/rooms/')) return;
    const sent: string[] = [];
    sockets.push(sent);
    socket.on('framesent', ({ payload }) => sent.push(typeof payload === 'string' ? payload : 'yjs'));
  });
  await owner.getByRole('button', { name: 'New surface' }).click();
  await owner.getByRole('button', { name: 'Blank surface' }).click();
  await ready(owner);
  const link = await shareLink(owner, 'Can edit');
  await owner.mouse.move(1, 1);
  await owner.waitForTimeout(1500);
  const opened = sockets.length;
  const marks = sockets.map((sent) => sent.length);

  await owner.waitForTimeout(70_000);
  // The same connection all along, and nothing on it but pings: no presence renewals, no reconnecting.
  // In development React mounts twice and drops one of its two connections, whichever opened first.
  expect(sockets).toHaveLength(opened);
  const live = sockets.map((sent, i) => sent.slice(marks[i])).filter((sent) => sent.length > 0);
  expect(live).toHaveLength(1);
  expect(live[0]!.length).toBeGreaterThanOrEqual(2);
  expect(new Set(live[0])).toEqual(new Set(['ping']));

  // Someone arriving after the quiet minute is still shown that Ada is here, and Ada sees her though she
  // never moves.
  const other = await account(browser, 'Bea');
  other.on('pageerror', (error) => errors.push(error.message));
  await other.goto(link);
  await ready(other);
  await expect(other.locator('.here-tag')).toHaveText(['Ada']);
  await expect(owner.locator('.here-tag')).toHaveText(['Bea']);
  // And when she closes her tab, she goes.
  await owner.close();
  await expect(other.locator('.here-tag')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a connection that stops answering is made again, and both people still see each other', async ({ browser }) => {
  // A connection can die without closing (a laptop shut, a network changed). The tab notices when its pings go
  // unanswered, here because the answers are held back, and connects again.
  test.setTimeout(150_000);
  const owner = await account(browser, 'Ada');
  await owner.getByRole('button', { name: 'New surface' }).click();
  await owner.getByRole('button', { name: 'Blank surface' }).click();
  await ready(owner);
  const link = await shareLink(owner, 'Can edit');
  await owner.mouse.move(1, 1);
  const other = await account(browser, 'Bea');
  let dead = true;
  let sockets = 0;
  await other.routeWebSocket(/\/rooms\//, (socket) => {
    sockets += 1;
    const server = socket.connectToServer();
    server.onMessage((message) => {
      if (dead && message === 'pong') return;
      socket.send(message);
    });
  });
  await other.goto(link);
  await ready(other);
  await expect(other.locator('.here-tag')).toHaveText(['Ada']);
  const before = sockets;
  await expect.poll(() => sockets, { timeout: 90_000, intervals: [1000] }).toBeGreaterThan(before);
  dead = false;
  await expect(other.locator('.here-tag')).toHaveText(['Ada']);
  await expect(owner.locator('.here-tag')).toHaveText(['Bea']);
  await other.keyboard.press('s');
  await other.mouse.click(700, 420);
  await other.keyboard.type('Back');
  await other.keyboard.press('Escape');
  await expect(owner.locator('.world > .sticky')).toHaveText(['Back']);
});

test('a tab still running code from before the sync version is turned away and asked to reload', async ({ browser }) => {
  // Older code renewed presence every 15 seconds, which kept a room awake: the server refuses it at the door.
  const { signToken, SYNC_VERSION } = await import('../src/lib/sync-token');
  const note = await signToken({ s: 'version-check', u: 'u', n: 'U', r: 'edit', e: Math.floor(Date.now() / 1000) + 60 }, 'check-secret-for-local-runs-0123456789abcdef');
  const closedWith = (query: string) =>
    new Promise<number>((resolve) => {
      const socket = new WebSocket(`ws://127.0.0.1:3211/rooms/version-check${query}`, ['xdocs', note]);
      socket.addEventListener('message', () => socket.close());
      socket.addEventListener('close', (event) => resolve(event.code));
    });
  expect(await closedWith('')).toBe(4426);
  expect(await closedWith('?v=1')).toBe(4426);
  // The current version is let in: the room greets it, and the test hangs up.
  expect(await closedWith(`?v=${SYNC_VERSION}`)).not.toBe(4426);

  // In the page, the surface says to reload instead of waiting for a connection that will not come.
  const owner = await account(browser, 'Ada');
  await owner.routeWebSocket(/\/rooms\//, (socket) => socket.close({ code: 4426, reason: 'outdated' }));
  await owner.getByRole('button', { name: 'New surface' }).click();
  await owner.getByRole('button', { name: 'Blank surface' }).click();
  await expect(owner.locator('.surface-failed')).toContainText('xDocs has been updated. Reload to keep working.');
  await expect(owner.locator('.surface-failed').getByRole('link', { name: 'Reload' })).toHaveAttribute('href', new URL(owner.url()).pathname);
});

test('the line under a page title, edited by one person, reaches the other while they read, and later changes still follow', async ({ browser }) => {
  const owner = await account(browser, 'Ada');
  await owner.getByRole('button', { name: 'New surface' }).click();
  await owner.getByRole('button', { name: /^Project plan/ }).click();
  await ready(owner);
  const link = await shareLink(owner, 'Can edit');
  const other = await account(browser, 'Bea');
  await other.goto(link);
  await ready(other);
  await owner.locator('.card').click();
  await reading(owner);
  await other.locator('.card').click();
  await reading(other);

  const line = (page: Page) => page.locator('.card.is-open .sheet > .meta');
  await line(owner).click();
  await owner.keyboard.press('End');
  await owner.keyboard.type(', then live');
  await owner.keyboard.press('Enter');
  await expect(line(other)).toHaveText('March to April, then live');

  // A change to the page's structure after it still reaches someone who stays on the page.
  const milestones = (page: Page) => page.locator('.card.is-open .table-block').nth(1);
  await milestones(owner).locator('tr').nth(1).locator('.cell').first().click({ button: 'right' });
  await owner.locator('.table-menu').getByRole('menuitem', { name: 'Delete row' }).click();
  await expect(milestones(other).locator('tr')).toHaveCount(3);
  await expect(other.locator('html')).toHaveClass(/is-reading-page/);
});

test('words written on a sticky and a move of it made at the same time by someone else both stay', async ({ browser }) => {
  const owner = await account(browser, 'Ada');
  await owner.getByRole('button', { name: 'New surface' }).click();
  await owner.getByRole('button', { name: 'Blank surface' }).click();
  await ready(owner);
  const link = await shareLink(owner, 'Can edit');
  const other = await account(browser, 'Bea');
  await other.goto(link);
  await ready(other);

  await owner.keyboard.press('s');
  await owner.mouse.click(700, 400);
  await owner.keyboard.type('Plan');
  await owner.keyboard.press('Escape');
  const sticky = (page: Page) => page.locator('.world > .sticky');
  await expect(sticky(other)).toHaveText('Plan');
  const record = (page: Page) =>
    page.evaluate(() => {
      const host = document.querySelector('.surface-host') as HTMLElement & { surfaceDoc: () => { spaces: { root: { items: { type: string; x: number; text: string }[] } } } };
      const item = host.surfaceDoc().spaces.root.items.find((entry) => entry.type === 'sticky')!;
      return { x: Math.round(item.x), text: item.text };
    });
  const start = await record(other);

  // Bea holds the sticky part way through a move while Ada writes on it.
  const box = (await sticky(other).boundingBox())!;
  await other.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await other.mouse.down();
  await other.mouse.move(box.x + box.width / 2 + 160, box.y + box.height / 2, { steps: 8 });
  await sticky(owner).dblclick();
  await owner.keyboard.press('End');
  await owner.keyboard.type(' v2');
  await owner.keyboard.press('Escape');
  await owner.waitForTimeout(1200);
  await other.mouse.up();

  await expect(sticky(owner)).toHaveText('Plan v2');
  await expect(sticky(other)).toHaveText('Plan v2');
  await expect.poll(async () => (await record(owner)).x).toBeGreaterThan(start.x + 40);
  expect((await record(owner)).x).toBe((await record(other)).x);
  await owner.reload();
  await ready(owner);
  await expect(sticky(owner)).toHaveText('Plan v2');
  expect((await record(owner)).x).toBe((await record(other)).x);
});

test('a sticky deleted while someone writes on it stays deleted, and their Undo brings it back with their words and its connector', async ({ browser }) => {
  const owner = await account(browser, 'Ada');
  await owner.getByRole('button', { name: 'New surface' }).click();
  await owner.getByRole('button', { name: 'Blank surface' }).click();
  await ready(owner);
  const link = await shareLink(owner, 'Can edit');
  const other = await account(browser, 'Bea');
  await other.goto(link);
  await ready(other);

  for (const [x, words] of [[600, 'One'], [1000, 'Two']] as const) {
    await owner.keyboard.press('s');
    await owner.mouse.click(x, 400);
    await owner.keyboard.type(words);
    await owner.keyboard.press('Escape');
  }
  await owner.mouse.click(1400, 750);
  await owner.mouse.move(600, 400);
  const dot = owner.locator('.connect-dot[data-side="right"]');
  const at = (await dot.boundingBox())!;
  await owner.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await owner.mouse.down();
  await owner.mouse.move(1000, 400, { steps: 12 });
  await owner.mouse.up();
  const stickies = (page: Page) => page.locator('.world > .sticky');
  const links = (page: Page) => page.locator('.world .marks .link');
  await expect(links(other)).toHaveCount(1);
  await expect(stickies(other)).toHaveText(['One', 'Two']);

  // Ada writes on One while Bea deletes it, which takes its connector with it.
  await stickies(owner).first().dblclick();
  await owner.keyboard.press('End');
  await owner.keyboard.type(' more');
  await stickies(other).first().click();
  await other.keyboard.press('Delete');
  await expect(stickies(other)).toHaveText(['Two']);
  await expect(links(other)).toHaveCount(0);
  await owner.waitForTimeout(800);
  await owner.keyboard.press('Escape');

  // It stays deleted for both, and Ada is told who deleted it.
  await expect(owner.locator('.toast')).toContainText('Bea deleted this sticky');
  await expect(stickies(owner)).toHaveText(['Two']);
  await expect(links(owner)).toHaveCount(0);
  await owner.waitForTimeout(800);
  await expect(stickies(other)).toHaveText(['Two']);

  // Her Undo brings it back for both, with her words and its connector.
  await owner.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  const words = (page: Page) => async () => (await stickies(page).allTextContents()).sort();
  await expect.poll(words(owner)).toEqual(['One more', 'Two']);
  await expect(links(owner)).toHaveCount(1);
  await expect.poll(words(other)).toEqual(['One more', 'Two']);
  await expect(links(other)).toHaveCount(1);
});

test('a note being written on a page keeps its words while someone else changes the board', async ({ browser }) => {
  const owner = await account(browser, 'Ada');
  await owner.getByRole('button', { name: 'New surface' }).click();
  await owner.getByRole('button', { name: 'Blank surface' }).click();
  await ready(owner);
  const link = await shareLink(owner, 'Can edit');
  const other = await account(browser, 'Bea');
  await other.goto(link);
  await ready(other);

  await owner.keyboard.press('n');
  await owner.locator('.card').click();
  await reading(owner);
  await owner.waitForTimeout(900);
  await owner.keyboard.type('Notes');
  await owner.keyboard.press('Escape');
  await owner.keyboard.press('Alt+KeyS');
  const sheet = (await owner.locator('.card.is-open .sheet').boundingBox())!;
  await owner.mouse.click(sheet.x + sheet.width * 0.7, sheet.y + 160);
  await owner.keyboard.type('keep');

  // Bea adds something to the board while Ada is still writing.
  await other.keyboard.press('s');
  await other.mouse.click(300, 700);
  await other.keyboard.type('Elsewhere');
  await other.keyboard.press('Escape');
  await owner.waitForTimeout(1500);
  await owner.keyboard.type(' me');
  await owner.keyboard.press('Escape');

  const note = (page: Page) => page.locator('.card.is-open .page-sticky');
  await expect(note(owner)).toHaveText('keep me');
  await other.locator('.card').click();
  await reading(other);
  await expect(note(other)).toHaveText('keep me');
  await owner.reload();
  await ready(owner);
  await expect(note(owner)).toHaveText('keep me');
});

test('a pick stays picked while someone else changes the board, and goes only when its thing does', async ({ browser }) => {
  const owner = await account(browser, 'Ada');
  await owner.getByRole('button', { name: 'New surface' }).click();
  await owner.getByRole('button', { name: 'Blank surface' }).click();
  await ready(owner);
  const link = await shareLink(owner, 'Can edit');
  const other = await account(browser, 'Bea');
  await other.goto(link);
  await ready(other);

  await owner.keyboard.press('s');
  await owner.mouse.click(700, 400);
  await owner.keyboard.type('Mine');
  await owner.keyboard.press('Escape');
  const mine = owner.locator('.world > .sticky', { hasText: 'Mine' });
  await mine.click();
  await expect(mine).toHaveClass(/is-selected/);
  const bar = owner.getByRole('toolbar', { name: 'Selection' });
  await expect(bar).toBeVisible();

  await other.keyboard.press('s');
  await other.mouse.click(300, 700);
  await other.keyboard.type('Theirs');
  await other.keyboard.press('Escape');
  await expect(owner.locator('.world > .sticky', { hasText: 'Theirs' })).toHaveCount(1);
  await expect(mine).toHaveClass(/is-selected/);
  await expect(bar).toBeVisible();

  // Bea deletes it: the pick goes with it.
  await other.locator('.world > .sticky', { hasText: 'Mine' }).click();
  await other.keyboard.press('Delete');
  await expect(mine).toHaveCount(0);
  await expect(bar).toBeHidden();
});

test('edits made while cut off are kept in the browser: with the tab closed, they reach everyone on the next open', async ({ browser }) => {
  const owner = await account(browser, 'Ada');
  // The connection is cut by a route that takes what the tab sends and answers nothing, as a dead network does.
  let cut = false;
  const routed: { close: () => Promise<void> }[] = [];
  await owner.routeWebSocket(/\/rooms\//, (socket) => {
    if (cut) return;
    const server = socket.connectToServer();
    routed.push({ close: async () => (await Promise.all([socket.close(), server.close()]), undefined) });
  });
  await owner.getByRole('button', { name: 'New surface' }).click();
  await owner.getByRole('button', { name: 'Blank surface' }).click();
  await ready(owner);
  const surface = new URL(owner.url()).pathname;
  const link = await shareLink(owner, 'Can edit');
  const other = await account(browser, 'Bea');
  await other.goto(link);
  await ready(other);
  await expect(other.locator('.here-tag')).toHaveText(['Ada']);

  cut = true;
  for (const socket of routed.splice(0)) await socket.close();
  await expect(other.locator('.here-tag')).toHaveCount(0);
  await owner.keyboard.press('s');
  await owner.mouse.click(700, 420);
  await owner.keyboard.type('Kept');
  await owner.keyboard.press('Escape');
  await expect(owner.locator('.world > .sticky')).toHaveText(['Kept']);
  await owner.waitForTimeout(600);
  const context = owner.context();
  await owner.close();
  await expect(other.locator('.world > .sticky')).toHaveCount(0);

  const again = await context.newPage();
  await again.goto(surface);
  await ready(again);
  await expect(again.locator('.world > .sticky')).toHaveText(['Kept']);
  await expect(other.locator('.world > .sticky')).toHaveText(['Kept']);

  // Signing out takes this browser's copies with it.
  const copies = () => again.evaluate(async () => (await indexedDB.databases()).filter(({ name }) => name?.startsWith('xdocs-copy:')).length);
  expect(await copies()).toBe(1);
  await again.goto('/surfaces');
  await again.getByRole('button', { name: 'Sign out' }).click();
  await expect(again).toHaveURL('/sign-in');
  expect(await copies()).toBe(0);
});

const copiesIn = (page: Page) =>
  page.evaluate(async () => (await indexedDB.databases()).filter(({ name }) => name?.startsWith('xdocs-copy:')).length);

test('a copy kept in the browser goes once its person may no longer edit, even if they were away when it changed', async ({ browser }) => {
  const owner = await account(browser, 'Ada');
  await owner.getByRole('button', { name: 'New surface' }).click();
  await owner.getByRole('button', { name: 'Blank surface' }).click();
  await ready(owner);
  const surface = new URL(owner.url()).pathname;
  const link = await shareLink(owner, 'Can edit');
  const other = await account(browser, 'Bea');
  await other.goto(link);
  await ready(other);
  expect(await copiesIn(other)).toBe(1);
  const roleOf = async (role: 'view' | 'edit' | 'remove') => {
    await owner.locator('.share-button').click();
    const dialog = owner.getByRole('dialog', { name: 'Share' });
    await dialog.getByLabel('What Bea can do').selectOption(role);
    await dialog.getByRole('button', { name: 'Close' }).click();
  };

  // Lowered to view while away: the copy goes when she opens it again.
  await other.goto('/surfaces');
  await roleOf('view');
  // The owner's change is saved a moment after the choice: opened before that, the surface still lets her write.
  await expect(async () => {
    await other.goto(surface);
    await ready(other);
    await expect(other.locator('.toolbar')).toBeHidden({ timeout: 1000 });
  }).toPass();
  await expect.poll(() => copiesIn(other)).toBe(0);

  // Back to edit, then removed while away: her list no longer has it, and the copy goes from there.
  await roleOf('edit');
  await expect(async () => {
    await other.goto(surface);
    await ready(other);
    await expect(other.locator('.toolbar')).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect.poll(() => copiesIn(other)).toBe(1);
  await other.goto('/surfaces');
  await expect(other.locator(`a[href="${surface}"]`)).toHaveCount(1);
  await roleOf('remove');
  await expect(async () => {
    await other.reload();
    await expect(other.locator(`a[href="${surface}"]`)).toHaveCount(0, { timeout: 1000 });
  }).toPass();
  await expect.poll(() => copiesIn(other)).toBe(0);
});

test('cut off, the note says edits are kept on this device, and leaving the tab asks nothing', async ({ browser }) => {
  const owner = await account(browser, 'Ada');
  // Offline stops new connections; the one already open is closed by hand, as a dropped network would.
  const routed: { close: () => Promise<void> }[] = [];
  await owner.routeWebSocket(/\/rooms\//, (socket) => {
    const server = socket.connectToServer();
    routed.push({ close: async () => (await Promise.all([socket.close(), server.close()]), undefined) });
  });
  await owner.getByRole('button', { name: 'New surface' }).click();
  await owner.getByRole('button', { name: 'Blank surface' }).click();
  await ready(owner);
  await owner.context().setOffline(true);
  for (const socket of routed.splice(0)) await socket.close();
  const note = owner.getByText('Connection lost. Your changes are kept on this device and go through once it is back.');
  await expect(note).toBeVisible({ timeout: 15_000 });
  const asked = await owner.evaluate(() => {
    const leaving = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leaving);
    return leaving.defaultPrevented;
  });
  expect(asked).toBe(false);
  await owner.context().setOffline(false);
  await expect(note).toBeHidden({ timeout: 15_000 });
});

test('bring to front puts a shape over a sticky for everyone, and undo puts it back', async ({ browser }) => {
  const owner = await account(browser, 'Ada');
  await owner.getByRole('button', { name: 'New surface' }).click();
  await owner.getByRole('button', { name: 'Blank surface' }).click();
  await ready(owner);
  const link = await shareLink(owner, 'Can edit');
  const other = await account(browser, 'Bea');
  await other.goto(link);
  await ready(other);

  // A shape, then a sticky over part of it: the sticky, made later, is in front.
  await owner.keyboard.press('r');
  await owner.mouse.move(560, 280);
  await owner.mouse.down();
  await owner.mouse.move(760, 480, { steps: 6 });
  await owner.mouse.up();
  await owner.keyboard.press('Escape');
  await owner.keyboard.press('s');
  await owner.mouse.click(720, 440);
  await owner.keyboard.type('On top');
  await owner.keyboard.press('Escape');
  await owner.keyboard.press('Escape');
  const order = (page: Page) =>
    page.evaluate(() => {
      const z = (node: Element | null | undefined) => Number(node ? getComputedStyle(node).zIndex : NaN);
      const sticky = document.querySelector('.world > .sticky');
      const shape = document.querySelector('.world > .item-mark .shape')?.closest('svg');
      return z(shape) > z(sticky) ? 'shape in front' : 'sticky in front';
    });
  await expect.poll(() => order(owner)).toBe('sticky in front');
  await expect(other.locator('.world > .sticky')).toHaveText(['On top']);
  await expect.poll(() => order(other)).toBe('sticky in front');

  await owner.mouse.click(580, 300);
  await owner.getByRole('button', { name: 'Bring to front' }).click();
  await expect.poll(() => order(owner)).toBe('shape in front');
  await expect.poll(() => order(other)).toBe('shape in front');
  // Where they overlap, the shape is what a press now reaches.
  expect(await owner.evaluate(() => document.elementFromPoint(720, 440)?.closest('[data-item]')?.classList.contains('shape'))).toBe(true);

  await owner.keyboard.press('Escape');
  await owner.keyboard.press('Control+z');
  await expect.poll(() => order(owner)).toBe('sticky in front');
  await expect.poll(() => order(other)).toBe('sticky in front');
});

test('someone reading a page still gets ticks while another person adds a page, and the new page waits for the board', async ({ browser }) => {
  const owner = await account(browser, 'Ada');
  await owner.getByRole('button', { name: 'New surface' }).click();
  await owner.getByRole('button', { name: /^Brainstorm/ }).click();
  await ready(owner);
  const link = await shareLink(owner, 'Can edit');
  const other = await account(browser, 'Bea');
  await other.goto(link);
  await ready(other);
  await other.locator('.card').click();
  await reading(other);

  await owner.mouse.click(700, 120);
  await owner.keyboard.press('n');
  await expect(owner.locator('.card')).toHaveCount(2);
  await owner.keyboard.press('Escape');
  await owner.getByRole('link', { name: 'Open Faster first ten minutes' }).click();
  await reading(owner);
  const todos = (page: Page) => page.locator('.card.is-open .li.is-todo');
  await todos(owner).first().locator('.check').click();
  await expect(todos(owner).first()).toHaveClass(/is-done/);

  // Still reading, Bea gets the tick, and her own reaches Ada; the new page is not taken down around her.
  await expect(todos(other).first()).toHaveClass(/is-done/);
  await expect(other.locator('html')).toHaveClass(/is-reading-page/);
  await todos(other).nth(1).locator('.check').click();
  await expect(todos(owner).nth(1)).toHaveClass(/is-done/);

  // Back on the board, the new page is there for her, and nothing she wrote took it away from Ada.
  await other.keyboard.press('Escape');
  await other.keyboard.press('Escape');
  await other.waitForFunction(() => !document.documentElement.classList.contains('is-reading-page'));
  await expect(other.locator('.card')).toHaveCount(2);
  await expect(owner.locator('.card')).toHaveCount(2);
});

test('a page deleted while someone writes in it sends them to the board, and Restore brings it back with their words and its boards', async ({ browser }) => {
  const owner = await account(browser, 'Ada');
  await owner.getByRole('button', { name: 'New surface' }).click();
  await owner.getByRole('button', { name: /^Project plan/ }).click();
  await ready(owner);
  const link = await shareLink(owner, 'Can edit');
  const other = await account(browser, 'Bea');
  await other.goto(link);
  await ready(other);
  await owner.locator('.card').click();
  await reading(owner);
  const line = (page: Page) => page.locator('.card.is-open .sheet > .meta');
  await line(owner).click();
  await owner.keyboard.press('End');
  await owner.keyboard.type(', kept by Ada');
  await owner.keyboard.press('Escape');
  await owner.keyboard.press('Alt+KeyB');
  await owner.keyboard.type('Sketch board');
  await owner.keyboard.press('Escape');
  const boards = (page: Page) => page.locator('.card.is-open .board-block-title');

  await other.locator('.card').click();
  await reading(other);
  await expect(line(other)).toContainText('kept by Ada');
  await expect(boards(other)).toHaveText(['Sketch board']);
  await other.getByRole('button', { name: 'More', exact: true }).click();
  await other.getByRole('menu', { name: 'Page' }).getByRole('menuitem', { name: 'Delete page' }).click();
  await other.getByRole('dialog').getByRole('button', { name: 'Delete page' }).click();

  await owner.waitForFunction(() => !document.documentElement.classList.contains('is-reading-page'));
  await expect(owner.getByRole('status')).toContainText('Bea deleted this page');
  await expect(owner.locator('.card')).toHaveCount(0);
  await owner.getByRole('button', { name: 'Restore' }).click();
  await expect(owner.locator('.card')).toHaveCount(1);
  await expect(other.locator('.card')).toHaveCount(1);
  await owner.locator('.card').click();
  await reading(owner);
  await expect(line(owner)).toHaveText('March to April, kept by Ada');
  await expect(boards(owner)).toHaveText(['Sketch board']);
  await other.locator('.card').click();
  await reading(other);
  await expect(line(other)).toHaveText('March to April, kept by Ada');
  await expect(boards(other)).toHaveText(['Sketch board']);
});

test("Delete row from a table menu opened before someone else's change takes the whole row, words and all, for both", async ({ browser }) => {
  const owner = await account(browser, 'Ada');
  await owner.getByRole('button', { name: 'New surface' }).click();
  await owner.getByRole('button', { name: /^Project plan/ }).click();
  await ready(owner);
  const link = await shareLink(owner, 'Can edit');
  const other = await account(browser, 'Bea');
  await other.goto(link);
  await ready(other);
  for (const page of [owner, other]) {
    await page.locator('.card').click();
    await reading(page);
  }
  const scope = (page: Page) => page.locator('.card.is-open .table-block').first();
  const milestones = (page: Page) => page.locator('.card.is-open .table-block').nth(1);
  const scopeRows = await scope(owner).locator('tr').count();
  await expect(milestones(other).locator('tr')).toHaveCount(4);
  const doomed = await milestones(owner).locator('tr').nth(1).locator('td').first().innerText();

  // Ada opens the menu on a row; Bea then adds a row to the other table, which redraws Ada's page under the menu.
  await milestones(owner).locator('tr').nth(1).locator('.cell').first().click({ button: 'right' });
  await scope(other).locator('tr').nth(1).locator('.cell').first().click({ button: 'right' });
  await other.locator('.table-menu').getByRole('menuitem', { name: 'Insert row below' }).click();
  await expect(scope(owner).locator('tr')).toHaveCount(scopeRows + 1);

  await owner.locator('.table-menu').getByRole('menuitem', { name: 'Delete row' }).click();
  for (const page of [owner, other]) {
    await expect(milestones(page).locator('tr')).toHaveCount(3);
    await expect(milestones(page)).not.toContainText(doomed);
  }
});

test('a session that ends while a surface is open says to sign in again, not that access has gone', async ({ browser }) => {
  const owner = await account(browser, 'Ada');
  const routed: { close: () => Promise<void> }[] = [];
  await owner.routeWebSocket(/\/rooms\//, (socket) => {
    const server = socket.connectToServer();
    routed.push({ close: async () => (await Promise.all([socket.close({ code: 4401, reason: 'expired' }), server.close()]), undefined) });
  });
  await owner.getByRole('button', { name: 'New surface' }).click();
  await owner.getByRole('button', { name: 'Blank surface' }).click();
  await ready(owner);
  const surface = new URL(owner.url()).pathname;
  // Signed out elsewhere: the next note the tab asks for is refused as signed out.
  await owner.context().clearCookies();
  for (const socket of routed.splice(0)) await socket.close();
  await expect(owner.locator('.surface-failed')).toContainText('You were signed out. Sign in again to carry on.');
  await expect(owner.locator('.surface-failed').getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', `/sign-in?next=${encodeURIComponent(surface)}`);
});
