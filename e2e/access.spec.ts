import fs from 'node:fs';
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';

// What each of a surface's addresses answers to someone who may not use it: nobody signed in, someone with no
// access at all, and someone who may only look. Each is asked directly, as a script would, not through the app.

const png = fs.readFileSync('e2e/fixtures/gradient.png');
const ready = (page: Page) =>
  page.waitForFunction(() => document.querySelector('.surface-host .viewport') && !document.documentElement.classList.contains('is-loading'));

async function account(browser: Browser, name: string) {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/sign-in?mode=create');
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Email').fill(`${name.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`);
  await page.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/surfaces');
  return page;
}

/** Seven stickers, which a blank surface's miniature never shows. */
const scribble = { w: 100, h: 100, shapes: Array.from({ length: 7 }, (_, i) => ({ k: 'sticker', x: i * 12, y: 10, w: 8, h: 8 })) };

test("a surface's addresses answer a stranger as if it were not there, the signed-out with sign in, and a viewer reads but changes nothing", async ({
  browser,
}) => {
  const owner = await account(browser, 'Owner');
  await owner.getByRole('button', { name: 'New surface' }).click();
  await owner.getByRole('button', { name: 'Blank surface' }).click();
  await expect(owner).toHaveURL(/\/s\//);
  await ready(owner);
  const id = new URL(owner.url()).pathname.split('/')[2];
  const api = `/api/surfaces/${id}`;
  const upload = (request: APIRequestContext) => request.post(`${api}/images`, { data: png, headers: { 'content-type': 'image/png' } });
  const uploaded = await upload(owner.request);
  expect(uploaded.status()).toBe(200);
  const image = (await uploaded.json()).src as string;
  expect(image).toMatch(new RegExp(`^${api}/images/[0-9a-f]{64}$`));
  const started = await owner.request.post(`${api}/comments`, {
    data: { action: 'start', anchor: { kind: 'board', space: 'root', x: 10, y: 10 }, body: 'Only for people let in' },
  });
  const threadId = (await started.json()).threadId as string;

  // Nobody signed in.
  const nobody = await (await browser.newContext()).request;
  for (const [method, path] of [
    ['get', `${api}/sync`],
    ['get', `${api}/comments`],
    ['get', image],
    ['post', `${api}/images`],
    ['post', `${api}/preview`],
    ['post', `${api}/comments`],
    ['post', `${api}/figjam`],
  ] as const) {
    const response = method === 'get' ? await nobody.get(path) : await nobody.post(path, { data: {} });
    expect(response.status(), `${method} ${path}`).toBe(401);
  }

  // Someone with an account and no access: nothing there to find.
  const stranger = await account(browser, 'Stranger');
  expect((await stranger.goto(`/s/${id}`))?.status()).toBe(404);
  expect((await stranger.request.get(`${api}/sync`)).status()).toBe(403);
  expect((await stranger.request.get(`${api}/comments`)).status()).toBe(404);
  expect((await stranger.request.get(image)).status()).toBe(404);
  expect((await upload(stranger.request)).status()).toBe(400);
  expect((await stranger.request.post(`${api}/comments`, { data: { action: 'reply', threadId, body: 'Let me in' } })).status()).toBe(403);
  expect((await stranger.request.post(`${api}/figjam`, { data: { url: 'https://www.figma.com/board/abc/x' } })).status()).toBe(403);
  // Answered as any picture is, so it says nothing about the surface, and kept nowhere.
  expect((await stranger.request.post(`${api}/preview`, { data: scribble })).status()).toBe(204);

  // Someone with a view link: reads the surface, its comments and its images, and changes none of them.
  await owner.locator('.share-button').click();
  const dialog = owner.getByRole('dialog', { name: 'Share' });
  await dialog.getByRole('radiogroup', { name: 'What people with the link can do' }).getByRole('radio', { name: 'Can view' }).click();
  await dialog.getByRole('button', { name: /^Copy link$|^Copied$/ }).click();
  await expect(dialog.getByLabel('Share link')).toHaveValue(/\/join\/\w+$/);
  const link = await dialog.getByLabel('Share link').inputValue();
  const viewer = await account(browser, 'Viewer');
  await viewer.goto(link);
  await expect(viewer).toHaveURL(`/s/${id}`);
  await ready(viewer);
  expect((await (await viewer.request.get(`${api}/sync`)).json()).access).toBe('view');
  expect((await (await viewer.request.get(`${api}/comments`)).json()).threads).toHaveLength(1);
  expect((await viewer.request.get(image)).status()).toBe(200);
  expect((await upload(viewer.request)).status()).toBe(400);
  expect((await viewer.request.post(`${api}/comments`, { data: { action: 'reply', threadId, body: 'Me too' } })).status()).toBe(403);
  expect((await viewer.request.post(`${api}/figjam`, { data: { url: 'https://www.figma.com/board/abc/x' } })).status()).toBe(403);
  expect((await viewer.request.post(`${api}/preview`, { data: scribble })).status()).toBe(204);

  // Neither picture reached the owner's list, and the thread has its one comment.
  await owner.goto('/surfaces');
  await expect(owner.locator(`a[href="/s/${id}"]`)).toHaveCount(1);
  await expect(owner.locator(`a[href="/s/${id}"] circle`)).toHaveCount(0);
  const threads = (await (await owner.request.get(`${api}/comments`)).json()).threads as { comments: unknown[] }[];
  expect(threads[0]?.comments).toHaveLength(1);
  for (const page of [owner, stranger, viewer]) await page.context().close();
});
