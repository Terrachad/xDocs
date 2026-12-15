const path = require('path');
const { chromium } = require('playwright');
const { SURFACE, executablePath, outDir, session } = require('./harness.cjs');
const EXE = executablePath();
const OUT = outDir('stickers');
const IMAGE = path.join(__dirname, '..', 'seed-a', 'media', 'xdocs-wordmark.png');
const results = [];
const check = (name, ok, detail) => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`);
const ACTIVE = `[...document.querySelectorAll('.viewport > .world')].find((w) => w.style.display !== 'none' && w.dataset.space)`;

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: EXE });
  const page = await (await browser.newContext({ ...session(), viewport: { width: 1891, height: 884 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.stack || e)));
  await page.goto(SURFACE);
  await page.waitForFunction(() => !document.documentElement.classList.contains('is-loading'));
  await page.waitForTimeout(700);
  const wait = (ms) => page.waitForTimeout(ms);
  const q = (expr) => page.evaluate(`(() => { const w = ${ACTIVE}; return ${expr}; })()`);

  await page.keyboard.press('b');
  await page.mouse.move(380, 740);
  await page.mouse.down();
  await page.mouse.move(640, 860, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.type('Reactions');
  await page.keyboard.press('Escape');
  const t = await page.evaluate(() => { const r = document.querySelector('.board-card .thumb').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.mouse.click(t.x, t.y);
  await wait(1200);

  await page.keyboard.press('i');
  await page.setInputFiles('input[type="file"]', IMAGE);
  await wait(800);
  const image = await q(`(() => { const el = w.querySelector(':scope > .image'); if (!el) return null; const r = el.getBoundingClientRect(); return { w: r.width, h: r.height, x: r.x, y: r.y, selected: el.classList.contains('is-selected') }; })()`);
  check('an image from the files lands on the board, selected', Boolean(image && image.selected && image.w > 100), image);

  await page.keyboard.press('k');
  const picks = await page.evaluate(() => document.querySelectorAll('.toolbar .sticker-pick').length);
  await page.click('.toolbar .sticker-pick[data-sticker="heart"]');
  await page.mouse.click(image.x + image.w + 120, image.y + 80);
  await page.click('.toolbar .sticker-pick[data-sticker="plus"]');
  await page.mouse.click(image.x + image.w + 260, image.y + 140);
  await page.click('.toolbar .sticker-pick[data-sticker="check"]');
  await page.mouse.click(image.x + 60, image.y + image.h + 90);
  const stickers = await q(`w.querySelectorAll(':scope > .sticker').length`);
  check('the sticker tool offers thirteen stickers and stamps several', picks === 13 && stickers === 3, { picks, stickers });
  await page.keyboard.press('Escape');

  const before = await q(`(() => { const r = w.querySelector(':scope > .image').getBoundingClientRect(); return r.width / r.height; })()`);
  await page.mouse.click(image.x + image.w / 2, image.y + image.h / 2);
  const handle = await q(`(() => { const r = w.querySelector('.resize-handle').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await page.mouse.move(handle.x, handle.y);
  await page.mouse.down();
  await page.mouse.move(handle.x + 120, handle.y + 10, { steps: 8 });
  await page.mouse.up();
  const after = await q(`(() => { const r = w.querySelector(':scope > .image').getBoundingClientRect(); return r.width / r.height; })()`);
  check('resizing an image keeps its proportions', Math.abs(after - before) < 0.02, { before, after });

  await page.mouse.click(1820, 560);
  const st = await q(`(() => { const r = w.querySelector(':scope > .sticker').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await page.mouse.move(st.x, st.y);
  await wait(100);
  const dot = await q(`(() => { const d = w.querySelector('.connect-dot[data-side="left"]'); if (!d) return null; const r = d.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  if (dot) {
    await page.mouse.move(dot.x, dot.y);
    await page.mouse.down();
    await page.mouse.move(image.x + image.w / 2, image.y + image.h / 2, { steps: 10 });
    await page.mouse.up();
  }
  const links = await q(`w.querySelectorAll('.marks .link').length`);
  check('a sticker connects to an image', links === 1, { dot: Boolean(dot), links });
  await page.mouse.click(1820, 560);
  await wait(200);
  await page.screenshot({ path: path.join(OUT, 's01-board-black.png') });
  const grey = await q(`getComputedStyle(w.querySelector(':scope > .image img')).filter`);
  check('black and white, the default, shows the image in greys', grey.includes('grayscale'), { grey });
  await page.click('.page-menu-button');
  await page.click('.page-menu [data-action="colour"]');
  await page.keyboard.press('Escape');
  await wait(300);
  const colour = await q(`getComputedStyle(w.querySelector(':scope > .image img')).filter`);
  check('Colour shows the image as it is', !colour.includes('grayscale'), { colour });
  await page.screenshot({ path: path.join(OUT, 's02-board-colour.png') });
  await page.click('.page-menu-button');
  await page.click('.page-menu [data-action="colour"]');
  await page.keyboard.press('Escape');
  check('no page errors', errors.length === 0, errors);
  console.log(results.join('\n'));
  await browser.close();
})().catch((e) => {
  console.log(results.join('\n'));
  console.error(e);
  process.exit(1);
});
