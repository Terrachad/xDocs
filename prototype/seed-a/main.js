// Proportions measured on the wordmark at 1920 px: the D is 219 wide with a 40 px bowl radius,
// the o's corner radius is 26 against a 104 x-height.
const MARK = {
  dBowlRadiusOverWidth: 40 / 219,
  oRadiusOverHeight: 26 / 104,
};

const MOTION = {
  pushInMs: 760,
  pullBackMs: 880,
  pushIn: cubicBezier(0.46, 0, 0.12, 1),
  pullBack: cubicBezier(0.64, 0, 0.16, 1),
  settle: cubicBezier(0.22, 0.7, 0.18, 1),
  settleMinMs: 240,
  neighbourDelayMs: 26,
  neighbourFade: [0.45, 0.85],
  labelFade: [0, 0.2],
  surfaceHeadFade: [0, 0.28],
  readingChromeIn: [0.84, 1],
  firstRevealMs: 420,
  reducedFadeMs: 160,
  wheelScrubPerPx: 1 / 440,
  wheelLinePx: 16,
  pinchGain: 1.6,
  pinchStartRatio: 0.03,
  scrubIdleMs: 150,
  commitFromEdge: 0.12,
  outlineScrollMs: 640,
  outlineScroll: cubicBezier(0.6, 0, 0.18, 1),
  hoverLiftPx: 8,
  focusRingPx: 2.5,
  focusGapPx: 8,
  labelGapPx: 14,
  clipUnrollPower: 2.2,
  spyLinePx: 160,
};

const LAYOUTS = {
  desktop: {
    columns: 6, pageWidth: 760, side: 96, pageTop: 104, pageBottom: 168, headTop: 104, headH: 232,
    gapX: 40, gapY: 40, labelH: 58, bottom: 72, cardRatio: 1.3, pad: [112, 96, 136], type: [49, 26, 19],
    surfaceType: [49, 17], labelType: [15, 13], outlineGap: 72, outlineRoom: 280,
  },
  tablet: {
    columns: 3, pageWidth: 680, side: 48, pageTop: 96, pageBottom: 140, headTop: 104, headH: 232,
    gapX: 28, gapY: 36, labelH: 56, bottom: 48, cardRatio: 1.3, pad: [96, 72, 120], type: [44, 24, 18],
    surfaceType: [44, 16], labelType: [15, 13], outlineGap: 56, outlineRoom: Infinity,
  },
  phone: {
    columns: 2, pageWidth: 0, side: 16, pageTop: 68, pageBottom: 88, headTop: 66, headH: 168,
    gapX: 12, gapY: 14, labelH: 46, bottom: 20, cardRatio: 1.18, pad: [48, 22, 64], type: [32, 21, 17],
    surfaceType: [30, 14], labelType: [13, 11.5], outlineGap: 0, outlineRoom: Infinity,
  },
};

const FACES_TO_MEASURE = ['500 49px Unbounded', '400 19px Onest', '500 15px Onest', '600 16px Onest'];

const root = document.documentElement;
const stage = document.querySelector('.stage');
const surfaceHead = document.querySelector('.surface-head');
const backButton = document.querySelector('.back');
const wordmark = document.querySelector('.wordmark');
const outline = document.querySelector('.outline');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

const cards = [];
const sheets = [];
const labels = [];
const heights = [];
let slots = [];
let layout = null;

let mode = 'surface';
let openIndex = -1;
let pageScroll = 0;
let progress = 0;
let rafId = 0;
let scrub = null;
let pinch = null;
let ignoreNextPop = false;
let layoutPending = false;
let outlineHeadings = [];

function cubicBezier(x1, y1, x2, y2) {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t) => ((ay * t + by) * t + cy) * t;
  const slopeX = (t) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i += 1) {
      const error = sampleX(t) - x;
      if (Math.abs(error) < 1e-6) return sampleY(t);
      const slope = slopeX(t);
      if (Math.abs(slope) < 1e-6) break;
      t -= error / slope;
    }
    let lo = 0;
    let hi = 1;
    t = x;
    while (hi - lo > 1e-6) {
      if (sampleX(t) < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return sampleY(t);
  };
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ramp = ([from, to], v) => {
  const t = clamp01((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function buildSheet(page) {
  const sheet = element('article', 'sheet');
  const title = element('h1', '', page.title);
  title.tabIndex = -1;
  sheet.append(title, element('p', 'meta', page.meta));
  for (const block of page.blocks) {
    if (block.h) sheet.append(element('h2', '', block.h));
    if (block.p) sheet.append(element('p', '', block.p));
    if (block.list) {
      const list = element('ol');
      for (const item of block.list) list.append(element('li', '', item));
      sheet.append(list);
    }
    if (block.rows) {
      const isReadings = page.slug !== 'design-language';
      const rows = element('dl', isReadings ? 'rows is-readings' : 'rows');
      for (const [term, detail] of block.rows) {
        const row = element('div');
        row.append(element('dt', '', term), element('dd', '', detail));
        rows.append(row);
      }
      sheet.append(rows);
    }
  }
  return sheet;
}

function build() {
  pages.forEach((page, i) => {
    const card = element('a', 'card');
    card.href = `#/${page.slug}`;
    card.setAttribute('aria-label', `Open ${page.title}`);
    const lift = element('div', 'lift');
    const sheet = buildSheet(page);
    sheet.setAttribute('aria-hidden', 'true');
    lift.append(sheet);
    card.append(lift);

    const label = element('div', 'label');
    label.setAttribute('aria-hidden', 'true');
    label.append(element('span', 't', page.title), element('span', 'm', page.meta), element('span', 'm is-short', page.meta.split(' · ')[0]));

    card.addEventListener('click', (event) => {
      if (!card.hasAttribute('href')) return;
      event.preventDefault();
      requestOpen(i);
    });
    card.addEventListener('pointerenter', () => setHover(i, true));
    card.addEventListener('pointerleave', () => setHover(i, false));

    stage.append(card, label);
    cards.push(card);
    sheets.push(sheet);
    labels.push(label);
  });
}

function setHover(i, on) {
  const active = on && mode === 'surface';
  cards[i].classList.toggle('is-hover', active);
  labels[i].classList.toggle('is-hover', active);
}

function measureLayout() {
  const vw = root.clientWidth;
  const vh = window.innerHeight;
  const kind = vw < 720 ? 'phone' : vw < 1200 ? 'tablet' : 'desktop';
  const L = LAYOUTS[kind];
  const pageWidth = kind === 'phone' ? vw - 16 : Math.min(L.pageWidth, vw - 2 * L.side);
  const dRadius = Math.round(pageWidth * MARK.dBowlRadiusOverWidth);
  const buttonHeight = kind === 'phone' ? 36 : 40;

  root.classList.remove('kind-desktop', 'kind-tablet', 'kind-phone');
  root.classList.add(`kind-${kind}`);
  const vars = {
    '--page-w': `${pageWidth}px`,
    '--d-radius': `${dRadius}px`,
    '--pad-top': `${L.pad[0]}px`,
    '--pad-x': `${L.pad[1]}px`,
    '--pad-bottom': `${L.pad[2]}px`,
    '--t-title': `${L.type[0]}px`,
    '--t-head': `${L.type[1]}px`,
    '--t-body': `${L.type[2]}px`,
    '--t-surface': `${L.surfaceType[0]}px`,
    '--t-surface-sub': `${L.surfaceType[1]}px`,
    '--label-t': `${L.labelType[0]}px`,
    '--label-m': `${L.labelType[1]}px`,
    '--side': `${L.side}px`,
    '--head-top': `${L.headTop}px`,
    '--page-top': `${L.pageTop}px`,
    '--button-h': `${buttonHeight}px`,
    '--button-radius': `${Math.round(buttonHeight * MARK.oRadiusOverHeight)}px`,
  };
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);

  sheets.forEach((sheet, i) => {
    if (cards[i].style.display === 'none') return;
    sheet.style.height = 'auto';
    heights[i] = sheet.offsetHeight;
  });

  const count = pages.length;
  const rows = Math.ceil(count / L.columns);
  const byWidth = (vw - 2 * L.side - (L.columns - 1) * L.gapX) / L.columns;
  const roomForCards = vh - L.headH - L.bottom - rows * L.labelH - (rows - 1) * L.gapY;
  const byHeight = roomForCards / (rows * L.cardRatio);
  const cardWidth = Math.floor(Math.max(60, Math.min(byWidth, byHeight)));
  const cardHeight = cardWidth * L.cardRatio;
  const blockWidth = L.columns * cardWidth + (L.columns - 1) * L.gapX;
  const blockHeight = rows * (cardHeight + L.labelH) + (rows - 1) * L.gapY;
  const left = Math.round((vw - blockWidth) / 2);
  const top = Math.round(L.headH + Math.max(0, (vh - L.headH - L.bottom - blockHeight) / 2));

  slots = pages.map((_, i) => {
    const column = i % L.columns;
    const row = Math.floor(i / L.columns);
    return {
      column,
      row,
      x: left + column * (cardWidth + L.gapX),
      y: top + row * (cardHeight + L.labelH + L.gapY),
      w: cardWidth,
      h: cardHeight,
      s: cardWidth / pageWidth,
    };
  });

  root.style.setProperty('--card-w', `${cardWidth}px`);
  slots.forEach((slot, i) => {
    cards[i].style.setProperty('--lift', `${-MOTION.hoverLiftPx / slot.s}px`);
    cards[i].style.setProperty('--focus-w', `${MOTION.focusRingPx / slot.s}px`);
    cards[i].style.setProperty('--focus-gap', `${MOTION.focusGapPx / slot.s}px`);
  });

  const pageLeft = Math.round((vw - pageWidth) / 2);
  const outlineLeft = pageLeft + pageWidth + L.outlineGap;
  const outlineFits = kind === 'desktop' && vw - (pageLeft + pageWidth) >= L.outlineRoom;
  root.style.setProperty('--outline-left', `${outlineLeft}px`);

  layout = { kind, L, vw, vh, pageWidth, pageLeft, pageTop: L.pageTop, clipHeight: pageWidth * L.cardRatio, outlineFits };
}

function slotDistance(a, b) {
  return Math.hypot(slots[a].column - slots[b].column, slots[a].row - slots[b].row);
}

function place(i, x, y, scale, opacity, labelOpacity, clipHeight, zoom) {
  cards[i].style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  cards[i].style.opacity = opacity >= 1 ? '' : String(opacity);
  cards[i].style.visibility = opacity <= 0 ? 'hidden' : '';
  sheets[i].style.height = `${clipHeight}px`;
  labels[i].style.transform = `translate(${x}px, ${y + slots[i].h * zoom + MOTION.labelGapPx}px)`;
  labels[i].style.opacity = String(labelOpacity);
  labels[i].style.visibility = labelOpacity <= 0 ? 'hidden' : '';
}

function setReadingChrome(amount) {
  const visible = amount > 0;
  backButton.style.opacity = String(amount);
  backButton.style.visibility = visible ? '' : 'hidden';
  backButton.style.pointerEvents = amount >= 1 ? '' : 'none';
  const showOutline = visible && layout.outlineFits && outlineHeadings.length > 1;
  outline.style.opacity = String(amount);
  outline.style.visibility = showOutline ? '' : 'hidden';
  outline.style.pointerEvents = amount >= 1 ? '' : 'none';
}

function renderSurface() {
  slots.forEach((slot, i) => place(i, slot.x, slot.y, slot.s, 1, 1, layout.clipHeight, 1));
  surfaceHead.style.opacity = '';
  setReadingChrome(0);
}

// The open card and its page are one similarity transform apart, so the whole surface zooms about
// that transform's fixed point: the page shrinks straight into its slot and every neighbour moves
// on the same zoom field. Neighbours may lag only in how they fade, never in where they are.
function render(main, fadeProgressOf = () => main) {
  if (openIndex < 0) {
    renderSurface();
    return;
  }
  const open = slots[openIndex];
  const a = 1 / open.s;
  const targetX = layout.pageLeft;
  const targetY = layout.pageTop - pageScroll;
  const fixedX = (targetX - open.x * a) / (1 - a);
  const fixedY = (targetY - open.y * a) / (1 - a);

  const zoom = Math.pow(open.s, -main);
  slots.forEach((slot, i) => {
    const x = fixedX + (slot.x - fixedX) * zoom;
    const y = fixedY + (slot.y - fixedY) * zoom;
    const isOpen = i === openIndex;
    const fade = isOpen ? main : fadeProgressOf(i);
    const clip = isOpen ? lerp(layout.clipHeight, heights[i], Math.pow(main, MOTION.clipUnrollPower)) : layout.clipHeight;
    const opacity = isOpen ? 1 : 1 - ramp(MOTION.neighbourFade, fade);
    const labelOpacity = 1 - ramp(MOTION.labelFade, fade);
    place(i, x, y, slot.s * zoom, opacity, labelOpacity, clip, zoom);
  });

  surfaceHead.style.opacity = String(1 - ramp(MOTION.surfaceHeadFade, main));
  setReadingChrome(ramp(MOTION.readingChromeIn, main));
}

function travel(from, to, durationMs, ease, staggered, done) {
  cancelAnimationFrame(rafId);
  const delays = slots.map((_, i) => (staggered && i !== openIndex ? slotDistance(i, openIndex) * MOTION.neighbourDelayMs : 0));
  const total = durationMs + Math.max(...delays);
  const start = performance.now();
  stage.classList.add('is-moving');
  const step = (now) => {
    const elapsed = now - start;
    progress = lerp(from, to, ease(clamp01(elapsed / durationMs)));
    render(progress, (i) => lerp(from, to, ease(clamp01((elapsed - delays[i]) / durationMs))));
    if (elapsed < total) {
      rafId = requestAnimationFrame(step);
    } else {
      stage.classList.remove('is-moving');
      done();
    }
  };
  rafId = requestAnimationFrame(step);
}

function fadeSwap(apply) {
  cancelAnimationFrame(rafId);
  const half = MOTION.reducedFadeMs / 2;
  const start = performance.now();
  let swapped = false;
  const step = (now) => {
    const elapsed = now - start;
    if (!swapped && elapsed >= half) {
      swapped = true;
      apply();
    }
    const level = elapsed < half ? 1 - elapsed / half : (elapsed - half) / half;
    document.body.style.opacity = String(clamp01(level));
    if (elapsed < MOTION.reducedFadeMs) rafId = requestAnimationFrame(step);
    else document.body.style.opacity = '';
  };
  rafId = requestAnimationFrame(step);
}

function enterReading() {
  const i = openIndex;
  const restoreScroll = pageScroll;
  mode = 'reading';
  progress = 1;
  pageScroll = 0;
  root.classList.remove('is-surface');
  stage.classList.add('is-reading');
  document.body.style.height = `${layout.pageTop + heights[i] + layout.L.pageBottom}px`;
  render(1);
  sheets[i].style.height = 'auto';
  sheets[i].removeAttribute('aria-hidden');
  cards[i].removeAttribute('href');
  cards[i].removeAttribute('aria-label');
  cards[i].tabIndex = -1;
  cards.forEach((card, j) => {
    if (j !== i) card.style.display = 'none';
    labels[j].style.display = 'none';
    setHover(j, false);
  });
  wordmark.href = '#/';
  window.scrollTo(0, restoreScroll);
  updateOutlineSpy();
  sheets[i].querySelector('h1').focus({ preventScroll: true });
}

function leaveReading() {
  const i = openIndex;
  pageScroll = window.scrollY;
  stage.classList.remove('is-reading');
  cards.forEach((card, j) => {
    card.style.display = '';
    labels[j].style.display = '';
  });
  render(1);
  root.classList.add('is-surface');
  document.body.style.height = '';
  window.scrollTo(0, 0);
  sheets[i].setAttribute('aria-hidden', 'true');
  cards[i].href = `#/${pages[i].slug}`;
  cards[i].setAttribute('aria-label', `Open ${pages[i].title}`);
  cards[i].removeAttribute('tabindex');
  wordmark.removeAttribute('href');
}

function markOpen(i, on) {
  cards[i].classList.toggle('is-open', on);
  labels[i].classList.toggle('is-open', on);
}

function landOnSurface() {
  const i = openIndex;
  if (i >= 0) markOpen(i, false);
  openIndex = -1;
  pageScroll = 0;
  progress = 0;
  mode = 'surface';
  outlineHeadings = [];
  outline.replaceChildren();
  renderSurface();
  if (i >= 0) cards[i].focus({ preventScroll: true });
  if (layoutPending) relayout();
}

function open(i) {
  if (mode !== 'surface') return;
  openIndex = i;
  pageScroll = 0;
  mode = 'travel';
  markOpen(i, true);
  buildOutline(i);
  if (reduceMotion.matches) {
    fadeSwap(enterReading);
    return;
  }
  travel(0, 1, MOTION.pushInMs, MOTION.pushIn, false, enterReading);
}

function close() {
  if (mode !== 'reading') return;
  mode = 'travel';
  leaveReading();
  if (reduceMotion.matches) {
    fadeSwap(landOnSurface);
    return;
  }
  travel(1, 0, MOTION.pullBackMs, MOTION.pullBack, true, landOnSurface);
}

function slugFromHash() {
  const match = location.hash.match(/^#\/([\w-]+)$/);
  return match ? match[1] : null;
}

function requestOpen(i) {
  if (mode !== 'surface') return;
  history.pushState({ slug: pages[i].slug, fromSurface: true }, '', `#/${pages[i].slug}`);
  open(i);
}

function recordClosed() {
  if (history.state && history.state.fromSurface) {
    ignoreNextPop = true;
    history.back();
  } else {
    history.pushState({}, '', location.pathname + location.search);
  }
}

function requestClose() {
  if (mode !== 'reading') return;
  recordClosed();
  close();
}

window.addEventListener('popstate', () => {
  if (ignoreNextPop) {
    ignoreNextPop = false;
    return;
  }
  const slug = slugFromHash();
  const i = pages.findIndex((page) => page.slug === slug);
  if (i >= 0 && mode === 'surface') open(i);
  else if (i < 0 && mode === 'reading') close();
});

function cardAt(x, y) {
  return slots.findIndex((slot) => x >= slot.x && x <= slot.x + slot.w && y >= slot.y && y <= slot.y + slot.h + layout.L.labelH);
}

function beginScrub(fromReading, i) {
  if (fromReading) {
    mode = 'scrub';
    leaveReading();
    progress = 1;
  } else {
    openIndex = i;
    pageScroll = 0;
    mode = 'scrub';
    progress = 0;
    markOpen(i, true);
    buildOutline(i);
    cards.forEach((_, j) => setHover(j, false));
  }
  stage.classList.add('is-moving');
  scrub = { fromReading, direction: fromReading ? -1 : 1, idle: 0 };
}

function scrubTo(value) {
  progress = clamp01(value);
  render(progress);
}

function endScrub() {
  if (!scrub) return;
  clearTimeout(scrub.idle);
  const towardPage = scrub.direction > 0;
  const target = towardPage ? (progress > MOTION.commitFromEdge ? 1 : 0) : (progress < 1 - MOTION.commitFromEdge ? 0 : 1);
  const span = target === 1 ? MOTION.pushInMs : MOTION.pullBackMs;
  const durationMs = Math.max(MOTION.settleMinMs, span * Math.abs(target - progress));
  const slug = pages[openIndex].slug;
  const wasReading = scrub.fromReading;
  scrub = null;
  mode = 'travel';
  travel(progress, target, durationMs, MOTION.settle, target === 0, () => {
    if (target === 1) {
      enterReading();
      if (!wasReading) history.pushState({ slug, fromSurface: true }, '', `#/${slug}`);
    } else {
      landOnSurface();
      if (wasReading) recordClosed();
    }
  });
}

window.addEventListener(
  'wheel',
  (event) => {
    if (!event.ctrlKey) {
      if (mode === 'travel' || mode === 'scrub') event.preventDefault();
      return;
    }
    event.preventDefault();
    if (mode === 'travel') return;
    const delta = event.deltaY * (event.deltaMode === 1 ? MOTION.wheelLinePx : 1);
    if (mode === 'reading') {
      if (delta <= 0) return;
      beginScrub(true);
    } else if (mode === 'surface') {
      if (delta >= 0) return;
      const i = cardAt(event.clientX, event.clientY);
      if (i < 0) return;
      beginScrub(false, i);
    }
    if (!scrub) return;
    if (delta !== 0) scrub.direction = delta < 0 ? 1 : -1;
    scrubTo(progress - delta * MOTION.wheelScrubPerPx);
    clearTimeout(scrub.idle);
    scrub.idle = setTimeout(endScrub, MOTION.scrubIdleMs);
  },
  { passive: false },
);

function touchSpread(touches) {
  return Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
}

window.addEventListener(
  'touchstart',
  (event) => {
    if (event.touches.length === 2 && (mode === 'surface' || mode === 'reading')) {
      pinch = { start: touchSpread(event.touches), from: null };
    }
  },
  { passive: true },
);

window.addEventListener(
  'touchmove',
  (event) => {
    if (!pinch || event.touches.length !== 2) return;
    event.preventDefault();
    const ratio = touchSpread(event.touches) / pinch.start;
    if (pinch.from === null) {
      if (mode === 'reading' && ratio < 1 - MOTION.pinchStartRatio) {
        beginScrub(true);
      } else if (mode === 'surface' && ratio > 1 + MOTION.pinchStartRatio) {
        const midX = (event.touches[0].clientX + event.touches[1].clientX) / 2;
        const midY = (event.touches[0].clientY + event.touches[1].clientY) / 2;
        const i = cardAt(midX, midY);
        if (i < 0) return;
        beginScrub(false, i);
      } else {
        return;
      }
      pinch.from = progress;
    }
    const next = clamp01(pinch.from + Math.log(ratio) * MOTION.pinchGain);
    if (next !== progress) scrub.direction = next > progress ? 1 : -1;
    scrubTo(next);
  },
  { passive: false },
);

window.addEventListener('touchend', () => {
  if (pinch && pinch.from !== null) endScrub();
  pinch = null;
});

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && mode === 'reading') {
    event.preventDefault();
    requestClose();
  }
});

backButton.addEventListener('click', requestClose);
wordmark.addEventListener('click', (event) => {
  event.preventDefault();
  requestClose();
});

function headingY(heading) {
  return layout.pageTop + heading.offsetTop;
}

function buildOutline(i) {
  outline.replaceChildren();
  outlineHeadings = [...sheets[i].querySelectorAll('h2')];
  for (const heading of outlineHeadings) {
    const item = element('button', '', heading.textContent);
    item.type = 'button';
    item.addEventListener('click', () => scrollToY(headingY(heading) - layout.pageTop));
    outline.append(item);
  }
}

function scrollToY(target) {
  const to = Math.max(0, Math.min(target, document.body.scrollHeight - window.innerHeight));
  if (reduceMotion.matches) {
    window.scrollTo(0, to);
    return;
  }
  cancelAnimationFrame(rafId);
  const from = window.scrollY;
  const start = performance.now();
  const step = (now) => {
    const t = clamp01((now - start) / MOTION.outlineScrollMs);
    window.scrollTo(0, lerp(from, to, MOTION.outlineScroll(t)));
    if (t < 1 && mode === 'reading') rafId = requestAnimationFrame(step);
  };
  rafId = requestAnimationFrame(step);
}

function updateOutlineSpy() {
  if (mode !== 'reading' || outlineHeadings.length === 0) return;
  const line = window.scrollY + MOTION.spyLinePx;
  let current = 0;
  outlineHeadings.forEach((heading, i) => {
    if (headingY(heading) <= line) current = i;
  });
  [...outline.children].forEach((item, i) => item.setAttribute('aria-current', i === current ? 'true' : 'false'));
}

window.addEventListener('scroll', updateOutlineSpy, { passive: true });

function relayout() {
  if (mode === 'travel' || mode === 'scrub') {
    layoutPending = true;
    return;
  }
  layoutPending = false;
  if (mode === 'reading') {
    const i = openIndex;
    const ratio = window.scrollY / Math.max(1, document.body.scrollHeight);
    measureLayout();
    sheets[i].style.height = 'auto';
    document.body.style.height = `${layout.pageTop + heights[i] + layout.L.pageBottom}px`;
    render(1);
    sheets[i].style.height = 'auto';
    window.scrollTo(0, ratio * document.body.scrollHeight);
    updateOutlineSpy();
    layoutPending = true;
  } else {
    measureLayout();
    renderSurface();
  }
}

let resizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(relayout, 120);
});

function reveal() {
  if (reduceMotion.matches) {
    root.classList.remove('is-loading');
    return;
  }
  document.body.style.opacity = '0';
  root.classList.remove('is-loading');
  const start = performance.now();
  const step = (now) => {
    const t = clamp01((now - start) / MOTION.firstRevealMs);
    document.body.style.opacity = t < 1 ? String(MOTION.settle(t)) : '';
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

async function start() {
  build();
  await Promise.all(FACES_TO_MEASURE.map((face) => document.fonts.load(face)));
  await document.fonts.ready;
  measureLayout();
  const i = pages.findIndex((page) => page.slug === slugFromHash());
  if (i >= 0) {
    openIndex = i;
    markOpen(i, true);
    buildOutline(i);
    history.replaceState({ slug: pages[i].slug, fromSurface: false }, '', `#/${pages[i].slug}`);
    enterReading();
  } else {
    renderSurface();
  }
  reveal();
}

start();
