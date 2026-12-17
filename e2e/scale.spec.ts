import { expect, test, type Page } from '@playwright/test';
import { flatten, type Json } from '../src/features/surface/records';
import { writeIntoRoom } from './sync-helpers';

// A big board: a thousand stickies, two hundred connectors and twenty boards inside it, written straight into
// the room as another client would, then opened, moved around, changed by someone else, and moved all at once.

const ready = (page: Page) =>
  page.waitForFunction(() => document.querySelector('.surface-host .viewport') && !document.documentElement.classList.contains('is-loading'), null, {
    timeout: 30_000,
  });

function bigBoard(title: string) {
  type Item = Record<string, Json>;
  const items: Item[] = [];
  const spaces: Record<string, { id: string; title: string; items: Item[]; frame?: Item }> = {};
  for (let i = 0; i < 1000; i += 1) {
    items.push({ id: `s-${i}`, type: 'sticky', x: (i % 40) * 220, y: Math.floor(i / 40) * 220, size: 180, text: `Note ${i}`, color: ['lemon', 'mint', 'sky', 'rose'][i % 4]! });
  }
  for (let i = 0; i < 200; i += 1) items.push({ id: `l-${i}`, type: 'link', style: 'straight', from: { item: `s-${i}` }, to: { item: `s-${i + 1}` }, label: '' });
  for (let i = 0; i < 20; i += 1) {
    const space = `b-${i}`;
    spaces[space] = {
      id: space,
      title: `Board ${i}`,
      items: Array.from({ length: 5 }, (_, j) => ({ id: `s-${i}-${j}`, type: 'sticky', x: j * 220, y: 0, size: 180, text: `Inside ${i}.${j}`, color: 'mint' })),
      frame: { x: 0, y: 0, w: 1200, h: 700 },
    };
    items.push({ id: `i-${i}`, type: 'board', x: (i % 10) * 900, y: 6000 + Math.floor(i / 10) * 700, w: 800, h: 560, space, title: `Board ${i}` });
  }
  const doc = { pages: [], cards: {}, pageMarks: {}, spaces: { root: { id: 'root', title, items }, ...spaces } };
  return [...flatten(doc as never)] as [string, Json][];
}

test('a board of a thousand stickies opens in seconds, pans at frame rate, takes others’ changes fast, and moves all at once', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/sign-in?mode=create');
  await page.getByLabel('Name').fill('Scale Tester');
  await page.getByLabel('Email').fill(`scale-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`);
  await page.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/surfaces');
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  const id = new URL(page.url()).pathname.split('/')[2]!;
  await writeIntoRoom(id, bigBoard('Untitled surface'), {});

  // Opened: ready within five seconds of the page starting to load (the route is already compiled).
  await page.reload();
  await ready(page);
  const openedIn = await page.evaluate(() => performance.now());
  expect(openedIn).toBeLessThan(5000);
  await expect(page.locator('.world:not(.is-space) > .sticky')).toHaveCount(1000);
  await expect(page.locator('.world:not(.is-space) > .board-card')).toHaveCount(20);
  expect(await page.locator('.marks .link').count()).toBe(200);

  // Panned by the wheel: the median frame keeps up with the screen.
  await page.mouse.move(900, 450);
  await page.evaluate(() => {
    const w = window as Window & { frames_?: number[]; framing?: boolean };
    w.frames_ = [];
    w.framing = true;
    const step = (t: number) => {
      w.frames_!.push(t);
      if (w.framing) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  for (let i = 0; i < 60; i += 1) await page.mouse.wheel(i % 20 < 10 ? 30 : -30, 20);
  const frames = await page.evaluate(() => {
    const w = window as Window & { frames_?: number[]; framing?: boolean };
    w.framing = false;
    const t = w.frames_!;
    return t.slice(1).map((v, i) => v - t[i]!).sort((a, b) => a - b);
  });
  expect(frames.length).toBeGreaterThan(20);
  expect(frames[Math.floor(frames.length / 2)]!).toBeLessThan(20);

  // Someone else's change shows within half a second of being made.
  const other = await page.context().newPage();
  await other.goto(page.url());
  await ready(other);
  await page.bringToFront();
  const cards = await page.locator('.world > .card').count();
  const sent = Date.now();
  await other.keyboard.press('n');
  await page.waitForFunction((n) => document.querySelectorAll('.world > .card').length > n, cards, { polling: 'raf', timeout: 10_000 });
  expect(Date.now() - sent).toBeLessThan(500);
  await other.close();

  // Everything picked and moved: the move is drawn within a second.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+a');
  await expect(page.locator('.world:not(.is-space) > .sticky.is-selected')).toHaveCount(1000);
  const left = () => page.evaluate(() => document.querySelector('.world:not(.is-space) > .sticky')!.getBoundingClientRect().left);
  const before = await left();
  const moved = Date.now();
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction((x) => document.querySelector('.world:not(.is-space) > .sticky')!.getBoundingClientRect().left !== x, before, { polling: 'raf' });
  expect(Date.now() - moved).toBeLessThan(1000);
});
