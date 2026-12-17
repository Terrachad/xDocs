import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { TEMPLATE_NAMES, TEMPLATE_ORDER, type Template } from '../src/lib/templates';

const ready = (page: Page) =>
  page.waitForFunction(() => document.querySelector('.surface-host .viewport') && !document.documentElement.classList.contains('is-loading'));

async function signUp(page: Page) {
  await page.goto('/sign-in?mode=create');
  await page.getByLabel('Name').fill('Template Tester');
  await page.getByLabel('Email').fill(`templates-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`);
  await page.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/surfaces');
}

async function fromTemplate(page: Page, template: Template) {
  await page.goto('/surfaces');
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.locator(`[data-template="${template}"]`).first().click();
  await expect(page).toHaveURL(/\/s\/\w+$/);
  await ready(page);
}

type Shape = { pages: number; items: number; links: number; stickies: number };
const shapeOf = (page: Page) =>
  page.evaluate((): Shape => {
    type Item = { type: string };
    const host = document.querySelector('.surface-host') as HTMLElement & { surfaceDoc: () => { cards: Record<string, unknown>; spaces: Record<string, { items: Item[] }> } };
    const doc = host.surfaceDoc();
    const root = doc.spaces.root?.items ?? [];
    const all = Object.values(doc.spaces).flatMap((space) => space.items);
    return { pages: Object.keys(doc.cards).length, items: all.length, links: root.filter((item) => item.type === 'link').length, stickies: all.filter((item) => item.type === 'sticky').length };
  });

test('every template opens whole: its name, a card for each page, what is on its board, a first page with words, and no errors', async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await signUp(page);
  for (const template of TEMPLATE_ORDER) {
    await fromTemplate(page, template);
    await expect(page.getByRole('heading', { level: 1, name: TEMPLATE_NAMES[template] }), template).toBeVisible();
    const shape = await shapeOf(page);
    expect(shape.items, `${template}: things on its boards`).toBeGreaterThan(0);
    expect(shape.pages, `${template}: pages`).toBeGreaterThan(0);
    await expect(page.locator('.world .card'), `${template}: page cards`).toHaveCount(shape.pages);
    if (shape.links) expect(await page.locator('.marks .link').count(), `${template}: connectors drawn`).toBeGreaterThan(0);
    if (shape.stickies) expect(await page.locator('.sticky').count(), `${template}: stickies drawn`).toBeGreaterThan(0);
    await page.locator('.world .card').first().click();
    await page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));
    await expect(page.locator('.sheet h1').first(), `${template}: first page title`).not.toBeEmpty();
    expect(await page.locator('.sheet > [data-block]').count(), `${template}: first page words`).toBeGreaterThan(2);
  }
  expect(errors).toEqual([]);
});

test("a template's page exports as Markdown with the line under its title, its tables and its boards", async ({ page }) => {
  await signUp(page);
  const exported = async () => {
    await page.locator('.world .card').first().click();
    await page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));
    await page.getByRole('button', { name: 'More', exact: true }).click();
    const menu = page.getByRole('menu', { name: 'Page' });
    const [download] = await Promise.all([page.waitForEvent('download'), menu.getByRole('menuitem', { name: 'Export as Markdown' }).click()]);
    return readFile((await download.path())!, 'utf8');
  };

  await fromTemplate(page, 'plan');
  const plan = await exported();
  expect(plan).toMatch(/^# .+\n\n_.+_\n/);
  expect(plan).toMatch(/^\| In \| Out \|$/m);
  expect(plan).toMatch(/^\| --- \| --- \|$/m);

  await fromTemplate(page, 'sprint');
  expect(await exported()).toMatch(/^\[Board: .+\]$/m);
});
