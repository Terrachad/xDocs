import { expect, test, type Page } from '@playwright/test';

const ready = (page: Page) =>
  page.waitForFunction(() => document.querySelector('.surface-host .viewport') && !document.documentElement.classList.contains('is-loading'));

async function signUp(page: Page) {
  await page.goto('/sign-in?mode=create');
  await page.getByLabel('Name').fill('Home Tester');
  await page.getByLabel('Email').fill(`home-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`);
  await page.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/surfaces');
}

test('home shows a miniature of each surface, and the owner renames and deletes them', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await expect(page).toHaveURL(/\/s\//);
  await ready(page);
  const surface = new URL(page.url()).pathname;

  // Rename by typing over the board's title.
  const title = page.getByRole('heading', { name: 'Untitled surface', level: 1 });
  await title.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Trip to Milan');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Trip to Milan', level: 1 })).toBeVisible();

  await page.keyboard.press('s');
  await page.mouse.click(900, 520);
  await page.keyboard.type('Book the train');
  await page.keyboard.press('Escape');

  await page.locator('.wordmark').click();
  await expect(page).toHaveURL('/surfaces');
  await expect.poll(async () => {
    await page.reload();
    return page.locator(`a[href="${surface}"] svg`).count();
  }).toBe(1);
  await expect(page.locator(`a[href="${surface}"]`)).toContainText('Trip to Milan');

  await page.getByRole('button', { name: 'Options for Trip to Milan' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('dialog', { name: 'Delete “Trip to Milan”?' }).getByRole('button', { name: 'Delete surface' }).click();
  await expect(page.locator(`a[href="${surface}"]`)).toHaveCount(0);
  const response = await page.goto(surface);
  expect(response?.status()).toBe(404);
});

test('templates start surfaces; home finds, pins, renames and copies them', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: /^Team meeting/ }).click();
  await expect(page).toHaveURL(/\/s\//);
  await ready(page);
  await expect(page.locator('.chrome .place')).toHaveText('Team meeting');
  await expect(page.locator('.label .t')).toHaveText('Weekly product sync');
  await expect(page.locator('.world > .sticky').first()).toHaveText('Dark mode for the editor');
  await page.locator('.card').click();
  await page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));
  await expect(page.locator('.card.is-open .li.is-number')).toHaveCount(3);
  await expect(page.locator('.card.is-open .li.is-todo').first()).toHaveText('Lea merges search indexing by Wednesday');

  await page.goto('/surfaces');
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: /^Project plan/ }).click();
  await ready(page);
  await page.locator('.card').click();
  await page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));
  await expect(page.locator('.card.is-open .table-block')).toHaveCount(2);

  await page.goto('/surfaces');
  const titles = page.locator('ul > li a[href^="/s/"]');
  await expect(titles).toHaveCount(2);
  await page.getByRole('searchbox', { name: 'Find a surface by name' }).fill('plan');
  await expect(titles).toHaveCount(1);
  await expect(titles).toContainText('Project plan');
  await page.getByRole('searchbox', { name: 'Find a surface by name' }).fill('');

  // Pinned surfaces come first, whatever the order.
  await page.getByRole('button', { name: 'Options for Team meeting' }).click();
  await page.getByRole('menuitem', { name: 'Pin to the top' }).click();
  await expect(titles.first()).toContainText('Team meeting');
  await expect(page.getByRole('heading', { name: 'Pinned', level: 2 })).toBeVisible();

  await page.getByRole('button', { name: 'Options for Team meeting' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByRole('textbox', { name: 'Surface name' }).fill('Team sync');
  await page.keyboard.press('Enter');
  await expect(titles.first()).toContainText('Team sync');

  // A copy carries the original's pages, words and tables, under its own name.
  await page.getByRole('button', { name: 'Options for Project plan' }).click();
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();
  await expect(page).toHaveURL(/\/s\/\w+$/);
  await ready(page);
  await expect(page.locator('.chrome .place')).toHaveText('Project plan copy');
  await expect(page.getByRole('status')).toHaveText('This is your copy. Comments stay with the original.');
  await page.locator('.card').click();
  await page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));
  await expect(page.locator('.card.is-open .table-block').nth(1)).toContainText('Design agreed');
  await page.goto('/surfaces');
  await expect(titles).toHaveCount(3);

  // A name given on the list is the name inside.
  await titles.filter({ hasText: 'Team sync' }).click();
  await ready(page);
  await expect(page.locator('.chrome .place')).toHaveText('Team sync');
  await expect(page).toHaveTitle(/^Team sync/);

  // Looking at a surface does not make it recent; only changing it does.
  await page.goto('/surfaces');
  const order = async () => (await titles.allTextContents()).map((text) => text.trim());
  const before = await order();
  await titles.nth(before.findIndex((text) => text.startsWith('Project plan') && !text.includes('copy'))).click();
  await ready(page);
  await page.waitForTimeout(1500);
  await page.goto('/surfaces');
  expect(await order()).toEqual(before);
});

test('your surfaces show as a list or as tiles, kept for next time, with Colour among the controls and no foot', async ({ page }) => {
  await signUp(page);
  for (const template of [/^Team meeting/, /^Project plan/]) {
    await page.getByRole('button', { name: 'New surface' }).click();
    await page.getByRole('button', { name: template }).click();
    await expect(page).toHaveURL(/\/s\//);
    await ready(page);
    await page.goto('/surfaces');
  }
  const list = page.getByRole('group', { name: 'Show surfaces as' });
  await expect(list.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'true');
  await list.getByRole('button', { name: 'Tiles' }).click();
  await expect(list.getByRole('button', { name: 'Tiles' })).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(page.getByRole('group', { name: 'Show surfaces as' }).getByRole('button', { name: 'Tiles' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('ul > li a[href^="/s/"]')).toHaveCount(2);

  await expect(page.getByRole('switch', { name: 'Colour' })).toBeVisible();
  await expect(page.locator('footer.page-foot')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'About xDocs' })).toHaveCount(0);
});

test('a new list says how to start; names sort as people count, and someone it is shared with shows, pins and leaves it on their own list', async ({ page, browser }) => {
  await signUp(page);
  await expect(page.getByText('Nothing here yet. Start with a blank surface, or one of the templates.')).toBeVisible();
  const named = async (who: Page, name: string) => {
    await who.goto('/surfaces');
    await who.getByRole('button', { name: 'New surface' }).click();
    await who.getByRole('button', { name: 'Blank surface' }).click();
    await expect(who).toHaveURL(/\/s\//);
    await ready(who);
    await who.getByRole('heading', { name: 'Untitled surface', level: 1 }).click();
    await who.keyboard.press('Control+a');
    await who.keyboard.type(name);
    await who.keyboard.press('Enter');
    await expect(who.getByRole('heading', { name, level: 1 })).toBeVisible();
    return new URL(who.url()).pathname;
  };
  for (const name of ['Plan 10', 'Plan 1']) await named(page, name);
  const shared = await named(page, 'Plan 2');
  await page.locator('.share-button').click();
  const dialog = page.getByRole('dialog', { name: 'Share' });
  await dialog.getByRole('button', { name: /^Copy link$|^Copied$/ }).click();
  await expect(dialog.getByLabel('Share link')).toHaveValue(/\/join\/\w+$/);
  const link = await dialog.getByLabel('Share link').inputValue();

  await page.goto('/surfaces');
  // Chosen again until the list has come to life in the browser.
  await expect(async () => {
    await page.getByLabel('Sort by').selectOption('name');
    await expect(page.locator('a[href^="/s/"]')).toContainText(['Plan 1', 'Plan 2', 'Plan 10'], { timeout: 1000 });
  }).toPass();

  const member = await (await browser.newContext()).newPage();
  await signUp(member);
  await member.goto(link);
  await expect(member).toHaveURL(shared);
  const mine = await named(member, 'Mine');
  await member.goto('/surfaces');
  const cards = member.locator('a[href^="/s/"]');
  await expect(cards).toHaveCount(2);
  await expect(async () => {
    await member.getByLabel('Show', { exact: true }).selectOption('shared');
    await expect(cards).toHaveCount(1, { timeout: 1000 });
  }).toPass();
  await expect(member.locator(`a[href="${shared}"]`)).toContainText('Can view');
  await member.getByLabel('Show', { exact: true }).selectOption('mine');
  await expect(cards).toHaveCount(1);
  await expect(member.locator(`a[href="${mine}"]`)).toBeVisible();
  await member.getByLabel('Show', { exact: true }).selectOption('all');

  // Their pin is theirs: the owner's list does not move.
  await member.getByRole('button', { name: 'Options for Plan 2' }).click();
  await member.getByRole('menuitem', { name: 'Pin to the top' }).click();
  await expect(member.getByRole('heading', { name: 'Pinned' })).toBeVisible();
  await expect(cards.first()).toHaveAttribute('href', shared);
  await member.reload();
  await expect(cards.first()).toHaveAttribute('href', shared);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Pinned' })).toHaveCount(0);

  await member.getByRole('button', { name: 'Options for Plan 2' }).click();
  await member.getByRole('menuitem', { name: 'Leave' }).click();
  await member.getByRole('dialog', { name: 'Leave “Plan 2”?' }).getByRole('button', { name: 'Leave surface' }).click();
  await expect(member.locator(`a[href="${shared}"]`)).toHaveCount(0);
  expect((await member.goto(shared))?.status()).toBe(404);
  await member.context().close();
});
