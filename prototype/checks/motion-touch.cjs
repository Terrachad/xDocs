const path = require('path');
const { chromium } = require('playwright');
const { SURFACE, executablePath, outDir, session } = require('./harness.cjs');
const EXE = executablePath();
const URL = SURFACE;
const results = [];
const check = (name, ok, detail) => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`);

async function pinch(cdp, cx, cy, fromGap, toGap, steps = 12) {
  const points = (gap) => [{ x: cx - gap / 2, y: cy, id: 1 }, { x: cx + gap / 2, y: cy, id: 2 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(fromGap) });
  for (let i = 1; i <= steps; i += 1) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(fromGap + ((toGap - fromGap) * i) / steps) });
    await new Promise((r) => setTimeout(r, 16));
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: EXE });

  {
    const page = await (await browser.newContext({ ...session(), viewport: { width: 1891, height: 884 }, reducedMotion: 'reduce' })).newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(URL);
    await page.waitForFunction(() => !document.documentElement.classList.contains('is-loading'));
    await page.waitForTimeout(400);
    await page.click('.card[data-index="2"]');
    await page.waitForTimeout(400);
    const opened = await page.evaluate(() => ({ hash: location.hash, cls: document.documentElement.className }));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    const closed = await page.evaluate(() => location.hash);
    await page.keyboard.press('b');
    await page.mouse.move(380, 740);
    await page.mouse.down();
    await page.mouse.move(640, 860, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.type('Reduced');
    await page.keyboard.press('Escape');
    const t = await page.evaluate(() => { const r = document.querySelector('.board-card .thumb').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await page.mouse.click(t.x, t.y);
    await page.waitForTimeout(400);
    const inBoard = await page.evaluate(() => location.hash);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    const out = await page.evaluate(() => location.hash);
    check('reduced motion: page and board open and close with a short fade', opened.hash === '#/magica-italia' && !opened.cls.includes('is-board') && closed === '' && inBoard.startsWith('#/b/') && out === '' && errors.length === 0, { opened, closed, inBoard, out, errors });
  }

  {
    const ctx = await browser.newContext({ ...session(), viewport: { width: 384, height: 832 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(URL);
    await page.waitForFunction(() => !document.documentElement.classList.contains('is-loading'));
    await page.waitForSelector('.card[data-index="1"]', { timeout: 20000 });
    await page.waitForTimeout(500);
    const cdp = await ctx.newCDPSession(page);
    const card = await page.evaluate(() => { const r = document.querySelector('.card[data-index="1"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 3 }; });
    const z0 = await page.evaluate(() => document.querySelector('.world').style.transform);
    await pinch(cdp, card.x, card.y, 60, 330, 24);
    await page.waitForTimeout(1300);
    const afterSpread = await page.evaluate(() => ({ hash: location.hash, world: document.querySelector('.world').style.transform }));
    if (!afterSpread.hash) {
      await pinch(cdp, 192, 400, 80, 340, 24);
      await page.waitForTimeout(1300);
    }
    const entered = await page.evaluate(() => location.hash);
    check('phone: spreading two fingers over a card zooms in and opens the page', entered === '#/fauna-milanese-7', { z0, afterSpread, entered });
    await pinch(cdp, 192, 400, 320, 60, 24);
    await page.waitForTimeout(1500);
    const left = await page.evaluate(() => ({ hash: location.hash, cls: document.documentElement.className }));
    check('phone: pinching the page small returns to the board', left.hash === '' && left.cls.includes('is-board'), left);
    check('phone: no page errors', errors.length === 0, errors);
  }

  await browser.close();
  console.log(results.join('\n'));
})().catch((e) => {
  console.log(results.join('\n'));
  console.error(e);
  process.exit(1);
});
