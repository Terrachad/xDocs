import { expect, test, type Browser, type Page } from '@playwright/test';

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

/** A surface with one page that says something, open on that page. */
async function pageWithWords(page: Page) {
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  await page.keyboard.press('n');
  await page.locator('.card').click();
  await reading(page);
  await page.waitForTimeout(900);
  await page.keyboard.type('Review');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Read this sentence twice please');
  return page.locator('.card.is-open .sheet > p:not(.meta)').first();
}

/** Selects one word of a text element by its offset. */
const selectWords = (page: Page, selector: string, start: number, end: number) =>
  page.evaluate(
    ([sel, a, b]) => {
      const el = document.querySelector(sel as string)!;
      const node = el.firstChild!;
      const range = document.createRange();
      range.setStart(node, a as number);
      range.setEnd(node, b as number);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(range);
    },
    [selector, start, end],
  );

const marks = (page: Page) => page.evaluate(() => (CSS.highlights.get('xdocs-comment') as Highlight | undefined)?.size ?? 0);

async function linkFor(page: Page, role: 'Can view' | 'Can comment', previous = '') {
  await page.locator('.share-button').click();
  const dialog = page.getByRole('dialog', { name: 'Share' });
  await dialog.getByRole('radiogroup', { name: 'What people with the link can do' }).getByRole('radio', { name: role }).click();
  // A link is made when Copy link is pressed, not when its role is chosen.
  await dialog.getByRole('button', { name: /^Copy link$|^Copied$/ }).click();
  await expect(dialog.getByLabel('Share link')).toHaveValue(/\/join\/\w+$/);
  // Each role has its own link; wait for this one, not the one shown before.
  if (previous) await expect(dialog.getByLabel('Share link')).not.toHaveValue(previous);
  const link = await dialog.getByLabel('Share link').inputValue();
  await dialog.getByRole('button', { name: 'Close' }).click();
  return link;
}

test('a comment on words: posted, replied to, resolved, and kept after a reload', async ({ browser }) => {
  const page = await account(browser, 'Ada');
  await pageWithWords(page);
  await selectWords(page, '.card.is-open .sheet > p:not(.meta)', 10, 18);
  await page.locator('.format-bar').getByRole('button', { name: 'Comment' }).click();
  const card = page.getByRole('dialog', { name: 'Comment thread' });
  await expect(card.locator('.thread-quote')).toHaveText('sentence');
  await card.getByRole('textbox', { name: 'Comment' }).fill('Shorter, maybe?');
  await page.keyboard.press('Control+Enter');
  await expect(card.locator('.thread-body')).toHaveText(['Shorter, maybe?']);
  await expect(page.locator('.comments-button .count')).toHaveText('1');
  expect(await marks(page)).toBe(1);

  await card.getByRole('textbox', { name: 'Reply' }).fill('Agreed, cut it.');
  await card.getByRole('button', { name: 'Reply' }).click();
  await expect(card.locator('.thread-body')).toHaveText(['Shorter, maybe?', 'Agreed, cut it.']);

  // Words written before the quote do not lose it.
  await page.keyboard.press('Escape');
  await page.locator('.card.is-open .sheet > p:not(.meta)').first().click();
  await page.keyboard.press('Home');
  await page.keyboard.type('Please ');
  expect(await marks(page)).toBe(1);

  await page.reload();
  await ready(page);
  await reading(page);
  await expect.poll(() => marks(page)).toBe(1);
  await page.getByRole('button', { name: /^Comments/ }).click();
  const panel = page.getByRole('complementary', { name: 'Comments' });
  await expect(panel.locator('.panel-thread')).toHaveCount(1);
  await panel.locator('.panel-thread').click();
  await expect(card.locator('.thread-body')).toHaveText(['Shorter, maybe?', 'Agreed, cut it.']);
  await card.getByRole('button', { name: 'Resolve' }).click();
  await expect(card).toBeHidden();
  await expect(page.locator('.comments-button .count')).toHaveText('');
  expect(await marks(page)).toBe(0);
  await panel.getByLabel('Show resolved').check();
  await expect(panel.locator('.panel-thread.is-resolved')).toHaveCount(1);
});

test('a pin on a board: the comment tool drops it, and it opens its thread', async ({ browser }) => {
  const page = await account(browser, 'Grace');
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  await page.keyboard.press('c');
  await page.mouse.click(900, 500);
  const card = page.getByRole('dialog', { name: 'Comment thread' });
  await card.getByRole('textbox', { name: 'Comment' }).fill('Room for the timeline here');
  await card.getByRole('button', { name: 'Comment' }).click();
  await expect(page.locator('.comment-pin')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
  await page.reload();
  await ready(page);
  await expect(page.locator('.comment-pin')).toHaveCount(1);
  await page.locator('.comment-pin').click();
  await expect(card.locator('.thread-body')).toHaveText(['Room for the timeline here']);
});

test('a pin left on a sticky goes where the sticky goes, and a pin on the bare board stays put', async ({ browser }) => {
  const page = await account(browser, 'Grace');
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  await page.keyboard.press('s');
  await page.mouse.click(700, 400);
  await page.keyboard.type('Move me');
  await page.keyboard.press('Escape');
  await page.mouse.click(1400, 760);

  const card = page.getByRole('dialog', { name: 'Comment thread' });
  for (const [x, y, words] of [[720, 380, 'On the sticky'], [1200, 650, 'On the board']] as const) {
    await page.keyboard.press('c');
    await page.mouse.click(x, y);
    await card.getByRole('textbox', { name: 'Comment' }).fill(words);
    await card.getByRole('button', { name: 'Comment' }).click();
    await expect(card.locator('.thread-body')).toHaveText([words]);
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
  }
  const pins = page.locator('.comment-pin');
  await expect(pins).toHaveCount(2);
  const where = async () => {
    const boxes = await pins.evaluateAll((els) => els.map((el) => ({ label: el.getAttribute('aria-label'), ...el.getBoundingClientRect().toJSON() })));
    const find = (words: string) => boxes.find((box) => box.label!.includes(words))!;
    return { onSticky: find('On the sticky'), onBoard: find('On the board') };
  };
  const before = await where();

  // The sticky is moved by a corner, away from its pin.
  await page.mouse.move(650, 450);
  await page.mouse.down();
  await page.mouse.move(950, 500, { steps: 10 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await where()).onSticky.x - before.onSticky.x)).toBeGreaterThan(280);
  const after = await where();
  expect(Math.abs(after.onSticky.y - before.onSticky.y - 50)).toBeLessThan(6);
  expect(after.onBoard.x).toBeCloseTo(before.onBoard.x, 0);
  expect(after.onBoard.y).toBeCloseTo(before.onBoard.y, 0);

  // Undo takes the sticky back, and its pin with it; a reload keeps the pin on it.
  await page.keyboard.press('Control+z');
  await expect.poll(async () => Math.round((await where()).onSticky.x - before.onSticky.x)).toBe(0);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(async () => Math.round((await where()).onSticky.x - before.onSticky.x)).toBeGreaterThan(280);
  // After a reload the board may open at another zoom. The way from the board's pin to the sticky's, in sticky
  // widths, is the same at any zoom: the sticky's pin is where it was on the sticky.
  const onIt = async () => {
    const sticky = (await page.locator('.world > .sticky').boundingBox())!;
    const { onSticky, onBoard } = await where();
    return [Math.round(((onSticky.x - onBoard.x) / sticky.width) * 50), Math.round(((onSticky.y - onBoard.y) / sticky.height) * 50)];
  };
  // Pins stay on screen through a zoom by hand and after a glide (Fit to screen).
  await page.mouse.move(900, 500);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -240);
  await page.keyboard.up('Control');
  await expect(pins).toHaveCount(2);
  await page.keyboard.press('Shift+Digit1');
  await page.waitForTimeout(700);
  await expect(pins).toHaveCount(2);
  const kept = await onIt();
  await page.reload();
  await ready(page);
  await expect(pins).toHaveCount(2);
  await expect.poll(onIt).toEqual(kept);
});

test('someone who can comment comments but cannot write; a viewer can do neither', async ({ browser }) => {
  const owner = await account(browser, 'Owner');
  await owner.getByRole('button', { name: 'New surface' }).click();
  await owner.getByRole('button', { name: 'Blank surface' }).click();
  await ready(owner);
  const commentLink = await linkFor(owner, 'Can comment');
  const viewLink = await linkFor(owner, 'Can view', commentLink);

  const commenter = await account(browser, 'Commenter');
  await commenter.goto(commentLink);
  await ready(commenter);
  await expect(commenter.locator('.view-only-note')).toHaveText('You can comment on this surface');
  await expect(commenter.locator('.toolbar button[data-tool]')).toHaveCount(2);
  await expect(commenter.locator('.toolbar [data-tool="comment"]')).toBeVisible();
  // Board tools stay out of reach: S places nothing.
  await commenter.keyboard.press('s');
  await commenter.mouse.click(700, 420);
  await expect(commenter.locator('.world > .sticky')).toHaveCount(0);
  await commenter.keyboard.press('c');
  await commenter.mouse.click(900, 500);
  const card = commenter.getByRole('dialog', { name: 'Comment thread' });
  await card.getByRole('textbox', { name: 'Comment' }).fill('From the commenter');
  await commenter.keyboard.press('Control+Enter');
  await expect(card.locator('.thread-body')).toHaveText(['From the commenter']);

  // The owner sees it once they look again.
  await owner.reload();
  await ready(owner);
  await expect(owner.locator('.comments-button .count')).toHaveText('1');
  await expect(owner.locator('.comment-pin')).toHaveCount(1);

  const viewer = await account(browser, 'Viewer');
  await viewer.goto(viewLink);
  await ready(viewer);
  await expect(viewer.locator('.view-only-note')).toHaveText('You can view this surface');
  await expect(viewer.locator('.toolbar')).toBeHidden();
  await expect(viewer.locator('.comments-button .count')).toHaveText('1');
  await viewer.locator('.comment-pin').click();
  await expect(viewer.getByRole('dialog', { name: 'Comment thread' }).locator('.thread-body')).toHaveText(['From the commenter']);
  await expect(viewer.getByRole('dialog', { name: 'Comment thread' }).getByRole('textbox')).toHaveCount(0);
  const surface = new URL(viewer.url()).pathname.split('/')[2];
  const response = await viewer.request.post(`/api/surfaces/${surface}/comments`, {
    data: { action: 'start', anchor: { kind: 'board', space: 'root', x: 0, y: 0 }, body: 'Not allowed' },
  });
  expect(response.status()).toBe(403);
});

test('an edit in progress survives a refresh of the comments, with the reply box left empty', async ({ browser }) => {
  const page = await account(browser, 'Grace');
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  await page.keyboard.press('c');
  await page.mouse.click(900, 500);
  const card = page.getByRole('dialog', { name: 'Comment thread' });
  await card.getByRole('textbox', { name: 'Comment' }).fill('First words');
  await card.getByRole('button', { name: 'Comment' }).click();
  await expect(card.locator('.thread-body')).toHaveText(['First words']);

  await card.getByRole('button', { name: 'Edit' }).click();
  const edit = card.getByRole('textbox', { name: 'Edit the comment' });
  await edit.press('End');
  await edit.pressSequentially(', then more');
  // Coming back to the window fetches the comments again and redraws the card.
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForTimeout(800);
  await expect(edit).toHaveValue('First words, then more');
  await expect(edit).toBeFocused();
  await expect(card.getByRole('textbox', { name: 'Reply' })).toHaveValue('');
  await edit.pressSequentially('!');
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(card.locator('.thread-body')).toHaveText(['First words, then more!']);
  await expect(edit).toHaveCount(0);
});
