const path = require('path');
const { chromium } = require('playwright');
const { SURFACE, executablePath, outDir, session } = require('./harness.cjs');
const EXE = executablePath();
const URL = SURFACE;
const results = [];
const check = (name, ok, detail) => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`);

async function fresh(browser, options = { viewport: { width: 1891, height: 884 } }) {
  const ctx = await browser.newContext({ ...session(), ...options });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e.stack || e)));
  await page.goto(URL);
  await page.waitForFunction(() => !document.documentElement.classList.contains('is-loading'));
  await page.waitForTimeout(700);
  return { ctx, page };
}

const hash = (page) => page.evaluate(() => location.hash);
const activeWorld = `[...document.querySelectorAll('.viewport > .world')].find((w) => w.style.display !== 'none' && w.dataset.space)`;
const count = (page, sel) => page.evaluate(`(${activeWorld} || document).querySelectorAll(${JSON.stringify(sel)}).length`);
const center = (page, sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);

async function ctrlWheel(page, x, y, deltas, gap = 16) {
  await page.mouse.move(x, y);
  await page.keyboard.down('Control');
  for (const d of deltas) {
    await page.mouse.wheel(0, d);
    await page.waitForTimeout(gap);
  }
  await page.keyboard.up('Control');
}

async function makeBoard(page, x1, y1, x2, y2, name) {
  await page.keyboard.press('b');
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  await page.mouse.move(x2, y2, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.type(name);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
}

async function sticky(page, x, y, text) {
  await page.keyboard.press('s');
  await page.mouse.click(x, y);
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
}

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: EXE });

  {
    const { ctx, page } = await fresh(browser);
    const card = await center(page, '.card[data-index="4"]');
    const before = await page.evaluate(() => document.querySelector('.card[data-index="3"]').style.transform);
    const c3 = await center(page, '.card[data-index="3"]');
    await page.mouse.move(c3.x, c3.y - 60);
    await page.mouse.down();
    await page.mouse.move(c3.x + 100, c3.y + 140, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const after = await page.evaluate(() => document.querySelector('.card[data-index="3"]').style.transform);
    check('drag moves a page card without opening it', before !== after && (await hash(page)) === '', { before, after });
    await page.mouse.click(card.x, card.y - 60);
    await page.waitForTimeout(1100);
    await page.mouse.move(945, 500);
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(250);
    await ctrlWheel(page, 945, 500, [18]);
    await page.waitForTimeout(1200);
    const y = await page.evaluate(() => Math.round(scrollY));
    check('small pinch on a scrolled page snaps back to the same place', (await hash(page)) === '#/bohostore' && y === 600, { y });
    const startCam = await page.evaluate(() => document.querySelector('.world').style.transform);
    await ctrlWheel(page, 945, 500, [120, 120, 120, 120, 120, 120]);
    await page.waitForTimeout(1600);
    check('full pinch leaves the page for the board', (await hash(page)) === '' && (await page.evaluate(() => document.documentElement.classList.contains('is-board'))), { startCam });
    await page.goto(URL + '#/ediltouch');
    await page.reload();
    await page.waitForFunction(() => !document.documentElement.classList.contains('is-loading'));
    await page.waitForTimeout(700);
    const direct = await page.evaluate(() => ({ cls: document.documentElement.className, outline: document.querySelectorAll('.outline button').length, hash: location.hash }));
    check('direct load on a page link opens it with its outline', !direct.cls.includes('is-board') && direct.outline === 4, direct);
    check('no page errors (pages)', page.errors.length === 0, page.errors);
    await ctx.close();
  }

  {
    const { ctx, page } = await fresh(browser);
    await makeBoard(page, 360, 760, 600, 860, 'Видалити');
    check('board created', (await count(page, '.board-card')) === 1);
    await page.mouse.click(400, 875);
    await page.waitForTimeout(100);
    const name = await page.evaluate(() => { const l = document.querySelector('.board-card .board-label'); const r = l.getBoundingClientRect(); return { x: r.x + 10, y: r.y + r.height / 2 }; });
    await page.mouse.click(name.x, name.y);
    await page.waitForTimeout(100);
    const selected = await page.evaluate(() => document.querySelector('.board-card').classList.contains('is-selected'));
    check('clicking a board name selects it, does not open', selected && (await hash(page)) === '', { selected });
    await page.keyboard.press('Delete');
    await page.waitForTimeout(100);
    check('Delete removes the selected board', (await page.evaluate(() => document.querySelectorAll('.board-card').length)) === 0);

    await makeBoard(page, 360, 760, 640, 870, 'Перша');
    const label = await page.evaluate(() => { const l = document.querySelector('.board-card .board-label'); const r = l.getBoundingClientRect(); return { x: r.x + 10, y: r.y + r.height / 2 }; });
    await page.mouse.dblclick(label.x, label.y);
    await page.keyboard.press('End');
    await page.keyboard.type(' дошка');
    await page.keyboard.press('Escape');
    const renamed = await page.evaluate(() => document.querySelector('.board-card .board-label').textContent);
    check('double-click renames a board', renamed === 'Перша дошка', { renamed });

    const thumb = await center(page, '.board-card .thumb');
    await page.mouse.click(thumb.x, thumb.y);
    await page.waitForTimeout(1200);
    const inside = await hash(page);
    check('clicking a board thumbnail opens it', inside.startsWith('#/b/'), { inside });
    await sticky(page, 600, 400, 'Один');
    await sticky(page, 1300, 420, 'Два');
    await page.keyboard.press('l');
    await page.mouse.move(600, 400);
    await page.mouse.down();
    await page.mouse.move(1300, 420, { steps: 8 });
    await page.mouse.up();
    const linkBefore = await page.evaluate(`(${activeWorld}).querySelector('.marks .link .line').getAttribute('d')`);
    await page.mouse.move(1300, 420);
    await page.mouse.down();
    await page.mouse.move(1300, 650, { steps: 8 });
    await page.mouse.up();
    const linkAfter = await page.evaluate(`(${activeWorld}).querySelector('.marks .link .line').getAttribute('d')`);
    check('dragging a sticky drags its connector', linkBefore !== linkAfter);
    const mid = await page.evaluate(`(() => { const p = (${activeWorld}).querySelector('.marks .link .hit'); const b = p.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`);
    await page.mouse.dblclick(mid.x, mid.y);
    await page.keyboard.type('веде до');
    await page.keyboard.press('Escape');
    const labelText = await page.evaluate(`(${activeWorld}).querySelector('.link-label').textContent`);
    check('double-click labels a connector', labelText === 'веде до', { labelText });

    await page.keyboard.press('f');
    await page.mouse.move(450, 280);
    await page.mouse.down();
    await page.mouse.move(800, 560, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.type('Секція');
    await page.keyboard.press('Escape');
    const stickyBefore = await page.evaluate(`(${activeWorld}).querySelector('.sticky').style.transform`);
    const sectionLabel = await page.evaluate(`(() => { const l = (${activeWorld}).querySelector('.frame-label'); const r = l.getBoundingClientRect(); return { x: r.x + 12, y: r.y + r.height / 2 }; })()`);
    await page.mouse.move(sectionLabel.x, sectionLabel.y);
    await page.mouse.down();
    await page.mouse.move(sectionLabel.x + 80, sectionLabel.y + 60, { steps: 8 });
    await page.mouse.up();
    const stickyAfter = await page.evaluate(`(${activeWorld}).querySelector('.sticky').style.transform`);
    check('moving a section moves what is inside', stickyBefore !== stickyAfter, { stickyBefore, stickyAfter });

    const second = await page.evaluate(`(() => { const s = (${activeWorld}).querySelectorAll('.sticky')[1]; const r = s.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await page.mouse.click(second.x, second.y);
    await page.keyboard.press('Delete');
    await page.waitForTimeout(100);
    check('deleting a sticky removes its connectors', (await count(page, '.marks .link')) === 0 && (await count(page, ':scope > .sticky')) === 1);

    await sticky(page, 1500, 700, 'Далеко');
    await sticky(page, 200, 200, 'Тут');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1300);
    check('Esc returns to the surface', (await hash(page)) === '');

    const thumbBefore = await page.evaluate(() => { const s = document.querySelector('.board-card .thumb .sticky'); const r = s.getBoundingClientRect(); return [r.x, r.y, r.width]; });
    const t2 = await center(page, '.board-card .thumb');
    await page.mouse.click(t2.x, t2.y);
    const firstFrame = await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => {
      const w = [...document.querySelectorAll('.viewport > .world')].find((x) => x.dataset.space);
      const r = w.querySelector('.sticky').getBoundingClientRect();
      resolve([r.x, r.y, r.width]);
    })));
    const jump = Math.max(...thumbBefore.map((v, k) => Math.abs(v - firstFrame[k])));
    check('board lifts out of its card without a jump (<0.75 px)', jump < 0.75, { thumbBefore, firstFrame, jump });
    await page.waitForTimeout(1200);
    const fit = await page.evaluate(() => document.querySelector('.viewport > .world[data-space]').style.transform);
    await ctrlWheel(page, 945, 450, [40, 40, 40]);
    await page.waitForTimeout(1200);
    check('a small zoom-out inside a board snaps back', (await hash(page)).startsWith('#/b/'), { fit });
    await ctrlWheel(page, 945, 450, [120, 120, 120, 120, 120, 120]);
    await page.waitForTimeout(1500);
    check('a full zoom-out leaves the board', (await hash(page)) === '');
    await page.keyboard.press('Escape');

    const t3 = await center(page, '.board-card .thumb');
    await ctrlWheel(page, t3.x, t3.y, Array(40).fill(-60), 20);
    await page.waitForTimeout(1300);
    check('zooming into a board card opens it', (await hash(page)).startsWith('#/b/'));

    await makeBoard(page, 1200, 250, 1450, 420, 'Глибше');
    const nested = await center(page, `.viewport > .world[data-space]:not([style*="display: none"]) > .board-card .thumb`);
    await page.mouse.click(nested.x, nested.y);
    await page.waitForTimeout(1200);
    const level2 = await hash(page);
    await ctrlWheel(page, 945, 450, [120, 120, 120, 120, 120, 120]);
    await page.waitForTimeout(1500);
    const level1 = await hash(page);
    check('zooming out two levels deep returns one level', level2 !== level1 && level1.startsWith('#/b/'), { level2, level1 });
    check('no page errors (boards)', page.errors.length === 0, page.errors);
    await ctx.close();
  }

  {
    const { ctx, page } = await fresh(browser);
    await page.click('.card[data-index="2"]');
    await page.waitForTimeout(1100);
    // On a page a tool's letter takes Alt.
    await page.keyboard.press('Alt+KeyB');
    await page.keyboard.type('Тимчасова');
    await page.keyboard.press('Escape');
    const caption = await center(page, '.card.is-open .board-block-title');
    await page.mouse.click(caption.x, caption.y);
    const sel = await page.evaluate(() => document.querySelector('.card.is-open .board-block').classList.contains('is-selected'));
    await page.keyboard.press('Delete');
    await page.waitForTimeout(100);
    const left = await page.evaluate(() => document.querySelectorAll('.card.is-open .board-block').length);
    check('a board in a page can be selected by its caption and deleted', sel && left === 0, { sel, left });
    check('no page errors (page blocks)', page.errors.length === 0, page.errors);
    await ctx.close();
  }

  {
    const { ctx, page } = await fresh(browser, { viewport: { width: 384, height: 832 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    const c = await center(page, '.card[data-index="1"]');
    await page.touchscreen.tap(c.x, c.y);
    await page.waitForTimeout(1200);
    const opened = await hash(page);
    await page.tap('.chrome .back');
    await page.waitForTimeout(1300);
    const info = await page.evaluate(() => ({ hash: location.hash, w: innerWidth, sw: document.documentElement.scrollWidth, toolbar: getComputedStyle(document.querySelector('.toolbar')).display }));
    check('phone: tap opens a page, Close returns, no overflow, tools in one row', opened === '#/fauna-milanese-7' && info.hash === '' && info.sw === info.w && info.toolbar === 'flex', { opened, ...info });
    check('no page errors (phone)', page.errors.length === 0, page.errors);
    await ctx.close();
  }

  await browser.close();
  console.log(results.join('\n'));
})().catch((e) => {
  console.log(results.join('\n'));
  console.error(e);
  process.exit(1);
});
