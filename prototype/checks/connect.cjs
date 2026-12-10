const path = require('path');
const { chromium } = require('playwright');
const { SURFACE, executablePath, outDir, session } = require('./harness.cjs');
const EXE = executablePath();
const OUT = outDir('connect');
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
  await page.keyboard.type('Connections');
  await page.keyboard.press('Escape');
  const t = await page.evaluate(() => { const r = document.querySelector('.board-card .thumb').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.mouse.click(t.x, t.y);
  await wait(1200);

  for (const [x, y, text] of [[500, 380, 'Start'], [1300, 380, 'Middle'], [900, 680, 'End']]) {
    await page.keyboard.press('s');
    await page.mouse.click(x, y);
    await page.keyboard.type(text);
    await page.keyboard.press('Escape');
  }
  await page.mouse.click(1820, 560);
  await page.mouse.move(500, 380);
  await wait(100);
  const dots = await q(`w.querySelectorAll('.connect-dot').length`);
  check('hovering a sticky shows four connection dots', dots === 4, { dots });
  const right = await q(`(() => { const d = w.querySelector('.connect-dot[data-side="right"]').getBoundingClientRect(); return { x: d.x + d.width / 2, y: d.y + d.height / 2 }; })()`);
  await page.mouse.move(right.x, right.y);
  await page.mouse.down();
  await page.mouse.move(1300, 380, { steps: 12 });
  await page.mouse.up();
  const links = await q(`w.querySelectorAll('.marks .link').length`);
  check('dragging from a dot to another sticky connects them', links === 1, { links });

  const mid = await q(`(() => { const r = w.querySelector('.marks .link .hit').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await page.mouse.click(mid.x, mid.y);
  await wait(100);
  const handles = await q(`w.querySelectorAll('.link-handle').length`);
  const bar = await page.evaluate(() => ({ hidden: document.querySelector('.selection-bar').hidden, buttons: document.querySelectorAll('.selection-bar [data-action]').length }));
  check('a selected connector shows its two ends and the selection bar', handles === 2 && !bar.hidden && bar.buttons >= 10, { handles, bar });
  await page.click('.selection-bar [data-action="style:curve"]');
  const curved = await q(`w.querySelector('.marks .link .line').getAttribute('d').includes('C')`);
  await page.click('.selection-bar [data-action="heads:both"]');
  const heads = await q(`(w.querySelector('.marks .link .head').getAttribute('d').match(/M/g) || []).length`);
  check('the bar switches to a curved line with arrows at both ends', curved && heads === 2, { curved, heads });
  await page.click('.selection-bar [data-action="style:elbow"]');

  const endHandle = await q(`(() => { const r = w.querySelector('.link-handle[data-end="to"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await page.mouse.move(endHandle.x, endHandle.y);
  await page.mouse.down();
  await page.mouse.move(900, 690, { steps: 12 });
  await page.mouse.up();
  await wait(600);
  const reattached = await page.evaluate(() => {
    const data = (document.querySelector('.surface-host')?.surfaceDoc?.() ?? JSON.parse(localStorage.getItem(Object.keys(localStorage).find((key) => key.startsWith('xdocs-surface-board-3') && key.endsWith('-desktop')))));
    const board = Object.values(data.spaces).find((s) => s.id !== 'root' && s.items.some((it) => it.type === 'link'));
    const link = board.items.find((it) => it.type === 'link');
    const end = board.items.find((it) => it.type === 'sticky' && it.text === 'End');
    return { to: link.to, endId: end ? end.id : null, stickies: board.items.filter((it) => it.type === 'sticky').map((it) => [it.id, it.text]) };
  });
  check('dragging the connector end onto another sticky reattaches it', reattached.to.item === reattached.endId, reattached);
  const endHandle2 = await q(`(() => { const r = w.querySelector('.link-handle[data-end="to"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await page.mouse.move(endHandle2.x, endHandle2.y);
  await page.mouse.down();
  await page.mouse.move(1500, 650, { steps: 10 });
  await page.mouse.up();
  await wait(500);
  const freed = await page.evaluate(() => {
    const data = (document.querySelector('.surface-host')?.surfaceDoc?.() ?? JSON.parse(localStorage.getItem(Object.keys(localStorage).find((key) => key.startsWith('xdocs-surface-board-3') && key.endsWith('-desktop')))));
    const board = Object.values(data.spaces).find((s) => s.id !== 'root' && s.items.some((it) => it.type === 'link'));
    return board.items.find((it) => it.type === 'link').to;
  });
  check('dropping the end on empty space disconnects it', freed.x !== undefined && freed.item === undefined, freed);
  await page.keyboard.down('Control');
  await page.keyboard.press('z');
  await page.keyboard.up('Control');
  await wait(100);

  const startSticky = await q(`(() => { const r = [...w.querySelectorAll(':scope > .sticky')].find((s) => s.textContent.includes('Start')).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  const lineBefore = await q(`w.querySelector('.marks .link .line').getAttribute('d')`);
  await page.mouse.move(startSticky.x, startSticky.y);
  await page.mouse.down();
  await page.mouse.move(startSticky.x - 120, startSticky.y + 140, { steps: 10 });
  await page.mouse.up();
  const lineAfter = await q(`w.querySelector('.marks .link .line').getAttribute('d')`);
  check('moving a connected sticky keeps the connector attached', lineBefore !== lineAfter);

  await page.keyboard.press('r');
  await page.mouse.move(1100, 520);
  await page.mouse.down();
  await page.mouse.move(1350, 640, { steps: 6 });
  await page.mouse.up();
  await page.mouse.click(1225, 580);
  await page.click('.selection-bar [data-action="shape:rounded"]');
  await page.click('.selection-bar [data-action="shape:triangle"]');
  const triangle = await q(`w.querySelector('.marks .shape .outline').getAttribute('d').split('L').length`);
  check('the bar changes a shape to a triangle', triangle === 3, { triangle });

  await page.keyboard.press('t');
  await page.mouse.click(400, 760);
  await page.keyboard.type('Big title');
  await page.keyboard.press('Escape');
  const textEl = await q(`(() => { const r = w.querySelector(':scope > .note').getBoundingClientRect(); return { x: r.x + 20, y: r.y + r.height / 2, h: r.height }; })()`);
  await page.mouse.click(textEl.x, textEl.y);
  await page.click('.selection-bar [data-action="text:l"]');
  const bigger = await q(`w.querySelector(':scope > .note').getBoundingClientRect().height`);
  check('the bar makes text larger', bigger > textEl.h * 2, { before: textEl.h, bigger });

  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.click('.selection-bar [data-action="align:left"]');
  const lefts = await q(`[...w.querySelectorAll(':scope > .sticky')].map((s) => Math.round(s.getBoundingClientRect().x))`);
  check('align left lines the stickies up', new Set(lefts).size === 1, { lefts });
  await page.screenshot({ path: path.join(OUT, 'k01-aligned.png') });
  await page.keyboard.down('Control');
  await page.keyboard.press('z');
  await page.keyboard.up('Control');
  await page.mouse.click(1820, 560);
  await page.mouse.move(1300, 380);
  await wait(150);
  await page.screenshot({ path: path.join(OUT, 'k02-board.png') });
  check('no page errors', errors.length === 0, errors);
  console.log(results.join('\n'));
  await browser.close();
})().catch((e) => {
  console.log(results.join('\n'));
  console.error(e);
  process.exit(1);
});
