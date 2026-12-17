/* eslint-disable @typescript-eslint/no-require-imports -- a plain Node script, run with node */
// Every screen of xDocs at eleven sizes and in both looks, each checked against the rules the design holds itself
// to: a button is one line (its label never wraps, its icon sits beside its words), a bar is one row, nothing is
// cut off or laid over anything else, targets are big enough for a finger, the top row's line and the page's first
// line sit where the family puts them, and nothing is red outside the board. Writes a frame of every screen and
// findings.txt / findings.json.
//
//   npm run screens -- [out dir]        (the app on http://localhost:3201 unless APP says otherwise)
//   SIZES=phone,desk LOOKS=bw npm run screens
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('@playwright/test');
const { executablePath } = require('../prototype/checks/harness.cjs');

const OUT = path.resolve(process.argv[2] || path.join('captures', 'screens', new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')));
const APP = process.env.APP || 'http://localhost:3201';
const phone = (width, height) => ({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices['Pixel 7'].userAgent });
const SIZES = {
  w280: phone(280, 653),
  w320: phone(320, 568),
  w360: phone(360, 740),
  w384: phone(384, 832),
  w393: phone(393, 873),
  sideways: phone(844, 390),
  tablet: { ...phone(820, 1180), userAgent: undefined },
  w1024: { viewport: { width: 1024, height: 768 } },
  w1280: { viewport: { width: 1280, height: 800 } },
  w1440: { viewport: { width: 1440, height: 900 } },
  w1891: { viewport: { width: 1891, height: 884 } },
};
const LOOKS = (process.env.LOOKS || 'bw,colour').split(',');
const only = process.env.SIZES ? process.env.SIZES.split(',') : null;

/** The rules, run inside the page. */
function findingsInPage() {
  const vw = innerWidth;
  const vh = innerHeight;
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.top > vh * 3) return false;
    for (let n = el; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05 || n.hidden) return false;
    }
    return true;
  };
  const label = (el) => (el.getAttribute('aria-label') || el.textContent || el.placeholder || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 36);
  const textRects = (el) => {
    const out = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      out.push([...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1));
    }
    return out;
  };
  const modal = document.querySelector('dialog[open]');
  const scope = modal || document;
  const onBoard = (el) => Boolean(el.closest('.world, .viewport > .world'));
  const controls = [...scope.querySelectorAll('button, a[href], [role="button"], [role="radio"], [role="menuitem"], [role="tab"], [role="switch"], select, input:not([type=hidden]), textarea')]
    .filter((el) => shown(el) && !onBoard(el));
  const isButton = (el) => el.matches('button, [role="button"], [role="radio"], [role="menuitem"], [role="tab"], [role="switch"]') || (el.matches('a') && getComputedStyle(el).display !== 'inline');
  const f = { wrapped: [], stacked: [], rows: [], cut: [], over: [], small: [], band: [], line: [], red: [], sideways: [] };

  for (const el of controls) {
    if (!isButton(el)) continue;
    const runs = textRects(el);
    // One line: no run of words breaks onto a second line.
    if (runs.some((rects) => new Set(rects.map((r) => Math.round(r.top / 4))).size > 1) && el.getBoundingClientRect().height <= 64) f.wrapped.push(label(el));
    // Icon beside words: nothing in a control sits wholly above or below anything else in it.
    const boxes = runs.flat();
    for (const icon of el.querySelectorAll('svg, img')) {
      const r = icon.getBoundingClientRect();
      if (r.height > 1 && r.height < 48) boxes.push(r);
    }
    if (el.getBoundingClientRect().height <= 64 && boxes.some((a, i) => boxes.some((b, j) => j > i && (a.bottom <= b.top + 1 || b.bottom <= a.top + 1)))) f.stacked.push(label(el));
    // Whole: no label cut short, except a name, which may end in an ellipsis.
    if (!el.closest('[data-name]') && (el.scrollWidth > el.clientWidth + 1 || [...el.querySelectorAll('*')].some((c) => c.scrollWidth > c.clientWidth + 1 && getComputedStyle(c).textOverflow === 'ellipsis'))) f.cut.push(label(el));
  }

  // A bar is one row: its controls never wrap onto a second line (a rail standing on its end is one column).
  for (const bar of scope.querySelectorAll('[role="toolbar"], .bar, .toolbar, .selection-bar, .chrome, .topbar, nav')) {
    if (!shown(bar) || onBoard(bar)) continue;
    const kids = [...bar.querySelectorAll('button, a[href], [role="switch"]')].filter(shown).map((el) => el.getBoundingClientRect()).filter((r) => r.height < 64);
    const rows = [];
    for (const r of kids) if (!rows.some((row) => r.top < row.bottom - 2 && r.bottom > row.top + 2)) rows.push(r);
    const cols = [];
    for (const r of kids) if (!cols.some((col) => r.left < col.right - 2 && r.right > col.left + 2)) cols.push(r);
    if (rows.length > 1 && cols.length > 1) f.rows.push(`${bar.getAttribute('aria-label') || String(bar.className).split(' ')[0]} (${rows.length} rows)`);
  }

  // Nothing laid over anything: words (where the letters really are) against controls, and controls against each other.
  // Words count where they show: an element that hides its overflow (a name ending in an ellipsis) clips them.
  const clipped = (el, rects) => {
    const cs = getComputedStyle(el);
    if (!/(hidden|clip)/.test(cs.overflowX + cs.overflowY)) return rects;
    const box = el.getBoundingClientRect();
    return rects
      .map((r) => ({ left: Math.max(r.left, box.left), right: Math.min(r.right, box.right), top: Math.max(r.top, box.top), bottom: Math.min(r.bottom, box.bottom) }))
      .filter((r) => r.right > r.left && r.bottom > r.top);
  };
  const words = [...scope.querySelectorAll('h1, h2, h3, p, label, li > span')].filter((el) => shown(el) && !onBoard(el)).map((el) => [el, clipped(el, textRects(el).flat())]);
  // A control counts where it shows: a row that scrolls or clips shows only what is inside it.
  const visible = (el) => {
    let r = el.getBoundingClientRect();
    r = { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (!/(auto|scroll|hidden|clip)/.test(cs.overflowX + cs.overflowY)) continue;
      const b = n.getBoundingClientRect();
      r = { ...r, left: Math.max(r.left, b.left), right: Math.min(r.right, b.right), top: Math.max(r.top, b.top), bottom: Math.min(r.bottom, b.bottom) };
    }
    return r;
  };
  const boxes = controls.map((el) => [el, visible(el)]).filter(([, r]) => r.right > r.left + 1 && r.bottom > r.top + 1);
  const hits = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 4 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 4;
  for (const [el, rects] of words)
    for (const [c, rc] of boxes) {
      if (el.contains(c) || c.contains(el) || el.closest('button, a, label') === c.closest('button, a, label')) continue;
      if (el.closest('[role="menu"], [data-layer]') || c.closest('[role="menu"], [data-layer]')) continue;
      if (rects.some((r) => hits(r, rc))) f.over.push(`${label(el)} / ${label(c)}`);
    }
  for (let i = 0; i < boxes.length; i += 1)
    for (let j = i + 1; j < boxes.length; j += 1) {
      const [a, ra] = boxes[i];
      const [b, rb] = boxes[j];
      if (a.contains(b) || b.contains(a) || (a.closest('label') === b.closest('label') && a.closest('label')) || a.closest('[data-layer], [role="menu"]') || b.closest('[data-layer], [role="menu"]')) continue;
      if (hits(ra, rb)) f.over.push(`${label(a)} / ${label(b)}`);
    }

  // Big enough for a finger: 40 tall and 36 wide (a link inside a sentence is part of its text, not a target).
  for (const [el] of boxes) {
    if (el.matches('a') && getComputedStyle(el).display === 'inline' && el.closest('p')) continue;
    // Its whole size, even when a row has scrolled part of it out of view.
    const box = el.matches('input[type=checkbox], input[type=radio]') && el.closest('label') ? el.closest('label').getBoundingClientRect() : el.getBoundingClientRect();
    if (box.height < 39.5 || box.width < 35.5) f.small.push(`${label(el)} ${Math.round(box.width)}x${Math.round(box.height)}`);
  }

  // The family's lines: the top row centred 57 px down (36 on a phone), a page's first line at 172 (120).
  const phoneWide = vw <= 640;
  const mark = [...document.querySelectorAll('.topbar .wordmark img, .chrome .wordmark img')].find(shown);
  if (mark && !document.documentElement.classList.contains('in-call')) {
    const r = mark.getBoundingClientRect();
    const want = phoneWide ? 36 : 57;
    if (Math.abs((r.top + r.bottom) / 2 - want) > 1) f.band.push(`top row at ${Math.round((r.top + r.bottom) / 2)}, not ${want}`);
  }
  const h1 = document.querySelector('main h1');
  if (h1 && shown(h1) && !document.documentElement.classList.contains('is-surface') && !modal) {
    const top = h1.getBoundingClientRect().top + scrollY;
    const want = phoneWide ? 120 : 172;
    if (Math.abs(top - want) > 2) f.line.push(`first line at ${Math.round(top)}, not ${want}`);
  }

  // No red outside the board: the one accent has one job.
  for (const el of scope.querySelectorAll('body *')) {
    if (onBoard(el) || el.closest('.sheet, .card') || !shown(el)) continue;
    const cs = getComputedStyle(el);
    for (const value of [cs.color, cs.borderTopColor, cs.backgroundColor]) {
      const m = value.match(/rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/);
      if (m && (m[4] === undefined || Number(m[4]) > 0.2) && Number(m[1]) > 170 && Number(m[2]) < 90 && Number(m[3]) < 90) {
        f.red.push(label(el));
        break;
      }
    }
  }

  if (document.documentElement.scrollWidth > vw + 1) f.sideways.push(`page is ${document.documentElement.scrollWidth} wide`);
  for (const key of Object.keys(f)) f[key] = [...new Set(f[key])].slice(0, 12);
  return f;
}

async function run(browser, size, options, look, report) {
  const context = await browser.newContext(options);
  if (look === 'colour') await context.addInitScript(() => localStorage.setItem('xdocs-colour', 'on'));
  const page = await context.newPage();
  const shot = async (name, { full = false } = {}) => {
    await page.waitForTimeout(600);
    const key = `${look}-${size}-${name}`;
    await page.screenshot({ path: path.join(OUT, `${key}.png`), fullPage: full });
    report[key] = await page.evaluate(findingsInPage);
  };
  const ready = () => page.waitForFunction(() => !document.documentElement.classList.contains('is-loading') && document.querySelector('.toolbar button'), null, { timeout: 45000 });
  try {
    await page.goto(APP + '/');
    await shot('01-landing', { full: true });
    await page.goto(APP + '/sign-in');
    await shot('02-sign-in');
    await page.goto(APP + '/join/not-a-real-link');
    await shot('03-dead-link');
    await page.goto(APP + '/sign-in?mode=create');
    await shot('04-make-account');
    await page.getByLabel('Name').fill('Ada Lovelace');
    await page.getByLabel('Email').fill(`screens-${look}-${size}-${Date.now()}@example.test`);
    await page.getByLabel(/^Password/).fill('pw-' + Math.random().toString(36).slice(2, 12));
    await page.keyboard.press('Enter');
    await page.waitForURL(APP + '/surfaces', { timeout: 30000 });
    await shot('05-yours-empty', { full: true });
    await page.goto(APP + '/');
    await shot('05b-landing-member', { full: true });
    await page.goto(APP + '/surfaces');
    await page.getByRole('button', { name: 'New surface' }).click();
    await shot('05c-templates');
    await page.locator('[data-template="plan"]').first().click();
    await page.waitForURL(/\/s\//, { timeout: 30000 });
    await ready();
    await shot('06-board');
    await page.locator('.world .sticky').first().click();
    await shot('07-board-picked');
    await page.keyboard.press('Escape');
    const more = page.locator('.toolbar [data-more]');
    if (await more.isVisible().catch(() => false)) {
      await more.click();
      await shot('07b-more-tools');
      await page.keyboard.press('Escape');
      // A second tap on the tool in use shows its options in the same row.
      const sticky = page.locator('.toolbar button[data-tool="sticky"]');
      if (await sticky.isVisible().catch(() => false)) {
        await sticky.click();
        await sticky.click();
        await shot('07c-tool-options');
        await page.keyboard.press('Escape');
        await page.locator('.toolbar button[data-tool="select"]').click();
      }
    }
    await page.locator('.share-button').click();
    await shot('08-share');
    await page.keyboard.press('Escape');
    await page.locator('.comments-button, [aria-label^="Comments"]').first().click().catch(() => {});
    await shot('09-comments');
    await page.keyboard.press('Escape');
    await page.locator('.world > .card').first().click();
    await page.waitForFunction(() => document.documentElement.classList.contains('is-reading-page'), null, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(1200);
    await shot('10-page');
    await page.locator('.page-menu-button').click().catch(() => {});
    await shot('11-page-menu');
    await page.keyboard.press('Escape');
    await page.goto(APP + '/surfaces');
    await page.waitForTimeout(1200);
    await shot('12-yours', { full: true });
    await page.goto(APP + '/settings');
    await shot('13-settings', { full: true });
  } catch (error) {
    console.log(`${look} ${size} stopped: ${String(error).split('\n')[0]}`);
    await page.screenshot({ path: path.join(OUT, `${look}-${size}-zz-stopped.png`) }).catch(() => {});
  }
  await context.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: executablePath() });
  const report = {};
  for (const look of LOOKS)
    for (const [size, options] of Object.entries(SIZES)) if (!only || only.includes(size)) await run(browser, size, options, look, report);
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'findings.json'), JSON.stringify(report, null, 1));
  const names = { wrapped: 'TWO LINES', stacked: 'ICON OVER WORDS', rows: 'BAR IN ROWS', cut: 'CUT', over: 'OVERLAP', small: 'SMALL', band: 'TOP ROW', line: 'FIRST LINE', red: 'RED', sideways: 'SIDEWAYS' };
  const totals = Object.fromEntries(Object.keys(names).map((k) => [k, 0]));
  const lines = [];
  for (const [screen, f] of Object.entries(report)) {
    const parts = [];
    for (const [key, name] of Object.entries(names))
      if (f[key].length) {
        totals[key] += f[key].length;
        parts.push(`${name}: ${f[key].join(' | ')}`);
      }
    if (parts.length) lines.push(`${screen}  ${parts.join(' ;; ')}`);
  }
  const summary = Object.entries(totals).map(([k, n]) => `${names[k]} ${n}`).join(', ');
  fs.writeFileSync(path.join(OUT, 'findings.txt'), `${summary}\n${lines.join('\n')}\n`);
  console.log(summary);
  console.log(`${Object.keys(report).length} screens, ${lines.length} with findings: ${path.join(OUT, 'findings.txt')}`);
  // A gate before each release: any finding fails the run.
  if (lines.length) process.exitCode = 1;
})();
