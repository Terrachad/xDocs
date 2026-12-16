import { expect, test, type Page } from '@playwright/test';
import { writeIntoRoom } from './sync-helpers';

async function signUp(page: Page) {
  await page.goto('/sign-in?mode=create');
  await page.getByLabel('Name').fill('Writing Tester');
  await page.getByLabel('Email').fill(`writing-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`);
  await page.getByLabel(/^Password/).fill(`pw-${Math.random().toString(36).slice(2, 12)}`);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/surfaces');
}

const ready = (page: Page) =>
  page.waitForFunction(() => document.querySelector('.surface-host .viewport') && !document.documentElement.classList.contains('is-loading'));

/** A new surface with one new page, open and ready to write in its first paragraph. */
async function openNewPage(page: Page) {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  await page.keyboard.press('n');
  await page.locator('.card').click();
  await page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));
  await page.waitForTimeout(900);
  await page.keyboard.type('Styled page');
  await page.keyboard.press('Enter');
  return page.locator('.sheet').first();
}

const blocks = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelector('.sheet')!.querySelectorAll(':scope > [data-block]')]
      .filter((el) => !['title', 'meta'].includes((el as HTMLElement).dataset.block!))
      .map((el) => `${el.tagName.toLowerCase()}${el.className ? `.${el.className.split(' ').join('.')}` : ''}:${el.textContent}`),
  );

test('styles from keys, the format bar and markdown, kept after a reload', async ({ page }) => {
  const sheet = await openNewPage(page);
  await page.keyboard.type('Plain then ');
  await page.keyboard.press('Control+b');
  await page.keyboard.type('bold');
  await page.keyboard.press('Control+b');
  await page.keyboard.type(' and **marked** words');
  const paragraph = sheet.locator(':scope > p:not(.meta)').first();
  await expect(paragraph).toHaveText('Plain then bold and marked words');
  await expect(paragraph.locator('strong')).toHaveText(['bold', 'marked']);

  // Select the last word and make it italic from the format bar.
  await page.keyboard.down('Shift');
  for (let k = 0; k < 'words'.length; k += 1) await page.keyboard.press('ArrowLeft');
  await page.keyboard.up('Shift');
  const bar = page.locator('.format-bar');
  await expect(bar).toBeVisible();
  await bar.getByRole('button', { name: /^Italic/ }).click();
  await expect(paragraph.locator('em')).toHaveText('words');
  await expect(bar.getByRole('button', { name: /^Italic/ })).toHaveAttribute('aria-pressed', 'true');

  // A link from Ctrl+K on the selection.
  await page.keyboard.press('Control+k');
  await page.locator('.link-editor input').fill('example.com/notes');
  await page.keyboard.press('Enter');
  await expect(paragraph.locator('a')).toHaveAttribute('href', 'https://example.com/notes');

  await page.reload();
  await ready(page);
  await page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));
  const again = page.locator('.sheet').first().locator(':scope > p:not(.meta)').first();
  await expect(again.locator('strong')).toHaveText(['bold', 'marked']);
  await expect(again.locator('a em')).toHaveText('words');
});

test('markdown at the start of a line and the slash menu make blocks', async ({ page }) => {
  await openNewPage(page);
  await page.keyboard.type('## Plan');
  await page.keyboard.press('Enter');
  await page.keyboard.type('- first');
  await page.keyboard.press('Enter');
  await page.keyboard.type('second');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('1. one');
  await page.keyboard.press('Enter');
  await page.keyboard.type('two');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('[] task');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/quo');
  const blockMenu = page.getByRole('listbox', { name: 'Insert a block' });
  await expect(blockMenu).toBeVisible();
  await expect(blockMenu.locator('[aria-selected="true"]')).toContainText('Quote');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Said well');
  await page.keyboard.press('Enter');
  await page.keyboard.type('---');
  await page.keyboard.type('After the line');

  expect(await blocks(page)).toEqual([
    'h3:Plan',
    'div.li.is-bullet:first',
    'div.li.is-bullet:second',
    'div.li.is-number:1.one',
    'div.li.is-number:2.two',
    'div.li.is-todo:task',
    'blockquote:Said well',
    'hr:',
    'p:After the line',
  ]);
  await expect(page.locator('.li.is-bullet').nth(1)).toHaveAttribute('data-depth', '1');

  // Ticking the to-do survives a reload.
  await page.locator('.li.is-todo .check').click();
  await expect(page.locator('.li.is-todo')).toHaveClass(/is-done/);
  await page.reload();
  await ready(page);
  await page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));
  await expect(page.locator('.li.is-todo')).toHaveClass(/is-done/);
  await expect(page.locator('.li.is-todo .check')).toHaveAttribute('aria-checked', 'true');
});

test('Enter, Backspace and undo while writing', async ({ page }) => {
  const sheet = await openNewPage(page);
  const paragraphs = sheet.locator(':scope > p:not(.meta)');
  await page.keyboard.type('One two');
  for (let k = 0; k < 3; k += 1) await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await expect(paragraphs).toHaveText(['One ', 'two']);
  await page.keyboard.press('Backspace');
  await expect(paragraphs).toHaveText(['One two']);
  await page.waitForTimeout(900);
  await page.keyboard.press('End');
  await page.keyboard.type(' three');
  await expect(paragraphs).toHaveText(['One two three']);
  // A run of typing is one step of undo, and undo while writing never leaves the page.
  await page.keyboard.press('Control+z');
  await expect(paragraphs).toHaveText(['One two']);
  await page.keyboard.press('Control+Shift+z');
  await expect(paragraphs).toHaveText(['One two three']);
  await expect(page).toHaveURL(/#\/p\w+$/);
});

test('pasted markup keeps its headings, lists and styles', async ({ page }) => {
  await openNewPage(page);
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/html', '<h2>Pasted</h2><p>With <b>bold</b> words</p><ul><li>Item</li></ul>');
    data.setData('text/plain', 'Pasted\nWith bold words\nItem');
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  expect(await blocks(page)).toEqual(['h3:Pasted', 'p:With bold words', 'div.li.is-bullet:Item']);
  await expect(page.locator('.sheet p strong')).toHaveText('bold');
});

test('a table from the block menu: Tab moves on, new rows and columns, kept after a reload', async ({ page }) => {
  await openNewPage(page);
  await page.keyboard.type('/table');
  await expect(page.getByRole('listbox', { name: 'Insert a block' }).locator('[aria-selected="true"]')).toContainText('Table');
  await page.keyboard.press('Enter');
  const table = page.locator('.sheet .table-block table');
  await expect(table.locator('tr')).toHaveCount(3);
  await expect(table.locator('tr').first().locator('th')).toHaveCount(3);
  await page.keyboard.type('Name');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Role');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Since');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Ada');
  await page.keyboard.press('Control+b');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Lead');
  // Enter goes down a row; off the last row it adds one.
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(table.locator('tr')).toHaveCount(4);
  await page.locator('.sheet .table-block').hover();
  await page.locator('.table-add.is-col').click();
  await expect(table.locator('tr').first().locator('th')).toHaveCount(4);

  await page.reload();
  await ready(page);
  await page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));
  const again = page.locator('.sheet .table-block table');
  await expect(again.locator('tr')).toHaveCount(4);
  await expect(again.locator('tr').nth(0)).toHaveText('NameRoleSince');
  await expect(again.locator('tr').nth(1)).toHaveText('AdaLead');

  // The table menu deletes a row.
  await again.locator('tr').nth(3).locator('.cell').first().click({ button: 'right' });
  await page.locator('.table-menu').getByRole('menuitem', { name: 'Delete row' }).click();
  await expect(again.locator('tr')).toHaveCount(3);
});

test('arrows walk between blocks, Delete joins them, and code keeps its own Enter and Tab', async ({ page }) => {
  const sheet = await openNewPage(page);
  const paragraphs = sheet.locator(':scope > p:not(.meta)');
  await page.keyboard.type('First line');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Second line');
  // Up from the second block lands in the first; Down comes back.
  await page.keyboard.press('ArrowUp');
  await page.keyboard.type('!');
  await expect(paragraphs.first()).toHaveText(/!/);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('End');
  await page.keyboard.type('?');
  await expect(paragraphs).toHaveText([/First.*!|!.*First/, 'Second line?']);
  // Delete at the end of the first block brings the second up into it.
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('End');
  await page.keyboard.press('Delete');
  await expect(paragraphs).toHaveCount(1);
  await expect(paragraphs.first()).toContainText('Second line?');

  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('```');
  await page.keyboard.type('if (ready) {');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.type('go();');
  await page.keyboard.press('Enter');
  await page.keyboard.type('}');
  const code = sheet.locator('pre code');
  await expect(code).toHaveText('if (ready) {\n  go();\n}');
  // Enter on an empty last line leaves the code for a paragraph.
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('After the code');
  await expect(code).toHaveText('if (ready) {\n  go();\n}');
  await expect(paragraphs.last()).toHaveText('After the code');
});

test('dragging the line between two columns trades their widths, and keeps them', async ({ page }) => {
  await openNewPage(page);
  await page.keyboard.type('/table');
  await page.keyboard.press('Enter');
  const table = page.locator('.card.is-open .table-block');
  const widths = () => table.locator('col').evaluateAll((cols) => cols.map((col) => parseFloat((col as HTMLElement).style.width)));
  const before = await widths();
  const grip = (await table.locator('.col-grip').first().boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + 20);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 + 120, grip.y + 20, { steps: 6 });
  await page.mouse.up();
  const after = await widths();
  expect(after[0]).toBeGreaterThan(before[0]! + 5);
  expect(after[1]).toBeLessThan(before[1]! - 5);
  expect(after[2]).toBeCloseTo(before[2]!, 0);
  await page.reload();
  await ready(page);
  await page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));
  expect((await widths())[0]).toBeCloseTo(after[0]!, 0);
});

test('pages written before lists and tables were blocks still show their lists and readings', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New surface' }).click();
  await page.getByRole('button', { name: 'Blank surface' }).click();
  await ready(page);
  const surface = new URL(page.url()).pathname.split('/')[2]!;
  // An older page: a numbered list and readings kept inside their blocks, as the first sample wrote them.
  await writeIntoRoom(
    surface,
    [
      ['page/old', { id: 'old', title: 'Older page', meta: '2024', z: 1 }],
      ['block/old/b1', { id: 'b1', kind: 'h', z: 1 }],
      ['block/old/b2', { id: 'b2', kind: 'list', items: ['One', 'Two'], z: 2 }],
      ['block/old/b3', { id: 'b3', kind: 'rows', rows: [['Calls', 'WebRTC']], z: 3 }],
      ['card/old', { x: 100, y: 400 }],
    ],
    { 'old/title': 'Older page', 'old/b1': 'Readings' },
  );
  await page.reload();
  await ready(page);
  await page.locator('.card').click();
  await page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'));
  const sheet = page.locator('.card.is-open .sheet');
  await expect(sheet.locator('h2')).toHaveText('Readings');
  await expect(sheet.locator('ol li')).toHaveText(['One', 'Two']);
  await expect(sheet.locator('.rows dt')).toHaveText('Calls');
  await expect(sheet.locator('.rows dd')).toHaveText('WebRTC');
});

test('the + beside a block opens the grouped chooser, inserts after that block, and one undo takes it out', async ({ page }) => {
  await openNewPage(page);
  await page.keyboard.type('First line');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Second line');
  await page.keyboard.press('Escape');
  const first = page.locator('.sheet').first().locator(':scope > [data-block]').filter({ hasText: 'First line' });
  const box = (await first.boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + 8);
  const plus = page.getByRole('button', { name: 'Add a block below' });
  await expect(plus).toBeVisible();
  await plus.click();
  const chooser = page.getByRole('listbox', { name: 'Insert a block' });
  await expect(chooser.getByRole('group')).toHaveCount(4);
  await chooser.getByRole('option', { name: 'To-do list' }).click();
  await expect(chooser).toBeHidden();
  await page.keyboard.insertText('Ticked');
  await expect.poll(() => blocks(page)).toEqual(['p:First line', 'div.li.is-todo:Ticked', 'p:Second line']);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect.poll(() => blocks(page)).toEqual(['p:First line', 'p:Second line']);

  // From the page tools with nothing written in: Escape closes the chooser and the page stays open.
  await page.getByRole('toolbar', { name: 'Page tools' }).getByRole('button', { name: 'Insert a block (/)' }).click();
  await expect(chooser).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(chooser).toBeHidden();
  await expect(page.locator('html')).toHaveClass(/is-reading-page/);
});

test('on a page a letter typed away from the words does nothing; a tool takes Alt with its letter', async ({ page }) => {
  const sheet = await openNewPage(page);
  await page.keyboard.type('Words');
  // In the words, Alt with a letter is the keyboard's own (a Mac types characters with it): no tool changes.
  await page.keyboard.press('Alt+KeyS');
  await page.keyboard.press('Alt+KeyE');
  await expect(page.locator('.toolbar button[data-tool="select"]')).toHaveAttribute('aria-pressed', 'true');
  // Out of the words: Escape leaves them, with the paragraph still the one in hand.
  await page.keyboard.press('Escape');
  await page.keyboard.press('b');
  await page.keyboard.press('g');
  await page.waitForTimeout(300);
  await expect(sheet.locator('.board-block')).toHaveCount(0);
  await expect(sheet.locator('.is-picked')).toHaveCount(0);
  await expect(page.locator('html')).toHaveClass(/is-reading-page/);

  const pen = page.locator('.toolbar button[data-tool="pen"]');
  await expect(pen).toHaveAttribute('aria-label', /\(Alt\+P\)$/);
  await page.keyboard.press('Alt+KeyP');
  await expect(pen).toHaveAttribute('aria-pressed', 'true');
});
