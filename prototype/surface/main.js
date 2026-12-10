// Proportions measured on the wordmark at 1920 px: the D is 219 wide with a 40 px bowl radius,
// the o's corner radius is 26 against a 104 x-height, and the x's strokes run at 37 degrees.
const MARK = {
  dBowlRadiusOverWidth: 40 / 219,
  oRadiusOverHeight: 26 / 104,
  xStrokeAngle: (37 * Math.PI) / 180,
};

const MOTION = {
  pushInMs: 760,
  pullBackMs: 880,
  pushIn: cubicBezier(0.46, 0, 0.12, 1),
  pullBack: cubicBezier(0.64, 0, 0.16, 1),
  settle: cubicBezier(0.22, 0.7, 0.18, 1),
  settleMinMs: 240,
  othersFade: [0.45, 0.85],
  candidateFade: [0.75, 0.97],
  labelFade: [0, 0.2],
  readingChromeIn: [0.86, 1],
  boardChromeOut: [0, 0.3],
  othersReturnMs: 260,
  firstRevealMs: 420,
  reducedFadeMs: 160,
  wheelZoomPerPx: 0.0022,
  wheelLinePx: 16,
  pinchZoomGain: 1,
  enterAtZoom: 0.92,
  returnAtProgress: 0.88,
  scrubIdleMs: 150,
  outlineScrollMs: 640,
  outlineScroll: cubicBezier(0.6, 0, 0.18, 1),
  clipUnrollPower: 2.2,
  dragThresholdPx: 5,
  hoverLiftPx: -8,
  spyLinePx: 160,
  saveDelayMs: 400,
};

const BOARD = {
  minZoom: 0.06,
  maxZoom: 1,
  gap: 0.16,
  noteWidth: 0.62,
  frameGap: 2.5,
  titleHeight: 0.86,
  labelGap: 0.05,
  labelHeight: 0.26,
  linkGap: 0.03,
  arrowWing: 0.045,
  linkLabelLift: 0.034,
  inkSimplifyPx: 1.2,
  inkMinStepPx: 1.5,
  minLinkPx: 24,
  minFramePx: 40,
  storageKey: 'xdocs-surface-board-1',
};

const LAYOUTS = {
  desktop: {
    pageWidth: 760, side: 96, pageTop: 104, pageBottom: 168, cardRatio: 1.3,
    pad: [112, 96, 136], type: [49, 26, 19], fit: [64, 96, 132, 96], outlineGap: 72, outlineRoom: 280,
    buttonHeight: 40, toolSize: 44,
  },
  tablet: {
    pageWidth: 680, side: 48, pageTop: 96, pageBottom: 140, cardRatio: 1.3,
    pad: [96, 72, 120], type: [44, 24, 18], fit: [96, 48, 128, 48], outlineGap: 56, outlineRoom: Infinity,
    buttonHeight: 40, toolSize: 44,
  },
  phone: {
    pageWidth: 0, side: 16, pageTop: 68, pageBottom: 88, cardRatio: 1.18,
    pad: [48, 22, 64], type: [32, 21, 17], fit: [72, 16, 24, 16], outlineGap: 0, outlineRoom: Infinity,
    buttonHeight: 36, toolSize: 44,
  },
};

const NOTE_ON_BOARD = 'One big moment per screen, then calm.';
const LINK_FROM_BRIEF = 'First project to use it';
const FACES_TO_MEASURE = ['500 49px Unbounded', '400 19px Onest', '500 15px Onest', '600 16px Onest'];
const SVG_NS = 'http://www.w3.org/2000/svg';

const root = document.documentElement;
const viewport = document.querySelector('.viewport');
const world = document.querySelector('.world');
const marks = document.querySelector('.marks');
const backButton = document.querySelector('.back');
const wordmark = document.querySelector('.wordmark');
const outline = document.querySelector('.outline');
const toolbar = document.querySelector('.toolbar');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

const cardEls = [];
const sheetEls = [];
const labelEls = [];
const heights = [];
const noteEls = new Map();
const frameEls = new Map();
const markEls = new Map();

let layout = null;
let board = null;
let camera = { x: 0, y: 0, z: 1 };
let mode = 'board';
let focus = -1;
let returnCamera = null;
let pageScroll = 0;
let tool = 'select';
let selection = null;
let gesture = null;
let zoomGesture = null;
let touch = null;
let ignoreNextPop = false;
let rafId = 0;
let outlineHeadings = [];
let othersLevel = 1;
let saveTimer = 0;
let nextId = 1;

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

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clamp01 = (v) => clamp(v, 0, 1);
const lerp = (a, b, t) => a + (b - a) * t;
const ramp = ([from, to], v) => {
  const t = clamp01((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};
const newId = (prefix) => `${prefix}${nextId++}`;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgElement(tag, attributes = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

function isEditing() {
  const active = document.activeElement;
  return Boolean(active && active.isContentEditable);
}

// Pages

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

function buildCards() {
  pages.forEach((page, i) => {
    const card = element('a', 'card');
    card.href = `#/${page.slug}`;
    card.dataset.index = String(i);
    card.setAttribute('aria-label', `Open ${page.title}`);
    card.draggable = false;
    const lift = element('div', 'lift');
    const sheet = buildSheet(page);
    sheet.setAttribute('aria-hidden', 'true');
    lift.append(sheet);
    card.append(lift);

    const label = element('div', 'label');
    label.setAttribute('aria-hidden', 'true');
    label.append(element('span', 't', page.title), element('span', 'm', page.meta));

    card.addEventListener('click', (event) => {
      event.preventDefault();
      if (event.detail === 0 && mode === 'board') requestOpen(i);
    });
    card.addEventListener('pointerenter', () => setHover(i, true));
    card.addEventListener('pointerleave', () => setHover(i, false));

    world.append(card, label);
    cardEls.push(card);
    sheetEls.push(sheet);
    labelEls.push(label);
  });
}

function setHover(i, on) {
  const active = on && mode === 'board' && tool === 'select' && !gesture;
  cardEls[i].classList.toggle('is-hover', active);
  labelEls[i].classList.toggle('is-hover', active);
}

// Layout

function measureLayout() {
  const vw = root.clientWidth;
  const vh = window.innerHeight;
  const kind = vw < 720 ? 'phone' : vw < 1200 ? 'tablet' : 'desktop';
  const L = LAYOUTS[kind];
  const W = kind === 'phone' ? vw - 16 : Math.min(L.pageWidth, vw - 2 * L.side);
  root.classList.remove('kind-desktop', 'kind-tablet', 'kind-phone');
  root.classList.add(`kind-${kind}`);
  const vars = {
    '--page-w': `${W}px`,
    '--d-radius': `${Math.round(W * MARK.dBowlRadiusOverWidth)}px`,
    '--note-w': `${Math.round(W * BOARD.noteWidth)}px`,
    '--pad-top': `${L.pad[0]}px`,
    '--pad-x': `${L.pad[1]}px`,
    '--pad-bottom': `${L.pad[2]}px`,
    '--t-title': `${L.type[0]}px`,
    '--t-head': `${L.type[1]}px`,
    '--t-body': `${L.type[2]}px`,
    '--side': `${L.side}px`,
    '--page-top': `${L.pageTop}px`,
    '--button-h': `${L.buttonHeight}px`,
    '--button-radius': `${Math.round(L.buttonHeight * MARK.oRadiusOverHeight)}px`,
    '--tool-size': `${L.toolSize}px`,
    '--tool-radius': `${Math.round(L.toolSize * MARK.oRadiusOverHeight)}px`,
    '--toolbar-radius': `${Math.round((L.toolSize + 12) * MARK.oRadiusOverHeight)}px`,
    '--lift-px': `${MOTION.hoverLiftPx}px`,
  };
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);

  sheetEls.forEach((sheet, i) => {
    if (cardEls[i].style.display === 'none') return;
    sheet.style.height = 'auto';
    heights[i] = sheet.offsetHeight;
  });

  const pageLeft = Math.round((vw - W) / 2);
  const outlineFits = kind === 'desktop' && vw - (pageLeft + W) >= L.outlineRoom;
  root.style.setProperty('--outline-left', `${pageLeft + W + L.outlineGap}px`);

  const previousWidth = layout ? layout.W : W;
  layout = { kind, L, vw, vh, W, clipHeight: Math.round(W * L.cardRatio), pageLeft, pageTop: L.pageTop, outlineFits };
  return previousWidth;
}

function initialBoard() {
  const W = layout.W;
  const CH = layout.clipHeight;
  const G = Math.round(W * BOARD.gap);
  const top = Math.round(W * BOARD.titleHeight);
  const cardY = top + G;
  const labelH = Math.round(W * BOARD.labelHeight);
  const frameH = G + CH + labelH + Math.round(G * 0.6);
  const noteW = Math.round(W * BOARD.noteWidth);
  const briefIndex = pages.findIndex((page) => page.slug === 'design-language');
  const firstProject = pages.findIndex((page) => page.slug === 'meetsphere');
  const cases = pages.map((_, i) => i).filter((i) => i !== briefIndex);

  const noteX = G;
  const briefX = noteX + noteW + Math.round(G * 0.75);
  const briefFrameW = briefX + W + G;
  const casesX = briefFrameW + Math.round(G * BOARD.frameGap);
  const casesFrameW = G + cases.length * W + (cases.length - 1) * G + G;

  const cards = pages.map(() => ({ x: 0, y: cardY }));
  cards[briefIndex] = { x: briefX, y: cardY };
  cases.forEach((pageIndex, k) => {
    cards[pageIndex] = { x: casesX + G + k * (W + G), y: cardY };
  });

  return {
    width: W,
    cards,
    frames: [
      { id: newId('f'), x: 0, y: top, w: briefFrameW, h: frameH, label: 'The brief' },
      { id: newId('f'), x: casesX, y: top, w: casesFrameW, h: frameH, label: 'Cases' },
    ],
    notes: [{ id: newId('n'), x: noteX, y: cardY + Math.round(W * 0.12), text: NOTE_ON_BOARD }],
    links: [{ id: newId('l'), from: { card: briefIndex }, to: { card: firstProject }, label: LINK_FROM_BRIEF }],
    ink: [],
  };
}

function scaleBoard(data, factor) {
  const s = (v) => Math.round(v * factor);
  data.width = layout.W;
  data.cards = data.cards.map((c) => ({ x: s(c.x), y: s(c.y) }));
  data.frames = data.frames.map((f) => ({ ...f, x: s(f.x), y: s(f.y), w: s(f.w), h: s(f.h) }));
  data.notes = data.notes.map((n) => ({ ...n, x: s(n.x), y: s(n.y) }));
  data.links = data.links.map((l) => ({ ...l, from: scaleEnd(l.from, factor), to: scaleEnd(l.to, factor) }));
  data.ink = data.ink.map((k) => ({ ...k, points: k.points.map(([x, y]) => [x * factor, y * factor]) }));
  return data;
}

function scaleEnd(end, factor) {
  return end.card !== undefined ? end : { x: end.x * factor, y: end.y * factor };
}

function loadBoard() {
  try {
    const raw = localStorage.getItem(`${BOARD.storageKey}-${layout.kind}`);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || !Array.isArray(data.cards) || data.cards.length !== pages.length) return null;
    const ids = [...data.frames, ...data.notes, ...data.links, ...data.ink].map((item) => Number(String(item.id).slice(1)) || 0);
    nextId = Math.max(nextId, ...ids, 0) + 1;
    return data.width && data.width !== layout.W ? scaleBoard(data, layout.W / data.width) : data;
  } catch {
    return null;
  }
}

function saveBoard() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(`${BOARD.storageKey}-${layout.kind}`, JSON.stringify(board));
    } catch {
      // Storage can be unavailable in private windows; the board then lives for this visit only.
    }
  }, MOTION.saveDelayMs);
}

function boardBounds() {
  const W = layout.W;
  let minX = 0;
  let minY = 0;
  let maxX = W * 2.4;
  let maxY = W * BOARD.titleHeight;
  const grow = (x, y, w, h) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + h);
  };
  board.cards.forEach((c) => grow(c.x, c.y, W, layout.clipHeight + W * (BOARD.labelGap + BOARD.labelHeight)));
  board.frames.forEach((f) => grow(f.x, f.y - W * 0.09, f.w, f.h + W * 0.09));
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

function fitCamera(bounds = boardBounds()) {
  const [top, right, bottom, left] = layout.L.fit;
  const z = clamp(Math.min((layout.vw - left - right) / bounds.w, (layout.vh - top - bottom) / bounds.h), BOARD.minZoom, 0.6);
  return {
    z,
    x: left + (layout.vw - left - right - bounds.w * z) / 2 - bounds.x * z,
    y: top + (layout.vh - top - bottom - bounds.h * z) / 2 - bounds.y * z,
  };
}

function phoneStartCamera() {
  const brief = board.frames[0];
  const bounds = { x: 0, y: 0, w: brief.x + brief.w, h: brief.y + brief.h };
  const view = fitCamera(bounds);
  return { ...view, y: layout.L.fit[0] };
}

// Rendering

function applyCamera() {
  world.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${camera.z})`;
  world.style.setProperty('--z', String(camera.z));
}

function renderItems() {
  board.cards.forEach((c, i) => placeCard(i));
  for (const frame of board.frames) renderFrame(frame);
  for (const note of board.notes) renderNote(note);
  renderMarks();
}

function placeCard(i) {
  const c = board.cards[i];
  cardEls[i].style.transform = `translate(${c.x}px, ${c.y}px)`;
  labelEls[i].style.transform = `translate(${c.x}px, ${c.y + layout.clipHeight + layout.W * BOARD.labelGap}px)`;
}

function renderFrame(frame) {
  let el = frameEls.get(frame.id);
  if (!el) {
    el = element('div', 'frame');
    el.dataset.id = frame.id;
    const box = element('div', 'frame-box');
    const label = element('div', 'frame-label');
    label.addEventListener('dblclick', () => editText(label, (text) => {
      frame.label = text;
      saveBoard();
    }));
    el.append(box, label);
    world.insertBefore(el, world.querySelector('.marks'));
    frameEls.set(frame.id, el);
  }
  el.style.transform = `translate(${frame.x}px, ${frame.y}px)`;
  el.style.width = `${frame.w}px`;
  el.style.height = `${frame.h}px`;
  const label = el.querySelector('.frame-label');
  if (document.activeElement !== label) label.textContent = frame.label;
}

function renderNote(note) {
  let el = noteEls.get(note.id);
  if (!el) {
    el = element('div', 'note');
    el.dataset.id = note.id;
    el.addEventListener('dblclick', () => editNote(note));
    world.append(el);
    noteEls.set(note.id, el);
  }
  el.style.transform = `translate(${note.x}px, ${note.y}px)`;
  if (document.activeElement !== el) el.textContent = note.text;
}

function cardRect(i) {
  const c = board.cards[i];
  return { x: c.x, y: c.y, w: layout.W, h: layout.clipHeight };
}

function endPoint(end) {
  if (end.card === undefined) return { x: end.x, y: end.y };
  const r = cardRect(end.card);
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

function rectEdgeToward(rect, toward) {
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const dx = toward.x - cx;
  const dy = toward.y - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const sx = dx ? rect.w / 2 / Math.abs(dx) : Infinity;
  const sy = dy ? rect.h / 2 / Math.abs(dy) : Infinity;
  const s = Math.min(sx, sy);
  return { x: cx + dx * s, y: cy + dy * s };
}

function linkGeometry(from, to) {
  const a = endPoint(from);
  const b = endPoint(to);
  let p1 = from.card !== undefined ? rectEdgeToward(cardRect(from.card), b) : a;
  let p2 = to.card !== undefined ? rectEdgeToward(cardRect(to.card), a) : b;
  const length = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
  const ux = (p2.x - p1.x) / length;
  const uy = (p2.y - p1.y) / length;
  const gap = layout.W * BOARD.linkGap;
  if (from.card !== undefined) p1 = { x: p1.x + ux * gap, y: p1.y + uy * gap };
  if (to.card !== undefined) p2 = { x: p2.x - ux * gap, y: p2.y - uy * gap };
  const wing = layout.W * BOARD.arrowWing;
  const back = Math.atan2(-uy, -ux);
  const w1 = { x: p2.x + Math.cos(back + MARK.xStrokeAngle) * wing, y: p2.y + Math.sin(back + MARK.xStrokeAngle) * wing };
  const w2 = { x: p2.x + Math.cos(back - MARK.xStrokeAngle) * wing, y: p2.y + Math.sin(back - MARK.xStrokeAngle) * wing };
  const line = `M${p1.x} ${p1.y}L${p2.x} ${p2.y}`;
  const head = `M${w1.x} ${w1.y}L${p2.x} ${p2.y}L${w2.x} ${w2.y}`;
  const lift = layout.W * BOARD.linkLabelLift;
  const mid = { x: (p1.x + p2.x) / 2 + uy * lift, y: (p1.y + p2.y) / 2 - ux * lift };
  const angle = (Math.atan2(uy, ux) * 180) / Math.PI;
  const upright = angle > 90 || angle < -90 ? angle + 180 : angle;
  return { line, head, mid, upright };
}

function inkPath(points) {
  if (points.length < 2) return '';
  let d = `M${points[0][0]} ${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const [x, y] = points[i];
    const [nx, ny] = points[i + 1];
    d += `Q${x} ${y} ${(x + nx) / 2} ${(y + ny) / 2}`;
  }
  const [lx, ly] = points[points.length - 1];
  return `${d}L${lx} ${ly}`;
}

function markGroup(id, kind) {
  let group = markEls.get(id);
  if (!group) {
    group = svgElement('g', { 'data-mark': id, 'data-kind': kind });
    marks.append(group);
    markEls.set(id, group);
  }
  return group;
}

function renderMarks() {
  const live = new Set();
  for (const link of board.links) {
    live.add(link.id);
    const g = markGroup(link.id, 'link');
    const geometry = linkGeometry(link.from, link.to);
    g.replaceChildren(
      svgElement('path', { d: geometry.line, class: 'line' }),
      svgElement('path', { d: geometry.head, class: 'head' }),
      svgElement('path', { d: geometry.line, class: 'hit' }),
    );
    if (link.label) {
      const text = svgElement('text', {
        x: geometry.mid.x,
        y: geometry.mid.y,
        'text-anchor': 'middle',
        transform: `rotate(${geometry.upright} ${geometry.mid.x} ${geometry.mid.y})`,
      });
      text.textContent = link.label;
      g.append(text);
    }
    g.classList.toggle('is-selected', selection && selection.id === link.id);
  }
  for (const stroke of board.ink) {
    live.add(stroke.id);
    const g = markGroup(stroke.id, 'ink');
    if (!g.firstChild) {
      const d = inkPath(stroke.points);
      g.append(svgElement('path', { d, class: 'ink' }), svgElement('path', { d, class: 'hit' }));
    }
    g.classList.toggle('is-selected', selection && selection.id === stroke.id);
  }
  for (const [id, g] of markEls) {
    if (!live.has(id) && !id.startsWith('preview')) {
      g.remove();
      markEls.delete(id);
    }
  }
}

function setOthers(level, labels = level) {
  othersLevel = level;
  world.style.setProperty('--others', String(level));
  world.style.setProperty('--labels', String(labels));
}

function focusProgress(z) {
  const from = returnCamera ? returnCamera.z : fitCamera().z;
  if (from >= 0.999) return 1;
  return clamp01(Math.log(z / from) / Math.log(1 / from));
}

function setChrome(readingAmount) {
  const visible = readingAmount > 0;
  backButton.style.opacity = String(readingAmount);
  backButton.style.visibility = visible ? '' : 'hidden';
  backButton.style.pointerEvents = readingAmount >= 1 ? '' : 'none';
  const showOutline = visible && layout.outlineFits && outlineHeadings.length > 1;
  outline.style.opacity = String(readingAmount);
  outline.style.visibility = showOutline ? '' : 'hidden';
  outline.style.pointerEvents = readingAmount >= 1 ? '' : 'none';
  const toolsAmount = 1 - ramp(MOTION.boardChromeOut, readingAmount > 0 ? 1 : 0);
  toolbar.style.opacity = String(toolsAmount);
  toolbar.style.visibility = toolsAmount > 0 ? '' : 'hidden';
}

function renderFocus(clip) {
  applyCamera();
  if (focus < 0) return;
  const q = focusProgress(camera.z);
  setOthers(1 - ramp(MOTION.othersFade, q), 1 - ramp(MOTION.labelFade, q));
  sheetEls[focus].style.height = `${clip === undefined ? lerp(layout.clipHeight, heights[focus], Math.pow(q, MOTION.clipUnrollPower)) : clip}px`;
  setChrome(ramp(MOTION.readingChromeIn, q));
  toolbar.style.opacity = String(1 - ramp(MOTION.boardChromeOut, q));
  toolbar.style.visibility = q < MOTION.boardChromeOut[1] ? '' : 'hidden';
}

// Camera travel

function pageCamera(i, scroll = 0) {
  const c = board.cards[i];
  return { z: 1, x: layout.pageLeft - c.x, y: layout.pageTop - scroll - c.y };
}

// Two camera states are one similarity transform apart, so the move zooms about that transform's
// fixed point: the page travels straight between its card and its reading place, and everything
// else on the board rides the same zoom field.
function cameraBetween(from, to, p) {
  const a = to.z / from.z;
  if (Math.abs(1 - a) < 1e-3) {
    return { x: lerp(from.x, to.x, p), y: lerp(from.y, to.y, p), z: lerp(from.z, to.z, p) };
  }
  const fx = (to.x - from.x * a) / (1 - a);
  const fy = (to.y - from.y * a) / (1 - a);
  const k = Math.pow(a, p);
  return { x: fx + (from.x - fx) * k, y: fy + (from.y - fy) * k, z: from.z * k };
}

function travel(to, durationMs, ease, { unroll = false } = {}, done) {
  cancelAnimationFrame(rafId);
  const from = { ...camera };
  const clipFrom = focus >= 0 ? sheetEls[focus].offsetHeight : 0;
  const start = performance.now();
  world.classList.add('is-moving');
  const step = (now) => {
    const t = clamp01((now - start) / durationMs);
    const p = ease(t);
    camera = cameraBetween(from, to, p);
    renderFocus(unroll && focus >= 0 ? lerp(clipFrom, heights[focus], Math.pow(p, MOTION.clipUnrollPower)) : undefined);
    if (t < 1) {
      rafId = requestAnimationFrame(step);
    } else {
      camera = { ...to };
      world.classList.remove('is-moving');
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

function returnOthers() {
  const from = othersLevel;
  if (from >= 1) return;
  const start = performance.now();
  const step = (now) => {
    const t = clamp01((now - start) / MOTION.othersReturnMs);
    setOthers(lerp(from, 1, MOTION.settle(t)));
    if (t < 1 && focus < 0 && mode === 'board') requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// Reading

function markOpen(i, on) {
  cardEls[i].classList.toggle('is-open', on);
  labelEls[i].classList.toggle('is-open', on);
}

function enterReading() {
  const i = focus;
  const restoreScroll = pageScroll;
  mode = 'reading';
  pageScroll = 0;
  root.classList.remove('is-board');
  viewport.classList.add('is-reading');
  world.classList.add('is-reading');
  camera = pageCamera(i, 0);
  applyCamera();
  document.body.style.height = `${layout.pageTop + heights[i] + layout.L.pageBottom}px`;
  sheetEls[i].style.height = 'auto';
  sheetEls[i].removeAttribute('aria-hidden');
  cardEls[i].removeAttribute('href');
  cardEls[i].removeAttribute('aria-label');
  cardEls[i].tabIndex = -1;
  cardEls.forEach((_, j) => setHover(j, false));
  wordmark.href = '#/';
  setOthers(0, 0);
  setChrome(1);
  window.scrollTo(0, restoreScroll);
  updateOutlineSpy();
  sheetEls[i].querySelector('h1').focus({ preventScroll: true });
}

function leaveReading() {
  const i = focus;
  pageScroll = window.scrollY;
  viewport.classList.remove('is-reading');
  world.classList.remove('is-reading');
  camera = pageCamera(i, pageScroll);
  renderFocus(heights[i]);
  root.classList.add('is-board');
  document.body.style.height = '';
  window.scrollTo(0, 0);
  sheetEls[i].setAttribute('aria-hidden', 'true');
  cardEls[i].href = `#/${pages[i].slug}`;
  cardEls[i].setAttribute('aria-label', `Open ${pages[i].title}`);
  cardEls[i].removeAttribute('tabindex');
  wordmark.removeAttribute('href');
}

function landOnBoard({ keepOthers = false } = {}) {
  const i = focus;
  if (i >= 0) {
    markOpen(i, false);
    sheetEls[i].style.height = `${layout.clipHeight}px`;
  }
  focus = -1;
  pageScroll = 0;
  mode = 'board';
  outlineHeadings = [];
  outline.replaceChildren();
  applyCamera();
  setChrome(0);
  if (keepOthers) returnOthers();
  else setOthers(1);
  if (i >= 0) cardEls[i].focus({ preventScroll: true });
}

function open(i) {
  if (mode !== 'board') return;
  focus = i;
  pageScroll = 0;
  mode = 'travel';
  markOpen(i, true);
  buildOutline(i);
  clearSelection();
  if (reduceMotion.matches) {
    fadeSwap(enterReading);
    return;
  }
  travel(pageCamera(i, 0), MOTION.pushInMs, MOTION.pushIn, { unroll: true }, enterReading);
}

function close() {
  if (mode !== 'reading') return;
  mode = 'travel';
  leaveReading();
  const target = returnCamera || fitCamera();
  if (reduceMotion.matches) {
    fadeSwap(() => {
      camera = { ...target };
      landOnBoard();
    });
    return;
  }
  travel(target, MOTION.pullBackMs, MOTION.pullBack, {}, () => landOnBoard());
}

function slugFromHash() {
  const match = location.hash.match(/^#\/([\w-]+)$/);
  return match ? match[1] : null;
}

function requestOpen(i) {
  if (mode !== 'board') return;
  returnCamera = { ...camera };
  history.pushState({ slug: pages[i].slug, fromBoard: true }, '', `#/${pages[i].slug}`);
  open(i);
}

function recordClosed() {
  if (history.state && history.state.fromBoard) {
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
  const i = pages.findIndex((page) => page.slug === slugFromHash());
  if (i >= 0 && mode === 'board') {
    returnCamera = { ...camera };
    open(i);
  } else if (i < 0 && mode === 'reading') {
    close();
  }
});

// Zoom gestures: Ctrl + wheel on a mouse, two fingers on a trackpad or a phone

function zoomAt(sx, sy, factor) {
  const z = clamp(camera.z * factor, BOARD.minZoom, BOARD.maxZoom);
  const k = z / camera.z;
  camera = { x: sx - (sx - camera.x) * k, y: sy - (sy - camera.y) * k, z };
}

function toWorld(sx, sy) {
  return { x: (sx - camera.x) / camera.z, y: (sy - camera.y) / camera.z };
}

function cardAtScreen(sx, sy) {
  const p = toWorld(sx, sy);
  for (let i = board.cards.length - 1; i >= 0; i -= 1) {
    const r = cardRect(i);
    if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) return i;
  }
  return -1;
}

function beginZoomGesture() {
  if (zoomGesture) return true;
  if (mode === 'reading') {
    mode = 'zoom';
    leaveReading();
    zoomGesture = { fromReading: true, idle: 0 };
    world.classList.add('is-moving');
    return true;
  }
  if (mode === 'board') {
    mode = 'zoom';
    zoomGesture = { fromReading: false, idle: 0, startCamera: { ...camera }, candidate: -1 };
    return true;
  }
  return false;
}

function updateZoomGesture(sx, sy, factor) {
  zoomAt(sx, sy, factor);
  if (zoomGesture.fromReading) {
    renderFocus();
    return;
  }
  const candidate = cardAtScreen(sx, sy);
  zoomGesture.candidate = candidate;
  applyCamera();
  if (candidate < 0) {
    setOthers(1);
    return;
  }
  const from = zoomGesture.startCamera.z;
  const q = from >= 0.999 ? 1 : clamp01(Math.log(camera.z / from) / Math.log(1 / from));
  setOthers(1 - ramp(MOTION.candidateFade, q), 1);
  if (camera.z >= MOTION.enterAtZoom) enterFromZoom(candidate);
}

function enterFromZoom(i) {
  const start = zoomGesture.startCamera;
  clearTimeout(zoomGesture.idle);
  zoomGesture = null;
  returnCamera = start;
  focus = i;
  pageScroll = 0;
  mode = 'travel';
  markOpen(i, true);
  buildOutline(i);
  clearSelection();
  const remaining = 1 - camera.z;
  travel(pageCamera(i, 0), Math.max(MOTION.settleMinMs, MOTION.pushInMs * remaining), MOTION.settle, { unroll: true }, () => {
    enterReading();
    history.pushState({ slug: pages[i].slug, fromBoard: true }, '', `#/${pages[i].slug}`);
  });
}

function endZoomGesture() {
  if (!zoomGesture) return;
  clearTimeout(zoomGesture.idle);
  const { fromReading } = zoomGesture;
  zoomGesture = null;
  if (!fromReading) {
    mode = 'board';
    returnOthers();
    return;
  }
  const q = focusProgress(camera.z);
  mode = 'travel';
  if (q >= MOTION.returnAtProgress) {
    const back = pageCamera(focus, pageScroll);
    travel(back, Math.max(MOTION.settleMinMs, MOTION.pullBackMs * (1 - q)), MOTION.settle, {}, enterReading);
  } else {
    const target = returnCamera || fitCamera();
    travel(target, Math.max(MOTION.settleMinMs, MOTION.pullBackMs * q), MOTION.settle, {}, () => {
      landOnBoard();
      recordClosed();
    });
  }
}

function armZoomIdle() {
  clearTimeout(zoomGesture.idle);
  zoomGesture.idle = setTimeout(endZoomGesture, MOTION.scrubIdleMs);
}

window.addEventListener(
  'wheel',
  (event) => {
    const unit = event.deltaMode === 1 ? MOTION.wheelLinePx : 1;
    if (mode === 'reading' && !event.ctrlKey) return;
    event.preventDefault();
    if (mode === 'travel') return;
    if (event.ctrlKey) {
      const delta = event.deltaY * unit;
      if (mode === 'reading' && delta <= 0) return;
      if (!beginZoomGesture()) return;
      updateZoomGesture(event.clientX, event.clientY, Math.exp(-delta * MOTION.wheelZoomPerPx));
      if (zoomGesture) armZoomIdle();
      return;
    }
    if (mode !== 'board') return;
    camera = { ...camera, x: camera.x - event.deltaX * unit, y: camera.y - event.deltaY * unit };
    applyCamera();
  },
  { passive: false },
);

// Pointer tools on the board

function setTool(next) {
  tool = next;
  root.classList.remove('tool-select', 'tool-link', 'tool-pen', 'tool-note', 'tool-frame');
  root.classList.add(`tool-${next}`);
  for (const button of toolbar.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.tool === next));
  }
}

function clearSelection() {
  if (!selection) return;
  const { kind, id } = selection;
  selection = null;
  if (kind === 'note') noteEls.get(id)?.classList.remove('is-selected');
  if (kind === 'frame') frameEls.get(id)?.classList.remove('is-selected');
  if (kind === 'link' || kind === 'ink') markEls.get(id)?.classList.remove('is-selected');
}

function select(kind, id) {
  clearSelection();
  selection = { kind, id };
  if (kind === 'note') noteEls.get(id)?.classList.add('is-selected');
  if (kind === 'frame') frameEls.get(id)?.classList.add('is-selected');
  if (kind === 'link' || kind === 'ink') markEls.get(id)?.classList.add('is-selected');
}

function deleteSelection() {
  if (!selection) return;
  const { kind, id } = selection;
  clearSelection();
  if (kind === 'note') {
    board.notes = board.notes.filter((n) => n.id !== id);
    noteEls.get(id)?.remove();
    noteEls.delete(id);
  }
  if (kind === 'frame') {
    board.frames = board.frames.filter((f) => f.id !== id);
    frameEls.get(id)?.remove();
    frameEls.delete(id);
  }
  if (kind === 'link') board.links = board.links.filter((l) => l.id !== id);
  if (kind === 'ink') board.ink = board.ink.filter((k) => k.id !== id);
  renderMarks();
  saveBoard();
}

function editText(el, commit) {
  el.contentEditable = 'true';
  el.focus();
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  const finish = () => {
    el.removeEventListener('blur', finish);
    el.contentEditable = 'false';
    commit(el.textContent.trim());
  };
  el.addEventListener('blur', finish);
}

function editNote(note) {
  clearSelection();
  editText(noteEls.get(note.id), (text) => {
    if (!text) {
      board.notes = board.notes.filter((n) => n.id !== note.id);
      noteEls.get(note.id)?.remove();
      noteEls.delete(note.id);
    } else {
      note.text = text;
    }
    saveBoard();
  });
}

function itemsInside(frame) {
  const inside = (x, y) => x >= frame.x && x <= frame.x + frame.w && y >= frame.y && y <= frame.y + frame.h;
  return {
    cards: board.cards.map((c, i) => (inside(c.x + layout.W / 2, c.y + layout.clipHeight / 2) ? i : -1)).filter((i) => i >= 0),
    notes: board.notes.filter((n) => inside(n.x, n.y)),
    ink: board.ink.filter((k) => k.points.length && inside(k.points[0][0], k.points[0][1])),
  };
}

function preview(id, children) {
  const g = markGroup(id, 'preview');
  g.setAttribute('class', 'preview');
  g.replaceChildren(...children);
}

function clearPreview(id) {
  markEls.get(id)?.remove();
  markEls.delete(id);
}

function simplify(points, epsilon) {
  if (points.length < 3) return points;
  const [ax, ay] = points[0];
  const [bx, by] = points[points.length - 1];
  const length = Math.hypot(bx - ax, by - ay) || 1;
  let worst = 0;
  let index = 0;
  for (let i = 1; i < points.length - 1; i += 1) {
    const [px, py] = points[i];
    const distance = Math.abs((by - ay) * px - (bx - ax) * py + bx * ay - by * ax) / length;
    if (distance > worst) {
      worst = distance;
      index = i;
    }
  }
  if (worst <= epsilon) return [points[0], points[points.length - 1]];
  return [...simplify(points.slice(0, index + 1), epsilon).slice(0, -1), ...simplify(points.slice(index), epsilon)];
}

function onPointerDown(event) {
  if (event.pointerType === 'touch' || event.button !== 0 || mode !== 'board') return;
  if (event.target.closest('.toolbar')) return;
  const editing = event.target.closest('[contenteditable="true"]');
  if (editing) return;
  if (isEditing()) document.activeElement.blur();
  const start = { x: event.clientX, y: event.clientY };
  const at = toWorld(start.x, start.y);
  const cardEl = event.target.closest('.card');
  const noteEl = event.target.closest('.note');
  const frameLabel = event.target.closest('.frame-label');
  const markHit = event.target.closest('[data-mark]');

  if (tool === 'select') {
    if (cardEl) {
      const i = Number(cardEl.dataset.index);
      gesture = { type: 'card', i, start, origin: { ...board.cards[i] }, moved: false };
    } else if (noteEl) {
      const note = board.notes.find((n) => n.id === noteEl.dataset.id);
      gesture = { type: 'note', note, start, origin: { x: note.x, y: note.y }, moved: false };
    } else if (frameLabel) {
      const frame = board.frames.find((f) => f.id === frameLabel.parentElement.dataset.id);
      const members = itemsInside(frame);
      gesture = {
        type: 'frame', frame, start, moved: false,
        origin: { x: frame.x, y: frame.y },
        cards: members.cards.map((i) => [i, { ...board.cards[i] }]),
        notes: members.notes.map((n) => [n, { x: n.x, y: n.y }]),
        ink: members.ink.map((k) => [k, k.points.map((p) => [...p])]),
      };
    } else if (markHit) {
      select(markHit.dataset.kind, markHit.dataset.mark);
      return;
    } else {
      clearSelection();
      gesture = { type: 'pan', start, origin: { ...camera }, moved: false };
    }
  } else if (tool === 'link') {
    const i = cardAtScreen(start.x, start.y);
    gesture = { type: 'link', from: i >= 0 ? { card: i } : { x: at.x, y: at.y }, start, moved: false };
  } else if (tool === 'pen') {
    gesture = { type: 'ink', points: [[at.x, at.y]], start, moved: false };
  } else if (tool === 'note') {
    gesture = { type: 'note-place', at, start, moved: false };
  } else if (tool === 'frame') {
    gesture = { type: 'frame-draw', from: at, start, moved: false };
  }
  if (gesture) {
    event.preventDefault();
    viewport.setPointerCapture(event.pointerId);
    cardEls.forEach((_, j) => setHover(j, false));
  }
}

function onPointerMove(event) {
  if (!gesture || event.pointerType === 'touch') return;
  const dx = event.clientX - gesture.start.x;
  const dy = event.clientY - gesture.start.y;
  if (!gesture.moved && Math.hypot(dx, dy) < MOTION.dragThresholdPx) return;
  gesture.moved = true;
  const wx = dx / camera.z;
  const wy = dy / camera.z;
  const at = toWorld(event.clientX, event.clientY);

  if (gesture.type === 'pan') {
    viewport.classList.add('is-panning');
    camera = { ...camera, x: gesture.origin.x + dx, y: gesture.origin.y + dy };
    applyCamera();
  } else if (gesture.type === 'card') {
    cardEls[gesture.i].classList.add('is-dragging');
    board.cards[gesture.i] = { x: gesture.origin.x + wx, y: gesture.origin.y + wy };
    placeCard(gesture.i);
    renderMarks();
  } else if (gesture.type === 'note') {
    gesture.note.x = gesture.origin.x + wx;
    gesture.note.y = gesture.origin.y + wy;
    renderNote(gesture.note);
  } else if (gesture.type === 'frame') {
    gesture.frame.x = gesture.origin.x + wx;
    gesture.frame.y = gesture.origin.y + wy;
    renderFrame(gesture.frame);
    for (const [i, origin] of gesture.cards) {
      board.cards[i] = { x: origin.x + wx, y: origin.y + wy };
      placeCard(i);
    }
    for (const [note, origin] of gesture.notes) {
      note.x = origin.x + wx;
      note.y = origin.y + wy;
      renderNote(note);
    }
    for (const [stroke, points] of gesture.ink) {
      stroke.points = points.map(([x, y]) => [x + wx, y + wy]);
      markEls.get(stroke.id)?.remove();
      markEls.delete(stroke.id);
    }
    renderMarks();
  } else if (gesture.type === 'link') {
    const i = cardAtScreen(event.clientX, event.clientY);
    const to = i >= 0 && !(gesture.from.card === i) ? { card: i } : { x: at.x, y: at.y };
    const geometry = linkGeometry(gesture.from, to);
    preview('preview-link', [svgElement('path', { d: geometry.line }), svgElement('path', { d: geometry.head })]);
  } else if (gesture.type === 'ink') {
    const last = gesture.points[gesture.points.length - 1];
    if (Math.hypot(at.x - last[0], at.y - last[1]) * camera.z >= BOARD.inkMinStepPx) gesture.points.push([at.x, at.y]);
    preview('preview-ink', [svgElement('path', { d: inkPath(gesture.points), class: 'ink' })]);
  } else if (gesture.type === 'frame-draw') {
    const x = Math.min(gesture.from.x, at.x);
    const y = Math.min(gesture.from.y, at.y);
    preview('preview-frame', [svgElement('rect', {
      x, y, width: Math.abs(at.x - gesture.from.x), height: Math.abs(at.y - gesture.from.y),
      rx: 12 / camera.z, class: 'preview-frame',
    })]);
  }
}

function onPointerUp(event) {
  if (!gesture || event.pointerType === 'touch') return;
  const g = gesture;
  gesture = null;
  viewport.classList.remove('is-panning');
  const at = toWorld(event.clientX, event.clientY);

  if (g.type === 'card') {
    cardEls[g.i].classList.remove('is-dragging');
    if (!g.moved) requestOpen(g.i);
    else saveBoard();
  } else if (g.type === 'note') {
    if (!g.moved) select('note', g.note.id);
    else saveBoard();
  } else if (g.type === 'frame') {
    if (!g.moved) select('frame', g.frame.id);
    else saveBoard();
  } else if (g.type === 'link') {
    clearPreview('preview-link');
    const i = cardAtScreen(event.clientX, event.clientY);
    const to = i >= 0 && g.from.card !== i ? { card: i } : { x: at.x, y: at.y };
    const a = endPoint(g.from);
    const b = endPoint(to);
    if (Math.hypot(b.x - a.x, b.y - a.y) * camera.z >= BOARD.minLinkPx) {
      board.links.push({ id: newId('l'), from: g.from, to, label: '' });
      renderMarks();
      saveBoard();
    }
  } else if (g.type === 'ink') {
    clearPreview('preview-ink');
    const points = simplify(g.points, BOARD.inkSimplifyPx / camera.z).map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
    if (points.length >= 2) {
      board.ink.push({ id: newId('k'), points });
      renderMarks();
      saveBoard();
    }
  } else if (g.type === 'note-place') {
    const note = { id: newId('n'), x: g.at.x, y: g.at.y, text: '' };
    board.notes.push(note);
    renderNote(note);
    setTool('select');
    editNote(note);
  } else if (g.type === 'frame-draw') {
    clearPreview('preview-frame');
    const w = Math.abs(at.x - g.from.x);
    const h = Math.abs(at.y - g.from.y);
    if (Math.min(w, h) * camera.z >= BOARD.minFramePx) {
      const frame = { id: newId('f'), x: Math.min(g.from.x, at.x), y: Math.min(g.from.y, at.y), w, h, label: '' };
      board.frames.push(frame);
      renderFrame(frame);
      setTool('select');
      const label = frameEls.get(frame.id).querySelector('.frame-label');
      editText(label, (text) => {
        frame.label = text;
        saveBoard();
      });
    }
  }
}

viewport.addEventListener('pointerdown', onPointerDown);
viewport.addEventListener('pointermove', onPointerMove);
viewport.addEventListener('pointerup', onPointerUp);
viewport.addEventListener('pointercancel', (event) => {
  if (event.pointerType === 'touch') return;
  gesture = null;
  viewport.classList.remove('is-panning');
  for (const id of ['preview-link', 'preview-ink', 'preview-frame']) clearPreview(id);
});
viewport.addEventListener('dragstart', (event) => event.preventDefault());

toolbar.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-tool]');
  if (button) setTool(button.dataset.tool);
});

window.addEventListener('keydown', (event) => {
  if (isEditing()) {
    if (event.key === 'Escape') document.activeElement.blur();
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === 'Escape') {
    if (gesture) return;
    if (mode === 'reading') {
      event.preventDefault();
      requestClose();
    } else if (tool !== 'select') {
      setTool('select');
    } else {
      clearSelection();
    }
    return;
  }
  if (mode !== 'board') return;
  const shortcut = { v: 'select', l: 'link', p: 'pen', n: 'note', f: 'frame' }[event.key.toLowerCase()];
  if (shortcut && !layout.kind.startsWith('phone')) {
    setTool(shortcut);
    return;
  }
  if ((event.key === 'Delete' || event.key === 'Backspace') && selection) {
    event.preventDefault();
    deleteSelection();
  }
});

backButton.addEventListener('click', requestClose);
wordmark.addEventListener('click', (event) => {
  event.preventDefault();
  requestClose();
});

// Touch: one finger pans or opens, two fingers zoom

function touchCenter(touches) {
  return { x: (touches[0].clientX + touches[1].clientX) / 2, y: (touches[0].clientY + touches[1].clientY) / 2 };
}

function touchSpread(touches) {
  return Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
}

window.addEventListener(
  'touchstart',
  (event) => {
    if (mode === 'travel') return;
    if (event.touches.length === 2) {
      touch = { pinch: true, spread: touchSpread(event.touches), center: touchCenter(event.touches), started: false };
    } else if (event.touches.length === 1 && mode === 'board') {
      const t = event.touches[0];
      const cardEl = event.target.closest('.card');
      touch = { pinch: false, start: { x: t.clientX, y: t.clientY }, origin: { ...camera }, card: cardEl ? Number(cardEl.dataset.index) : -1, moved: false };
    }
  },
  { passive: true },
);

window.addEventListener(
  'touchmove',
  (event) => {
    if (!touch) return;
    if (touch.pinch && event.touches.length === 2) {
      event.preventDefault();
      const spread = touchSpread(event.touches);
      const center = touchCenter(event.touches);
      const factor = Math.pow(spread / touch.spread, MOTION.pinchZoomGain);
      if (!touch.started) {
        if (mode === 'reading' && factor >= 1) return;
        if (!beginZoomGesture()) return;
        touch.started = true;
      }
      if (!zoomGesture) return;
      camera = { ...camera, x: camera.x + center.x - touch.center.x, y: camera.y + center.y - touch.center.y };
      updateZoomGesture(center.x, center.y, factor);
      touch.spread = spread;
      touch.center = center;
      return;
    }
    if (!touch.pinch && event.touches.length === 1 && mode === 'board') {
      event.preventDefault();
      const t = event.touches[0];
      const dx = t.clientX - touch.start.x;
      const dy = t.clientY - touch.start.y;
      if (!touch.moved && Math.hypot(dx, dy) < MOTION.dragThresholdPx) return;
      touch.moved = true;
      camera = { ...camera, x: touch.origin.x + dx, y: touch.origin.y + dy };
      applyCamera();
    }
  },
  { passive: false },
);

window.addEventListener('touchend', (event) => {
  if (!touch) return;
  const t = touch;
  if (t.pinch) {
    if (event.touches.length < 2) {
      touch = null;
      if (t.started && zoomGesture) endZoomGesture();
    }
    return;
  }
  touch = null;
  if (!t.moved && t.card >= 0 && mode === 'board') requestOpen(t.card);
});

// Outline

function headingY(heading) {
  return layout.pageTop + heading.offsetTop;
}

function buildOutline(i) {
  outline.replaceChildren();
  outlineHeadings = [...sheetEls[i].querySelectorAll('h2')];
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

// Resize

function relayout() {
  if (mode !== 'board' && mode !== 'reading') return;
  const before = measureLayout();
  if (before !== layout.W) {
    scaleBoard(board, layout.W / before);
    returnCamera = null;
  }
  renderItems();
  if (mode === 'reading') {
    const i = focus;
    sheetEls[i].style.height = 'auto';
    document.body.style.height = `${layout.pageTop + heights[i] + layout.L.pageBottom}px`;
    camera = pageCamera(i, 0);
    applyCamera();
    updateOutlineSpy();
  } else {
    board.cards.forEach((_, i) => {
      sheetEls[i].style.height = `${layout.clipHeight}px`;
    });
    if (before !== layout.W) camera = layout.kind === 'phone' ? phoneStartCamera() : fitCamera();
    applyCamera();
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
  buildCards();
  setTool('select');
  await Promise.all(FACES_TO_MEASURE.map((face) => document.fonts.load(face)));
  await document.fonts.ready;
  measureLayout();
  board = loadBoard() || initialBoard();
  renderItems();
  sheetEls.forEach((sheet) => {
    sheet.style.height = `${layout.clipHeight}px`;
  });
  camera = layout.kind === 'phone' ? phoneStartCamera() : fitCamera();
  applyCamera();
  setChrome(0);
  const i = pages.findIndex((page) => page.slug === slugFromHash());
  if (i >= 0) {
    focus = i;
    markOpen(i, true);
    buildOutline(i);
    history.replaceState({ slug: pages[i].slug, fromBoard: false }, '', `#/${pages[i].slug}`);
    enterReading();
  }
  reveal();
}

start();
