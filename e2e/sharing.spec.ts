import { expect, test, type Browser, type Page } from '@playwright/test';

const unique = (tag: string) => `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`;
const ready = (page: Page) =>
  page.waitForFunction(() => document.querySelector('.surface-host .viewport') && !document.documentElement.classList.contains('is-loading'));

async function account(browser: Browser, name: string) {
  const page = await (await browser.newContext()).newPage();
  const email = unique(name.toLowerCase());
  await page.goto('/sign-in?mode=create');
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/surfaces');
  return { page, email };
}

async function ownSurface(page: Page) {
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await expect(page).toHaveURL(/\/s\//);
  await ready(page);
  return new URL(page.url()).pathname;
}

async function linkFor(page: Page, role: 'Can view' | 'Can edit') {
  await page.locator('.share-button').click();
  const dialog = page.getByRole('dialog', { name: 'Share' });
  await dialog.getByRole('radiogroup', { name: 'What people with the link can do' }).getByRole('radio', { name: role }).click();
  // A link is made when Copy link is pressed, not when its role is chosen.
  await dialog.getByRole('button', { name: /^Copy link$|^Copied$/ }).click();
  await expect(dialog.getByLabel('Share link')).toHaveValue(/\/join\/\w+$/);
  return dialog.getByLabel('Share link').inputValue();
}

test('a link lets a guest in with the role it carries, and the owner sees them', async ({ browser }) => {
  const owner = await account(browser, 'Owner');
  const surface = await ownSurface(owner.page);
  const link = await linkFor(owner.page, 'Can edit');

  const guest = await (await browser.newContext()).newPage();
  await guest.goto(link);
  await expect(guest.getByRole('heading', { name: 'Join this surface' })).toBeVisible();
  await guest.getByLabel('Name').fill('Марко Гість');
  await guest.keyboard.press('Enter');
  await expect(guest).toHaveURL(surface);
  await ready(guest);
  await expect(guest.locator('.toolbar')).toBeVisible();

  const dialog = owner.page.getByRole('dialog', { name: 'Share' });
  await dialog.getByRole('button', { name: 'Close' }).click();
  await owner.page.locator('.share-button').click();
  await expect(dialog.getByText('Марко Гість')).toBeVisible();
  await expect(dialog.getByLabel('What Марко Гість can do')).toHaveValue('edit');
});

test('a view link opens the surface read only, and turning it off closes it', async ({ browser }) => {
  const owner = await account(browser, 'Owner');
  await ownSurface(owner.page);
  const link = await linkFor(owner.page, 'Can view');

  const viewer = await account(browser, 'Viewer');
  await viewer.page.goto(link);
  await ready(viewer.page);
  await expect(viewer.page.getByText('You can view this surface')).toBeVisible();
  await expect(viewer.page.locator('.toolbar')).toBeHidden();
  await expect(viewer.page.locator('.share-button')).toHaveCount(0);

  await owner.page.getByRole('button', { name: 'Turn this link off' }).click();
  const late = await account(browser, 'Late');
  await late.page.goto(link);
  await expect(late.page.getByRole('heading', { name: 'This link no longer opens anything' })).toBeVisible();
});

test('adding someone by email puts the surface on their list', async ({ browser }) => {
  const friend = await account(browser, 'Friend');
  const owner = await account(browser, 'Owner');
  const surface = await ownSurface(owner.page);
  await owner.page.locator('.share-button').click();
  const dialog = owner.page.getByRole('dialog', { name: 'Share' });
  await dialog.getByLabel('Their email').fill(friend.email);
  await dialog.getByRole('button', { name: 'Invite' }).click();
  await expect(dialog.getByRole('status')).toHaveText(/Invited/);

  await friend.page.reload();
  await expect(friend.page.locator(`a[href="${surface}"]`)).toContainText('Can edit');

  await dialog.getByLabel('Their email').fill(unique('nobody'));
  await dialog.getByRole('button', { name: 'Invite' }).click();
  await expect(dialog.getByRole('status')).toHaveText(/Nobody has an account/);
});

test('choosing what a link lets people do makes no link; Copy link makes it, and the choice shows a link already on', async ({ browser }) => {
  const owner = await account(browser, 'Owner');
  await ownSurface(owner.page);
  await owner.page.locator('.share-button').click();
  const dialog = owner.page.getByRole('dialog', { name: 'Share' });
  const roles = dialog.getByRole('radiogroup', { name: 'What people with the link can do' });
  const field = dialog.getByLabel('Share link');
  await roles.getByRole('radio', { name: 'Can edit' }).click();
  await expect(field).toHaveValue('');
  await expect(dialog.getByRole('button', { name: 'Turn this link off' })).toHaveCount(0);

  await dialog.getByRole('button', { name: /^Copy link$|^Copied$/ }).click();
  await expect(field).toHaveValue(/\/join\/\w+$/);
  const edit = await field.inputValue();
  await expect(dialog.getByRole('button', { name: 'Turn this link off' })).toBeVisible();

  // Another role has no link of its own yet; coming back shows the edit link that is on.
  await roles.getByRole('radio', { name: 'Can view' }).click();
  await expect(field).toHaveValue('');
  await roles.getByRole('radio', { name: 'Can edit' }).click();
  await expect(field).toHaveValue(edit);
});

test('a guest who makes an account keeps the surfaces they joined and the comments they left', async ({ browser }) => {
  const owner = await account(browser, 'Owner');
  const surface = await ownSurface(owner.page);
  const id = surface.split('/').pop()!;
  const link = await linkFor(owner.page, 'Can edit');

  const guest = await (await browser.newContext()).newPage();
  await guest.goto(link);
  await guest.getByLabel('Name').fill('Ada Guest');
  await guest.keyboard.press('Enter');
  await expect(guest).toHaveURL(surface);
  await ready(guest);
  const left = await guest.request.post(`/api/surfaces/${id}/comments`, {
    data: { action: 'start', anchor: { kind: 'board', space: 'root', x: 40, y: 40 }, body: 'Left as a guest' },
  });
  const commentId = (await left.json()).threads[0].comments[0].id as string;

  // Make an account from the top row, still signed in as the guest.
  await guest.goto('/surfaces');
  await guest.getByRole('link', { name: 'Make an account' }).click();
  await guest.getByLabel('Name').fill('Ada Member');
  await guest.getByLabel('Email').fill(unique('ada'));
  await guest.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await guest.keyboard.press('Enter');
  await expect(guest).toHaveURL('/surfaces');
  await expect(guest.getByRole('link', { name: 'Make an account' })).toHaveCount(0);
  await expect(guest.locator(`a[href="${surface}"]`)).toContainText('Can edit');

  const now = await (await guest.request.get(`/api/surfaces/${id}/comments`)).json();
  const kept = now.threads[0].comments[0];
  expect(kept).toMatchObject({ id: commentId, authorId: now.me, author: 'Ada Member' });
  const edited = await guest.request.post(`/api/surfaces/${id}/comments`, { data: { action: 'edit', commentId, body: 'Kept with the account' } });
  expect(edited.ok()).toBe(true);
});

test('a role lowered or taken away reaches the open tab at once: a viewer loses the tools, and someone removed is told', async ({ browser }) => {
  const owner = await account(browser, 'Owner');
  const surface = await ownSurface(owner.page);
  const link = await linkFor(owner.page, 'Can edit');
  const bea = await account(browser, 'Bea');
  const cy = await account(browser, 'Cy');
  for (const person of [bea, cy]) {
    await person.page.goto(link);
    await expect(person.page).toHaveURL(surface);
    await ready(person.page);
    await expect(person.page.locator('.toolbar')).toBeVisible();
  }

  const dialog = owner.page.getByRole('dialog', { name: 'Share' });
  await dialog.getByRole('button', { name: 'Close' }).click();
  await owner.page.locator('.share-button').click();
  await dialog.getByLabel('What Bea can do').selectOption('view');
  await expect(bea.page.getByText('You can view this surface')).toBeVisible();
  await expect(bea.page.locator('.toolbar')).toBeHidden();

  await dialog.getByLabel('What Cy can do').selectOption('remove');
  await expect(cy.page.locator('.surface-failed')).toContainText('You no longer have access to this surface.');
});

test('a guest who signs in to an account they already have keeps the surface they joined', async ({ browser }) => {
  const owner = await account(browser, 'Owner');
  const surface = await ownSurface(owner.page);
  const link = await linkFor(owner.page, 'Can edit');
  const email = unique('dee');
  const password = `pw-${Math.random().toString(36).slice(2, 12)}`;
  const made = await (await browser.newContext()).newPage();
  await made.goto('/sign-in?mode=create');
  await made.getByLabel('Name').fill('Dee');
  await made.getByLabel('Email').fill(email);
  await made.getByLabel(/^Password/).fill(password);
  await made.keyboard.press('Enter');
  await expect(made).toHaveURL('/surfaces');
  await made.context().close();

  const guest = await (await browser.newContext()).newPage();
  await guest.goto(link);
  await guest.getByLabel('Name').fill('Dee as a guest');
  await guest.keyboard.press('Enter');
  await expect(guest).toHaveURL(surface);
  await ready(guest);
  await guest.goto('/sign-in');
  await guest.getByLabel('Email').fill(email);
  await guest.getByLabel(/^Password/).fill(password);
  await guest.keyboard.press('Enter');
  await expect(guest).toHaveURL('/surfaces');
  await expect(guest.getByRole('link', { name: 'Make an account' })).toHaveCount(0);
  await expect(guest.locator(`a[href="${surface}"]`)).toContainText('Can edit');
});
