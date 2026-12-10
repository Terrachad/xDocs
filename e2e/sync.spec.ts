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
  await expect(page).toHaveURL('/');
  return page;
}

async function shareLink(page: Page, role: 'Can comment' | 'Can edit') {
  await page.locator('.share-button').click();
  const dialog = page.getByRole('dialog', { name: 'Share' });
  await dialog.getByRole('radiogroup', { name: 'What people with the link can do' }).getByRole('radio', { name: role }).click();
  await expect(dialog.getByLabel('Share link')).toHaveValue(/\/join\/\w+$/);
  const link = await dialog.getByLabel('Share link').inputValue();
  await dialog.getByRole('button', { name: 'Done' }).click();
  return link;
}

test('an image placed by one person shows for the other, served with the surface, and goes with a copy', async ({ browser }) => {
  const owner = await account(browser, 'Ada');
  await owner.getByRole('button', { name: 'New surface' }).click();
  await ready(owner);
  const link = await shareLink(owner, 'Can edit');
  const guest = await account(browser, 'Bea');
  await guest.goto(link);
  await ready(guest);

  const picked = owner.waitForEvent('filechooser');
  await owner.keyboard.press('i');
  await (await picked).setFiles('e2e/fixtures/gradient.png');
  const image = guest.locator('.world .image img');
  await expect(image).toHaveCount(1);
  await expect(image).toHaveAttribute('src', /^\/api\/surfaces\/\w+\/images\/[0-9a-f]{64}$/);
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(64);

  // A copy of the surface has its own copy of the image, at its own address.
  await owner.goto('/');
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
