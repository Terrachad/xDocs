import { expect, test, type Frame, type Page } from '@playwright/test';
import { signCallPass, signMeetingDeleted } from '../src/lib/call-pass';

// A surface as a MeetSphere call shows it: in a frame, in call mode. The test server lets the app's own pages
// stand in for the call.

async function signUp(page: Page) {
  await page.goto('/sign-in?mode=create');
  await page.getByLabel('Name').fill('Call Tester');
  await page.getByLabel('Email').fill(`call-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`);
  await page.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/surfaces');
}

async function inCall(page: Page): Promise<Frame> {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: /^Brainstorm/ }).click();
  await expect(page).toHaveURL(/\/s\/\w+$/);
  const address = `${page.url()}?call=1`;
  await page.goto('/manifest.webmanifest');
  await page.evaluate((src) => {
    document.body.replaceChildren();
    // What the board tells the page around it, as MeetSphere hears it.
    const heard: unknown[] = [];
    Object.assign(window, { heard });
    window.addEventListener('message', (event) => heard.push(event.data));
    const frame = document.createElement('iframe');
    frame.src = src;
    frame.style.cssText = 'position:fixed;inset:0;width:1100px;height:640px;border:0';
    document.body.append(frame);
  }, address);
  await expect.poll(() => page.frames().some((frame) => frame.url().includes('call=1'))).toBe(true);
  const frame = page.frames().find((entry) => entry.url().includes('call=1'))!;
  await frame.waitForFunction(() => document.querySelector('.surface-host .viewport') && !document.documentElement.classList.contains('is-loading'));
  await expect(frame.locator('html')).toHaveClass(/in-call/);
  return frame;
}

const places = (frame: Frame) =>
  frame.evaluate(() => {
    const host = document.querySelector('.surface-host') as HTMLElement & { surfaceDoc: () => { spaces: { root: { items: { id: string; type: string; x: number; y: number }[] } } } };
    return Object.fromEntries(host.surfaceDoc().spaces.root.items.filter((item) => item.type === 'sticky').map((item) => [item.id, item.x]));
  });

test('a board in a call tells the call page it is open, once it is, and that it is theirs for good', async ({ page }) => {
  await inCall(page);
  const opened = () => page.evaluate(() => (window as unknown as { heard: { type?: string }[] }).heard.filter((data) => data?.type === 'xdocs:board-open'));
  await expect.poll(opened).toEqual([{ type: 'xdocs:board-open', until: null }]);
});

test('a board in a call takes the keys once pressed: everything picked moves together, and a small move stays', async ({ page }) => {
  const frame = await inCall(page);
  await frame.locator('.viewport').click({ position: { x: 1000, y: 140 } });
  await page.keyboard.press('Control+a');
  const stickies = frame.locator('.world > .sticky');
  const count = await stickies.count();
  await expect(frame.locator('.world > .sticky.is-selected')).toHaveCount(count);

  const before = await places(frame);
  const box = (await stickies.first().boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(1500);
  const after = await places(frame);
  for (const id of Object.keys(before)) expect(after[id]!).toBeGreaterThan(before[id]! + 20);

  // A move of a few pixels is a move, not a return to where it began.
  await page.keyboard.press('Escape');
  const start = await places(frame);
  const small = (await stickies.first().boundingBox())!;
  await page.mouse.move(small.x + small.width / 2, small.y + small.height / 2);
  await page.mouse.down();
  await page.mouse.move(small.x + small.width / 2 + 8, small.y + small.height / 2, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(800);
  const end = await places(frame);
  const moved = Object.keys(start).filter((id) => end[id]! > start[id]! + 5);
  expect(moved).toHaveLength(1);
});

test("someone live in the call shows as the call's point where their pointer is, and goes back to a pointer when they leave", async ({ page, context }) => {
  const frame = await inCall(page);
  const address = frame.url();
  // A second person in the same call: a tab of the surface in call mode, under their own call identity.
  const other = await context.newPage();
  await other.addInitScript(() => window.sessionStorage.setItem('xdocs:call-identity', 'call-bea'));
  await other.goto(address);
  await other.waitForFunction(() => document.querySelector('.surface-host .viewport') && !document.documentElement.classList.contains('is-loading'));
  await other.mouse.move(600, 300);
  await other.mouse.move(640, 320, { steps: 4 });
  const pointer = frame.locator('.peer[data-call="call-bea"]');
  await expect(pointer).toHaveCount(1);
  await expect(pointer).not.toHaveClass(/is-live/);

  // The call names everyone in it with their voice, many times a second.
  const speak = () => page.evaluate(() => (document.querySelector('iframe') as HTMLIFrameElement).contentWindow!.postMessage({ type: 'meetsphere:voices', levels: { 'call-bea': 0.6 } }, location.origin));
  await speak();
  await expect(pointer).toHaveClass(/is-live/);
  await expect.poll(() => pointer.evaluate((el) => el.style.getPropertyValue('--voice'))).toBe('60%');
  // Named no more: after a moment, an ordinary pointer again.
  await expect(pointer).not.toHaveClass(/is-live/, { timeout: 4000 });
});

test('a board in a call follows the speaker when chosen, to what they have in view, and lets go at a move of its own', async ({ page, context }) => {
  const frame = await inCall(page);
  const address = frame.url();
  const other = await context.newPage();
  await other.setViewportSize({ width: 1100, height: 640 });
  await other.addInitScript(() => window.sessionStorage.setItem('xdocs:call-identity', 'call-bea'));
  await other.goto(address);
  await other.waitForFunction(() => document.querySelector('.surface-host .viewport') && !document.documentElement.classList.contains('is-loading'));

  // The middle of what each has in view, in the board's own pixels.
  const centre = (where: Frame | Page) =>
    where.evaluate(() => {
      const found = (document.querySelector('.world') as HTMLElement).style.transform.match(/translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([-\d.]+)\)/)!;
      const [x, y, z] = [Number(found[1]), Number(found[2]), Number(found[3])];
      return { x: (innerWidth / 2 - x) / z, y: (innerHeight / 2 - y) / z };
    });

  await page.evaluate(() => (document.querySelector('iframe') as HTMLIFrameElement).contentWindow!.postMessage({ type: 'meetsphere:speaker', identity: 'call-bea' }, location.origin));
  await frame.locator('.viewport').click({ position: { x: 1000, y: 140 } });
  await frame.getByRole('button', { name: 'More', exact: true }).click();
  const follow = frame.getByRole('menuitemcheckbox', { name: 'Follow the speaker' });
  await follow.click();
  await expect(follow).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');

  // Bea moves her view well to the side; ours goes there too.
  await other.keyboard.press('h');
  await other.mouse.move(900, 320);
  await other.mouse.down();
  await other.mouse.move(250, 320, { steps: 12 });
  await other.mouse.up();
  const theirs = await centre(other);
  await expect.poll(async () => Math.abs((await centre(frame)).x - theirs.x), { timeout: 8000 }).toBeLessThan(40);

  // A move of our own lets go.
  await page.mouse.move(600, 320);
  await page.mouse.wheel(0, 200);
  await expect(frame.getByRole('status')).toHaveText('Stopped following the speaker');
  await frame.getByRole('button', { name: 'More', exact: true }).click();
  await expect(frame.getByRole('menuitemcheckbox', { name: 'Follow the speaker' })).toHaveAttribute('aria-checked', 'false');
});

// The secret playwright.config.ts gives the test server, standing in for the one MeetSphere shares.
const CALL_SECRET = 'call-board-secret-for-local-runs-0123456789';
const passFor = (code: string, opener: boolean) =>
  signCallPass(
    { m: code, t: 'Weekly review', u: opener ? 'call-host' : 'call-guest', n: 'Call Tester', o: opener, e: Math.floor(Date.now() / 1000) + 600 },
    CALL_SECRET,
  );

test("a meeting's link opens its board for whoever was let in, asks the signed-out to sign in, and tells anyone else nothing", async ({ page, browser }) => {
  await signUp(page);
  const code = `rev-${Date.now().toString(36)}`;
  const opened = await (await page.request.post('/api/call-board', { data: { pass: await passFor(code, true) } })).json();
  expect(opened.role).toBe('owner');
  await page.goto(`/meeting/${code}`);
  await expect(page).toHaveURL(`/s/${opened.open}`);

  const other = await (await browser.newContext()).newPage();
  await other.goto(`/meeting/${code}`);
  await expect(other).toHaveURL(/\/sign-in\?next=%2Fmeeting%2Frev-/);
  // An account made from there comes back to the same link.
  await other.getByText('New here?').getByRole('link', { name: 'Make an account' }).click();
  await other.getByLabel('Name').fill('Someone Else');
  await other.getByLabel('Email').fill(`else-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`);
  await other.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await other.keyboard.press('Enter');
  await expect(other).toHaveURL(`/meeting/${code}`);
  const notice = other.getByRole('heading', { name: 'No board to open here' });
  await expect(notice).toBeVisible();
  await other.goto(`/meeting/none-${Date.now().toString(36)}`);
  await expect(notice).toBeVisible();
  expect((await other.goto('/meeting/Not-A-Code'))?.status()).toBe(404);

  // Someone in the call is let in as the board opens for them, and from then on the link opens it for them too.
  const joined = await (await other.request.post('/api/call-board', { data: { pass: await passFor(code, false) } })).json();
  expect(joined).toEqual({ open: opened.open, role: 'edit' });
  await other.goto(`/meeting/${code}`);
  await expect(other).toHaveURL(`/s/${opened.open}`);
  await other.context().close();
});

test('a board in a call on older code reloads its own frame once, the call page untouched, then says so', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: /^Brainstorm/ }).click();
  await expect(page).toHaveURL(/\/s\/\w+$/);
  const address = `${page.url()}?call=1`;
  await page.context().routeWebSocket(/\/rooms\//, (socket) => socket.close({ code: 4426, reason: 'outdated' }));
  await page.goto('/manifest.webmanifest');
  // Loads of the frame's page itself; a change of address inside the page is not one.
  let loads = 0;
  page.on('request', (request) => {
    if (request.resourceType() === 'document' && request.frame() !== page.mainFrame() && request.url().includes('call=1')) loads += 1;
  });
  await page.evaluate((src) => {
    (window as Window & { callPage?: boolean }).callPage = true;
    document.body.replaceChildren();
    const frame = document.createElement('iframe');
    frame.src = src;
    frame.style.cssText = 'position:fixed;inset:0;width:1100px;height:640px;border:0';
    document.body.append(frame);
  }, address);
  await expect.poll(() => loads, { timeout: 20_000 }).toBe(2);
  const frame = page.frames().find((entry) => entry.url().includes('call=1'))!;
  await expect(frame.locator('.surface-failed')).toContainText('xDocs has been updated. Reload to keep working.');
  expect(await page.evaluate(() => (window as Window & { callPage?: boolean }).callPage)).toBe(true);
  expect(loads).toBe(2);
});

test("a surface opened by its address in a call is open to the call only, and the meeting's own board stays", async ({ page, browser }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await expect(page).toHaveURL(/\/s\/\w+$/);
  const shown = new URL(page.url()).pathname;
  const byAddress = `call-${Date.now().toString(36)}`;
  const ownBoard = `own-${Date.now().toString(36)}`;
  const host = async (code: string, link?: string) =>
    (await page.request.post('/api/call-board', { data: { pass: await passFor(code, true), ...(link ? { link } : {}) } })).json();
  expect(await host(byAddress, page.url())).toMatchObject({ role: 'owner' });
  const own = (await host(ownBoard)).open as string;

  const other = await (await browser.newContext()).newPage();
  await signUp(other);
  for (const code of [byAddress, ownBoard]) {
    const joined = await (await other.request.post('/api/call-board', { data: { pass: await passFor(code, false) } })).json();
    expect(joined.role).toBe('edit');
  }
  await other.goto('/surfaces');
  await expect(other.locator(`a[href="${shown}"]`)).toHaveCount(1);
  await expect(other.locator(`a[href="/s/${own}"]`)).toHaveCount(1);
  // The board opened in the call says until when (what the call is told when it opens); the meeting's own, never.
  const until = async (path: string) => (await (await other.request.get(`/api/surfaces/${path.split('/').pop()}/sync`)).json()).until as string | null;
  const ends = Date.parse((await until(shown))!) - Date.now();
  expect(ends).toBeGreaterThan(0);
  expect(ends).toBeLessThanOrEqual(6000);
  expect(await until(own)).toBeNull();

  // The call is over (its access lasts 6 seconds in these tests, 12 hours on the site): the surface opened by its
  // address is closed to them again, everywhere; the meeting's own board stays theirs.
  await other.waitForTimeout(7000);
  await other.goto('/surfaces');
  await expect(other.locator(`a[href="${shown}"]`)).toHaveCount(0);
  await expect(other.locator(`a[href="/s/${own}"]`)).toHaveCount(1);
  expect((await other.goto(shown))?.status()).toBe(404);
  await other.goto(`/meeting/${byAddress}`);
  await expect(other.getByRole('heading', { name: 'No board to open here' })).toBeVisible();
  await other.goto(`/meeting/${ownBoard}`);
  await expect(other).toHaveURL(`/s/${own}`);
  await other.context().close();
});

test('a meeting MeetSphere deletes lets out everyone its calls let in, open tabs included; its owner and anyone let in otherwise stay', async ({ page, browser }) => {
  const ready = (person: Page) =>
    person.waitForFunction(() => document.querySelector('.surface-host .viewport') && !document.documentElement.classList.contains('is-loading'));
  await signUp(page);
  const code = `del-${Date.now().toString(36)}`;
  const own = (await (await page.request.post('/api/call-board', { data: { pass: await passFor(code, true) } })).json()).open as string;

  // Two people let in by the call: one only that way, with the board open; one who then opens a share link too.
  const caller = await (await browser.newContext()).newPage();
  const linked = await (await browser.newContext()).newPage();
  for (const person of [caller, linked]) {
    await signUp(person);
    const joined = await (await person.request.post('/api/call-board', { data: { pass: await passFor(code, false) } })).json();
    expect(joined).toEqual({ open: own, role: 'edit' });
  }
  await page.goto(`/s/${own}`);
  await ready(page);
  await page.locator('.share-button').click();
  const dialog = page.getByRole('dialog', { name: 'Share' });
  await dialog.getByRole('button', { name: /^Copy link$|^Copied$/ }).click();
  await expect(dialog.getByLabel('Share link')).toHaveValue(/\/join\/\w+$/);
  const link = await dialog.getByLabel('Share link').inputValue();
  await linked.goto(link);
  await expect(linked).toHaveURL(`/s/${own}`);
  await caller.goto(`/s/${own}`);
  await ready(caller);

  const deleted = async (secret: string) =>
    page.request.post('/api/call-board/meeting-deleted', {
      data: { note: await signMeetingDeleted({ k: 'meeting-deleted', m: code, e: Math.floor(Date.now() / 1000) + 60 }, secret) },
    });
  // Only MeetSphere, holding the shared secret, can say so; a call pass is not such a note.
  expect((await deleted('not-the-shared-secret-0123456789abcdef')).status()).toBe(403);
  const pass = await passFor(code, true);
  expect((await page.request.post('/api/call-board/meeting-deleted', { data: { note: pass } })).status()).toBe(403);
  await expect(caller.locator('.surface-failed')).toHaveCount(0);

  expect(await (await deleted(CALL_SECRET)).json()).toEqual({ ended: true, removed: 1 });
  await expect(caller.locator('.surface-failed')).toContainText('You no longer have access to this surface.');
  expect((await caller.goto(`/s/${own}`))?.status()).toBe(404);
  // Said again, there is nothing more to end.
  expect(await (await deleted(CALL_SECRET)).json()).toEqual({ ended: true, removed: 0 });

  // The link they opened themselves keeps them in; the owner keeps the board; the meeting's link leads nowhere.
  await linked.goto(`/s/${own}`);
  await ready(linked);
  await expect(linked.locator('.toolbar')).toBeVisible();
  await page.goto(`/meeting/${code}`);
  await expect(page.getByRole('heading', { name: 'No board to open here' })).toBeVisible();
  await page.goto('/surfaces');
  await expect(page.locator(`a[href="/s/${own}"]`)).toHaveCount(1);
  await caller.context().close();
  await linked.context().close();
});
