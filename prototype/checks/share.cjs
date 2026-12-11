const path = require('path');
const { chromium } = require('playwright');
const { SURFACE, executablePath, outDir, session } = require('./harness.cjs');
const EXE = executablePath();
const OUT = outDir('share');
const URL = SURFACE;
const results = [];
const check = (name, ok, detail) => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`);
const ACTIVE = `[...document.querySelectorAll('.viewport > .world')].find((w) => w.style.display !== 'none' && w.dataset.space)`;

async function fresh(browser) {
  const page = await (await browser.newContext({ ...session(), viewport: { width: 1891, height: 884 } })).newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e.stack || e)));
  return page;
}
const ready = (page) => page.waitForFunction(() => !document.documentElement.classList.contains('is-loading')).then(() => page.waitForTimeout(700));

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: EXE });
  const a = await fresh(browser);
  await a.goto(URL);
  await ready(a);
  await a.keyboard.press('b');
  await a.mouse.move(380, 740);
  await a.mouse.down();
  await a.mouse.move(640, 860, { steps: 6 });
  await a.mouse.up();
  await a.keyboard.type('Outer');
  await a.keyboard.press('Escape');
  const t = await a.evaluate(() => { const r = document.querySelector('.board-card .thumb').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await a.mouse.click(t.x, t.y);
  await a.waitForTimeout(1200);
  await a.keyboard.press('s');
  await a.mouse.click(700, 400);
  await a.keyboard.type('Shared sticky');
  await a.keyboard.press('Escape');
  await a.keyboard.press('b');
  await a.mouse.move(1100, 500);
  await a.mouse.down();
  await a.mouse.move(1400, 700, { steps: 6 });
  await a.mouse.up();
  await a.keyboard.type('Inner');
  await a.keyboard.press('Escape');
  const inner = await a.evaluate(`(() => { const r = (${ACTIVE}).querySelector(':scope > .board-card .thumb').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await a.mouse.click(inner.x, inner.y);
  await a.waitForTimeout(1200);
  await a.keyboard.press('s');
  await a.mouse.click(900, 420);
  await a.keyboard.type('Deep');
  await a.keyboard.press('Escape');
  await a.waitForTimeout(600);
  const deepHash = await a.evaluate(() => location.hash);
  await a.reload();
  await ready(a);
  const afterReload = await a.evaluate(() => ({ hash: location.hash, place: document.querySelector('.place').textContent, back: document.querySelector('.close-button').getAttribute('aria-label') }));
  check('a board link reloads straight into that nested board', afterReload.hash === deepHash && afterReload.place === 'Inner' && afterReload.back === 'Back to Outer', { deepHash, afterReload });
  await a.goBack();
  await a.waitForTimeout(1300);
  const up1 = await a.evaluate(() => document.querySelector('.place').textContent);
  await a.goBack();
  await a.waitForTimeout(1300);
  const up2 = await a.evaluate(() => location.hash);
  check('Back then climbs one level at a time', up1 === 'Outer' && up2 === '', { up1, up2 });

  await a.goForward();
  await a.waitForTimeout(300);
  await a.keyboard.press('Escape');
  await a.waitForTimeout(1300);
  const t2 = await a.evaluate(() => { const r = document.querySelector('.board-card .thumb').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await a.mouse.click(t2.x, t2.y);
  await a.waitForTimeout(1200);
  await a.click('.share-button');
  await a.waitForTimeout(300);
  const viewLink = await a.evaluate(() => document.querySelector('.share-link').value);
  await a.screenshot({ path: path.join(OUT, 'h01-share-dialog.png') });
  await a.click('.share [data-role="edit"]');
  await a.waitForTimeout(300);
  const editLink = await a.evaluate(() => document.querySelector('.share-link').value);
  check('the share dialog makes a view link and an edit link', viewLink.includes('#share=') && editLink.includes('#share=') && viewLink !== editLink, { length: viewLink.length });
  await a.keyboard.press('Escape');

  const b = await fresh(browser);
  await b.goto(viewLink);
  await ready(b);
  const viewState = await b.evaluate(() => ({
    place: document.querySelector('.place').textContent,
    banner: !document.querySelector('.share-banner').hidden,
    toolbar: getComputedStyle(document.querySelector('.toolbar')).display,
    viewOnly: document.documentElement.classList.contains('is-view-only'),
  }));
  check('a view link opens the copy where it was shared, read only', viewState.place === 'Outer' && viewState.banner && viewState.toolbar === 'none' && viewState.viewOnly, viewState);
  const sticky = await b.evaluate(`(() => { const r = (${ACTIVE}).querySelector(':scope > .sticky').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, t: (${ACTIVE}).querySelector(':scope > .sticky').style.transform }; })()`);
  await b.mouse.move(sticky.x, sticky.y);
  await b.mouse.down();
  await b.mouse.move(sticky.x + 150, sticky.y + 100, { steps: 6 });
  await b.mouse.up();
  await b.keyboard.press('s');
  await b.keyboard.press('Delete');
  const unchanged = await b.evaluate(`(${ACTIVE}).querySelector(':scope > .sticky').style.transform`);
  const ownSaved = await b.evaluate(() => localStorage.getItem(Object.keys(localStorage).find((key) => key.startsWith('xdocs-surface-board-3') && key.endsWith('-desktop'))));
  check('view only: nothing moves or changes, and nothing is saved', unchanged === sticky.t && ownSaved === null, { unchanged, ownSaved: Boolean(ownSaved) });
  await b.screenshot({ path: path.join(OUT, 'h02-view-copy.png') });
  await b.keyboard.press('Escape');
  await b.waitForTimeout(1300);
  const bRoot = await b.evaluate(() => ({ place: document.querySelector('.place').textContent, cls: document.documentElement.className }));
  check('the viewer can still go back to the shared surface', bRoot.cls.includes('is-board') && bRoot.place === '', bRoot);

  const c = await fresh(browser);
  await c.goto(editLink);
  await ready(c);
  await c.keyboard.press('s');
  await c.mouse.click(1400, 300);
  await c.keyboard.type('Added by the guest');
  await c.keyboard.press('Escape');
  const added = await c.evaluate(`(${ACTIVE}).querySelectorAll(':scope > .sticky').length`);
  c.once('dialog', (d) => d.accept());
  await c.click('.share-banner .keep-copy');
  await c.waitForTimeout(700);
  const kept = await c.evaluate(() => ({ saved: Boolean(localStorage.getItem(Object.keys(localStorage).find((key) => key.startsWith('xdocs-surface-board-3') && key.endsWith('-desktop')))), hash: location.hash, banner: document.querySelector('.share-banner').hidden }));
  check('an edit link lets the guest add to their copy, and Keep a copy saves it', added === 2 && kept.saved && !kept.hash.includes('share') && kept.banner, { added, ...kept });
  check('no page errors', [...a.errors, ...b.errors, ...c.errors].length === 0, [...a.errors, ...b.errors, ...c.errors]);
  console.log(results.join('\n'));
  await browser.close();
})().catch((e) => { console.log(results.join('\n')); console.error(e); process.exit(1); });
