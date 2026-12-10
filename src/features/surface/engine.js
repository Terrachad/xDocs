// The surface engine: pages and boards on one zoomable surface, drawn straight into the DOM.
// mountSurface() builds it inside `host` and returns destroy(), which removes every listener it added.
// What it draws is kept in `store` (see store.ts) as flat records, so several people can edit at once.

import { randomId } from '@/lib/ids';
import { applyChanges, diff, flatten, isKnown, unflatten } from './records';
import { textChange } from './store';

/**
 * @param {HTMLElement} host
 * @param {{
 *   pages: object[],
 *   title: string,
 *   markup: string,
 *   store: import('./store').SurfaceStore,
 *   readOnly?: boolean,
 *   canRename?: boolean,
 *   onRename?: (name: string) => Promise<string | null>,
 *   onChange?: (doc: object) => void,
 * }} options
 */
export function mountSurface(host, { pages: seedPages, title, markup, store, readOnly = false, canRename = false, onRename = async () => null, onChange = () => {} }) {
let pages = [];
let destroyed = false;
const cleanups = [];
function listen(target, type, handler, options) {
  target.addEventListener(type, handler, options);
  cleanups.push(() => target.removeEventListener(type, handler, options));
}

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
  othersReturnMs: 260,
  firstRevealMs: 420,
  reducedFadeMs: 160,
  wheelZoomPerPx: 0.0022,
  wheelLinePx: 16,
  enterAtZoom: 0.92,
  enterBoardAtFit: 0.9,
  leaveBoardBelowFit: 0.82,
  leaveBoardCommitFit: 0.7,
  returnAtProgress: 0.88,
  scrubIdleMs: 150,
  outlineScrollMs: 640,
  outlineScroll: cubicBezier(0.6, 0, 0.18, 1),
  clipUnrollPower: 2.2,
  dragThresholdPx: 5,
  hoverLiftPx: -8,
  spyLinePx: 160,
  remoteSyncMs: 60,
};

const BOARD = {
  minZoom: 0.04,
  maxZoom: 2,
  maxPageZoom: 1,
  gap: 0.16,
  frameGap: 2.5,
  titleHeight: 0.86,
  labelGap: 0.05,
  labelHeight: 0.26,
  linkGap: 0.03,
  elbowRadius: 0.035,
  arrowWing: 0.045,
  stickySize: 0.4,
  stickerSize: 0.17,
  stickerTilt: 9,
  imageWidth: 0.9,
  imageMaxPx: 1400,
  imageQuality: 0.85,
  shapeSize: [0.56, 0.38],
  boardSize: [1.3, 0.84],
  emptyBounds: [2, 1.25],
  thumbPad: 0.06,
  thumbMaxScale: 0.5,
  boardFitMax: 0.9,
  inkSimplifyPx: 1.2,
  inkMinStepPx: 1.5,
  minDrawPx: 24,
  handlePx: 14,
  minItemPx: 24,
  nudgePx: 1,
  nudgeBigPx: 10,
  pasteOffsetPx: 24,
  dotOffsetPx: 18,
  dotReachPx: 34,
  barGapPx: 16,
  textSizes: { s: 1, m: 1.6, l: 2.6 },
  zoomStep: 1.25,
};

const PAGE_MARKS = {
  stickySize: 0.24,
  blockHeight: 0.5,
};

const LAYOUTS = {
  desktop: {
    pageWidth: 760, side: 96, pageTop: 104, pageBottom: 168, cardRatio: 1.3,
    pad: [112, 96, 136], type: [49, 26, 19], fit: [120, 96, 132, 96], outlineGap: 72, outlineRoom: 280,
    buttonHeight: 40, toolSize: 44,
  },
  tablet: {
    pageWidth: 680, side: 48, pageTop: 96, pageBottom: 140, cardRatio: 1.3,
    pad: [96, 72, 120], type: [44, 24, 18], fit: [120, 48, 128, 48], outlineGap: 56, outlineRoom: Infinity,
    buttonHeight: 40, toolSize: 44,
  },
  phone: {
    pageWidth: 0, side: 16, pageTop: 68, pageBottom: 88, cardRatio: 1.18,
    pad: [48, 22, 64], type: [32, 21, 17], fit: [72, 16, 24, 16], outlineGap: 0, outlineRoom: Infinity,
    buttonHeight: 36, toolSize: 44,
  },
};

const SPACE_TOOLS = [
  { tool: 'select', key: 'v', label: 'Select and move' },
  { tool: 'sticky', key: 's', label: 'Sticky note' },
  { tool: 'shape', key: 'r', label: 'Shape, press again to change it' },
  { tool: 'connector', key: 'l', label: 'Connector, press again for elbow, curved or straight' },
  { tool: 'text', key: 't', label: 'Text' },
  { tool: 'section', key: 'f', label: 'Section' },
  { tool: 'pen', key: 'p', label: 'Pen' },
  { tool: 'marker', key: 'h', label: 'Highlighter' },
  { tool: 'sticker', key: 'e', label: 'Sticker, pick one from the row' },
  { tool: 'image', key: 'i', label: 'Image from your files', action: true },
  { tool: 'board', key: 'b', label: 'Board inside this board' },
];
// The surface's own board also makes pages.
const ROOT_TOOLS = [...SPACE_TOOLS, { tool: 'page', key: 'n', label: 'New page', action: true }];

const PAGE_TOOLS = [
  { tool: 'select', key: 'v', label: 'Read and select' },
  { tool: 'pen', key: 'p', label: 'Pen on the page' },
  { tool: 'marker', key: 'h', label: 'Highlighter on the page' },
  { tool: 'sticky', key: 's', label: 'Sticky note on the page' },
  { tool: 'board', key: 'b', label: 'Add a board after this paragraph', action: true },
];

const ICONS = {
  page: '<path d="M5.5 3.5h8.2a4.8 4.8 0 0 1 4.8 4.8v12.2h-13z"/><path d="M9 10h6M9 14h4"/>',
  select: '<path d="M6.5 3.5v15.2l4.1-3.9 2.9 6.2 2.6-1.2-2.9-6.1h5.6z"/>',
  sticky: '<rect x="4.5" y="4.5" width="15" height="15" rx="3.75"/><path d="M8 10h8M8 14h5"/>',
  'shape-rect': '<rect x="3.5" y="6" width="17" height="12" rx="1.5"/>',
  'shape-ellipse': '<ellipse cx="12" cy="12" rx="8.5" ry="6.5"/>',
  'shape-diamond': '<path d="M12 3.5 20.5 12 12 20.5 3.5 12z"/>',
  'shape-rounded': '<rect x="3.5" y="6" width="17" height="12" rx="4"/>',
  'shape-triangle': '<path d="M12 4.5 20.5 19.5h-17z"/>',
  'shape-slant': '<path d="M8 6h12.5L16 18H3.5z"/>',
  'connector-curve': '<path d="M4 18.5c6.5 0 7-11 15-11M15.3 4.5 19 7.5l-3.7 3"/>',
  'heads-end': '<path d="M4 12h15M15.5 8.5 19 12l-3.5 3.5"/>',
  'heads-both': '<path d="M5 12h14M15.5 8.5 19 12l-3.5 3.5M8.5 8.5 5 12l3.5 3.5"/>',
  'heads-none': '<path d="M4 12h16"/>',
  front: '<rect x="8.5" y="8.5" width="11" height="11" rx="2.75"/><path d="M4.5 15.5v-11h11"/>',
  back: '<rect x="4.5" y="4.5" width="11" height="11" rx="2.75"/><path d="M19.5 8.5v11h-11"/>',
  duplicate: '<rect x="8.5" y="8.5" width="11" height="11" rx="2.75"/><rect x="4.5" y="4.5" width="11" height="11" rx="2.75"/>',
  remove: '<path d="M5 7h14M10 4.5h4M7 7l1 12.5h8L17 7"/>',
  'align-left': '<path d="M4.5 4v16M8 8h11M8 16h7"/>',
  'align-centre': '<path d="M12 4v16M6.5 8h11M8.5 16h7"/>',
  'align-right': '<path d="M19.5 4v16M5 8h11M9 16h7"/>',
  'align-top': '<path d="M4 4.5h16M8 8v11M16 8v7"/>',
  'align-middle': '<path d="M4 12h16M8 6.5v11M16 8.5v7"/>',
  'align-bottom': '<path d="M4 19.5h16M8 5v11M16 9v7"/>',
  'text-s': '<path d="M9 9.5h6M12 9.5v8"/>',
  'text-m': '<path d="M7.5 7h9M12 7v11.5"/>',
  'text-l': '<path d="M5.5 4.5h13M12 4.5v15"/>',
  'connector-straight': '<path d="M4 19.5 19 8.25M12.9 8.6 19 8.25l-2.2 5.7"/>',
  'connector-elbow': '<path d="M4 18.5h7.5V7.5H19M15.3 4.5 19 7.5l-3.7 3"/>',
  text: '<path d="M5.5 5.5h13M12 5.5v14"/>',
  section: '<rect x="4" y="7.5" width="16" height="12" rx="3"/><path d="M4 3.5h7"/>',
  pen: '<path d="M3.5 16.5c2.6-7.2 5.6-8.4 7.4-4.2s4.9 4.8 9.6-4.8"/>',
  marker: '<path d="M4 17.5 15.5 6l3.5 3.5L7.5 21H4z"/>',
  board: '<rect x="3.5" y="3.5" width="17" height="17" rx="4.25"/><rect x="9" y="9" width="8" height="8" rx="2"/>',
  sticker: '<path d="M12 3.5 14.4 8.6l5.6.6-4.2 3.8 1.2 5.5L12 15.8l-5 2.7 1.2-5.5L4 9.2l5.6-.6z"/>',
  image: '<rect x="3.5" y="5" width="17" height="14" rx="3"/><path d="m3.5 16 5-5 4 4 2.5-2.5 5.5 5.5"/><path d="M15.5 9.5h.01"/>',
};

const PALETTE = ['ink', 'lemon', 'tangerine', 'coral', 'sky', 'mint', 'lilac'];
const PALETTE_NAMES = { ink: 'Ink', lemon: 'Lemon', tangerine: 'Tangerine', coral: 'Coral', sky: 'Sky', mint: 'Mint', lilac: 'Lilac' };
const COLOURED = new Set(['sticky', 'shape', 'section', 'ink', 'sticker']);
const STICKERS = {
  plus: { label: '+1', text: '+1' },
  yes: { label: 'Yes', text: 'Yes' },
  no: { label: 'No', text: 'No' },
  question: { label: 'Question', text: '?' },
  wow: { label: 'Wow', text: '!' },
  heart: { label: 'Love it', path: 'M24 39 9.5 24.5a8.5 8.5 0 0 1 12-12L24 15l2.5-2.5a8.5 8.5 0 0 1 12 12z' },
  star: { label: 'Star', path: 'm24 7 4.9 10.6 11.6 1.3-8.6 7.9 2.4 11.4L24 32.5l-10.3 5.7 2.4-11.4-8.6-7.9 11.6-1.3z' },
  check: { label: 'Done', path: 'M11 25.5 20 34l17-19' },
};
const RESIZABLE = new Set(['sticky', 'shape', 'section', 'board', 'image', 'sticker']);
const CONNECTABLE = new Set(['sticky', 'shape', 'text', 'board', 'image', 'sticker']);
const SHAPE_KINDS = ['rect', 'rounded', 'ellipse', 'diamond', 'triangle', 'slant'];
const CONNECTOR_STYLES = ['elbow', 'curve', 'straight'];
const HEAD_KINDS = ['end', 'both', 'none'];
const MODE_KEY = 'xdocs-mode';

// next/font gives each family its own name; read it from the variables the layout sets.
const familyOf = (variable, fallback) => getComputedStyle(document.documentElement).getPropertyValue(variable).split(',')[0].trim() || fallback;
const DISPLAY_FACE = familyOf('--font-unbounded', 'Unbounded');
const TEXT_FACE = familyOf('--font-onest', 'Onest');
const FACES_TO_MEASURE = [`500 49px ${DISPLAY_FACE}`, `400 19px ${TEXT_FACE}`, `500 15px ${TEXT_FACE}`, `600 16px ${TEXT_FACE}`];
const SVG_NS = 'http://www.w3.org/2000/svg';
const ROOT = 'root';

const root = document.documentElement;
const classesBefore = root.className;
root.classList.add('is-surface', 'is-board', 'is-loading');
host.innerHTML = markup;
const viewport = host.querySelector('.viewport');
const rootWorld = host.querySelector('.world');
const backButton = host.querySelector('.back');
const backLabel = backButton.querySelector('.back-label');
const placeTitle = host.querySelector('.place');
const emptyState = host.querySelector('.empty-board');
const wordmark = host.querySelector('.wordmark');
const outline = host.querySelector('.outline');
const toolbar = host.querySelector('.toolbar');
const modeSwitch = host.querySelector('.mode-switch');
const selectionBar = host.querySelector('.selection-bar');
const zoomControl = host.querySelector('.zoom-control');
const zoomLevel = zoomControl.querySelector('.zoom-level');
const searchForm = host.querySelector('.search');
const searchInput = searchForm.querySelector('input');
const searchResults = searchForm.querySelector('.search-results');
const keysDialog = host.querySelector('.keys');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

const cardEls = [];
const sheetEls = [];
const labelEls = [];
const heights = [];
const spaces = new Map();

let layout = null;
let doc = null;
let activeId = ROOT;
let mode = 'board';
let focus = -1;
let pageScroll = 0;
let nav = [];
let tool = 'select';
let shapeKind = 'rect';
let connectorStyle = 'elbow';
let selection = null;
let gesture = null;
let zoomGesture = null;
let touch = null;
let ignoreNextPop = false;
let rafId = 0;
let outlineHeadings = [];
let vivid = true;
let spaceHeld = false;
let clipboard = null;
let pointerAt = null;
let hoverTarget = null;
let viewOnly = readOnly;
const toolColours = { sticky: 'lemon', shape: 'sky', section: 'mint', pen: 'ink', marker: 'lemon', sticker: 'coral' };
let stickerKind = 'plus';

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
const newId = (prefix) => `${prefix}${randomId(10)}`;
const zoomProgress = (z, from, to) => (Math.abs(Math.log(to / from)) < 1e-6 ? 1 : clamp01(Math.log(z / from) / Math.log(to / from)));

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
  return Boolean(active && (active.isContentEditable || active.tagName === 'INPUT' || active.tagName === 'TEXTAREA'));
}

// A page's words: its title and each heading and paragraph are shared texts, keyed `page/block`.
const textKey = (page, blockId) => `${page.slug}/${blockId}`;
let seededTexts = {};
const wordsOf = (key) => store.readText(key) || seededTexts[key] || '';
const titleOf = (page) => wordsOf(textKey(page, 'title')) || page.title;
const EDITABLE_KINDS = new Set(['h', 'p']);

function blockElements(page) {
  const nodes = [];
  const add = (node, id) => {
    node.dataset.block = id;
    nodes.push(node);
  };
  add(element('h1', '', titleOf(page)), 'title');
  add(element('p', 'meta', page.meta), 'meta');
  for (const block of page.blocks) {
    if (block.kind === 'h' || block.kind === 'p') {
      add(element(block.kind === 'h' ? 'h2' : 'p', '', wordsOf(textKey(page, block.id))), block.id);
    } else if (block.kind === 'list') {
      const list = element('ol');
      for (const item of block.items || []) list.append(element('li', '', item));
      add(list, block.id);
    } else if (block.kind === 'rows') {
      const rows = element('dl', 'rows is-readings');
      for (const [term, detail] of block.rows || []) {
        const row = element('div');
        row.append(element('dt', '', term), element('dd', '', detail));
        rows.append(row);
      }
      add(rows, block.id);
    }
  }
  return nodes;
}

function buildSheet(page) {
  const sheet = element('article', 'sheet');
  sheet.tabIndex = -1;
  sheet.append(...blockElements(page));
  const marks = svgElement('svg', { class: 'page-marks', width: '1', height: '1', 'aria-hidden': 'true' });
  sheet.append(marks);
  return sheet;
}

/** Draws a page's blocks again after its structure changed, keeping the caret where it was. */
function fillSheet(i) {
  const sheet = sheetEls[i];
  const active = sheet.contains(document.activeElement) ? document.activeElement.dataset.block : null;
  const caret = active ? caretIn(document.activeElement) : null;
  for (const el of sheet.querySelectorAll(':scope > [data-block]')) el.remove();
  sheet.prepend(...blockElements(pages[i]));
  labelEls[i].firstChild.textContent = titleOf(pages[i]);
  if (mode === 'reading' && focus === i) {
    setWritable(i, true);
    buildOutline(i);
  }
  renderPageMarks(i);
  const again = active && sheet.querySelector(`:scope > [data-block="${active}"]`);
  if (again) {
    again.focus({ preventScroll: true });
    placeCaret(again, caret ?? 0);
  }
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
    label.append(element('span', 't', titleOf(page)), element('span', 'm', page.meta));

    card.addEventListener('click', (event) => {
      event.preventDefault();
      if (event.detail === 0 && mode === 'board' && activeId === ROOT) requestOpenPage(i);
    });
    card.addEventListener('pointerenter', () => setHover(i, true));
    card.addEventListener('pointerleave', () => setHover(i, false));

    rootWorld.append(card, label);
    cardEls.push(card);
    sheetEls.push(sheet);
    labelEls.push(label);
  });
}

function setHover(i, on) {
  const active = on && mode === 'board' && activeId === ROOT && tool === 'select' && !gesture;
  cardEls[i].classList.toggle('is-hover', active);
  labelEls[i].classList.toggle('is-hover', active);
}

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
    '--block-h': `${Math.round(W * PAGE_MARKS.blockHeight)}px`,
    '--page-sticky': `${Math.round(W * PAGE_MARKS.stickySize)}px`,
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

function measurePage(i) {
  const sheet = sheetEls[i];
  const previous = sheet.style.height;
  sheet.style.height = 'auto';
  heights[i] = sheet.offsetHeight;
  sheet.style.height = previous;
}

function initialDoc() {
  const W = layout.W;
  if (!pages.length) return { width: W, cards: [], spaces: { [ROOT]: { id: ROOT, title, items: [] } }, pageMarks: {} };
  const CH = layout.clipHeight;
  const G = Math.round(W * BOARD.gap);
  const top = Math.round(W * BOARD.titleHeight);
  const cardY = top + G;
  const labelH = Math.round(W * BOARD.labelHeight);
  const frameH = G + CH + labelH + Math.round(G * 0.6);
  const bySlug = (slug) => pages.findIndex((page) => page.slug === slug);
  const graphics = ['fauna-milanese-7'].map(bySlug);
  const web = ['meetsphere', 'magica-italia', 'ediltouch', 'bohostore'].map(bySlug);
  const rowWidth = (count) => G + count * W + (count - 1) * G + G;
  const webX = rowWidth(graphics.length) + Math.round(G * BOARD.frameGap);

  const cards = pages.map(() => ({ x: 0, y: cardY }));
  graphics.forEach((pageIndex, k) => {
    cards[pageIndex] = { x: G + k * (W + G), y: cardY };
  });
  web.forEach((pageIndex, k) => {
    cards[pageIndex] = { x: webX + G + k * (W + G), y: cardY };
  });

  return {
    width: W,
    cards,
    spaces: {
      [ROOT]: {
        id: ROOT,
        title,
        items: [
          { id: 'f-graphics', type: 'section', x: 0, y: top, w: rowWidth(graphics.length), h: frameH, label: 'Graphics', color: 'coral' },
          { id: 'f-web', type: 'section', x: webX, y: top, w: rowWidth(web.length), h: frameH, label: 'Web', color: 'sky' },
          { id: 'l-sample', type: 'link', style: 'straight', from: { card: bySlug('magica-italia') }, to: { card: bySlug('ediltouch') }, label: '' },
        ],
      },
    },
    pageMarks: {},
  };
}

function pageMarks(i) {
  const slug = pages[i].slug;
  if (!doc.pageMarks[slug]) doc.pageMarks[slug] = { ink: [], stickies: [], blocks: [] };
  return doc.pageMarks[slug];
}

function scaleDoc(data, factor, fix = (v) => v) {
  const s = (v) => fix(v * factor);
  data.width = layout.W;
  data.cards = data.cards.map((c) => ({ x: s(c.x), y: s(c.y) }));
  for (const space of Object.values(data.spaces)) {
    for (const item of space.items) {
      for (const key of ['x', 'y', 'w', 'h', 'size']) if (typeof item[key] === 'number') item[key] = s(item[key]);
      if (item.points) item.points = item.points.map(([x, y]) => [s(x), s(y)]);
      for (const end of [item.from, item.to]) {
        if (end && end.x !== undefined) {
          end.x = s(end.x);
          end.y = s(end.y);
        }
      }
    }
  }
  for (const marks of Object.values(data.pageMarks)) {
    for (const stroke of marks.ink) stroke.points = stroke.points.map(([x, y]) => [s(x), s(y)]);
    for (const sticky of marks.stickies) {
      sticky.dx = s(sticky.dx);
      sticky.dy = s(sticky.dy);
    }
  }
  return data;
}

// The store keeps geometry in canonical units, where a page card is CANON wide on every device,
// and names pages by slug. This side keeps device pixels and page indexes.
const CANON = 760;
const toThousandths = (v) => Math.round(v * 1000) / 1000;

function recordsDoc(source) {
  const data = scaleDoc(JSON.parse(JSON.stringify(source)), CANON / layout.W, toThousandths);
  const cards = {};
  data.cards.forEach((card, i) => {
    if (pages[i]) cards[pages[i].slug] = card;
  });
  for (const space of Object.values(data.spaces)) {
    for (const item of space.items) {
      for (const end of [item.from, item.to]) {
        if (end && end.card !== undefined) {
          end.page = pages[end.card] ? pages[end.card].slug : null;
          delete end.card;
        }
      }
    }
  }
  const pageEntries = pages.map((page) => ({ id: page.slug, title: page.title, meta: page.meta || '', blocks: page.blocks }));
  return { pages: pageEntries, spaces: data.spaces, cards, pageMarks: data.pageMarks };
}

const pagesFrom = (entries = []) =>
  entries.map((entry) => ({ slug: entry.id, title: entry.title || '', meta: entry.meta || '', blocks: entry.blocks || [] }));

/** The sample's pages as records, and the words that go with them. */
function sampleSeed(sample) {
  const texts = {};
  const entries = sample.map((page) => {
    texts[`${page.slug}/title`] = page.title;
    const blocks = page.blocks.map((block, n) => {
      const id = `b${n + 1}`;
      if (block.h || block.p) texts[`${page.slug}/${id}`] = block.h || block.p;
      if (block.h) return { id, kind: 'h' };
      if (block.p) return { id, kind: 'p' };
      if (block.list) return { id, kind: 'list', items: block.list };
      return { id, kind: 'rows', rows: block.rows };
    });
    return { id: page.slug, title: page.title, meta: page.meta, blocks };
  });
  return { entries, texts };
}

/** Swaps the page cards for a new set of pages, keeping every page that stays where the others point to it. */
function rebuildPages(next) {
  const oldIds = pages.map((page) => page.slug);
  if (selection && selection.space === ROOT) clearSelection();
  for (const el of [...cardEls, ...labelEls]) el.remove();
  cardEls.length = 0;
  sheetEls.length = 0;
  labelEls.length = 0;
  heights.length = 0;
  pages = next;
  buildCards();
  pages.forEach((_, i) => measurePage(i));
  sheetEls.forEach((sheet) => {
    sheet.style.height = `${layout.clipHeight}px`;
  });
  const index = new Map(pages.map((page, i) => [page.slug, i]));
  for (const frame of nav) if (frame.type === 'page') frame.page = index.has(oldIds[frame.page]) ? index.get(oldIds[frame.page]) : -1;
  if (nav.some((frame) => frame.type === 'page' && frame.page < 0)) resetToRoot();
}

/** Changes to the set of pages are made on the records, where pages are named, then drawn again. */
function editPages(change) {
  const next = recordsDoc(doc);
  change(next);
  rebuildPages(pagesFrom(next.pages));
  restore(engineDoc(next));
  commit();
}

const NEW_PAGE_TITLE = 'Untitled page';

function createPage() {
  if (viewOnly) return;
  const id = newId('p');
  const centre = toWorld(ROOT, layout.vw / 2, layout.vh / 2);
  const k = CANON / layout.W;
  editPages((next) => {
    next.pages.push({ id, title: NEW_PAGE_TITLE, meta: '', blocks: [{ id: newId('b'), kind: 'p' }] });
    next.cards[id] = { x: toThousandths((centre.x - layout.W / 2) * k), y: toThousandths((centre.y - layout.clipHeight / 2) * k) };
  });
  store.editText(`${id}/title`, { index: 0, remove: 0, insert: NEW_PAGE_TITLE });
  const i = pages.findIndex((page) => page.slug === id);
  if (i >= 0) {
    fillSheet(i);
    select(ROOT, [`card:${i}`]);
  }
}

function deletePages(indexes) {
  const ids = new Set(indexes.map((i) => pages[i] && pages[i].slug).filter(Boolean));
  if (!ids.size || viewOnly) return;
  editPages((next) => {
    next.pages = next.pages.filter((page) => !ids.has(page.id));
    for (const id of ids) {
      // Boards placed between the page's paragraphs go with it.
      for (const block of (next.pageMarks[id] && next.pageMarks[id].blocks) || []) delete next.spaces[block.space];
      delete next.cards[id];
      delete next.pageMarks[id];
    }
    const root = next.spaces[ROOT];
    if (root) root.items = root.items.filter((item) => ![item.from, item.to].some((end) => end && ids.has(end.page)));
  });
}

function engineDoc(shared) {
  const data = JSON.parse(JSON.stringify(shared));
  const parked = new Set();
  const index = new Map(pages.map((page, i) => [page.slug, i]));
  let fallback = null;
  data.cards = pages.map((page, i) => {
    if (data.cards[page.slug]) return data.cards[page.slug];
    fallback = fallback || initialDoc();
    return { x: (fallback.cards[i].x * CANON) / layout.W, y: (fallback.cards[i].y * CANON) / layout.W };
  });
  data.spaces[ROOT] = data.spaces[ROOT] || { id: ROOT, title, items: [] };
  for (const space of Object.values(data.spaces)) {
    // A line to a page this screen does not have would point nowhere: it waits, untouched.
    space.items = space.items.filter((item) => {
      const drawable = [item.from, item.to].every((end) => !end || end.page === undefined || index.has(end.page));
      if (!drawable) parked.add(`item/${space.id}/${item.id}`);
      return drawable;
    });
    for (const item of space.items) {
      for (const end of [item.from, item.to]) {
        if (end && end.page !== undefined) {
          end.card = index.get(end.page);
          delete end.page;
        }
      }
    }
  }
  parkedKeys = parked;
  return scaleDoc(data, layout.W / CANON);
}

// storeRecords mirrors the store. syncedRecords is what this screen's doc was last built from or
// last wrote, so a commit sends only this person's edits, never a stale copy of someone else's.
let storeRecords = new Map();
let syncedRecords = new Map();
let remoteDirty = false;
let syncTimer = 0;
let unsubscribeStore = null;

// Records this screen cannot draw (a newer version's, or a line to a page it does not have) are
// never deleted by its commits.
let parkedKeys = new Set();
const owned = (key) => isKnown(key) && !parkedKeys.has(key);

function commit() {
  const now = flatten(recordsDoc(doc), syncedRecords);
  const changes = diff(syncedRecords, now, owned);
  for (const [key, value] of syncedRecords) if (!now.has(key) && !owned(key)) now.set(key, value);
  syncedRecords = now;
  host.lastCommitSize = changes.length;
  if (!changes.length || viewOnly) return;
  applyChanges(storeRecords, changes);
  store.apply(changes);
  onChange(recordsDoc(doc));
  if (remoteDirty) scheduleSync();
}

function onStoreChanges(changes) {
  applyChanges(storeRecords, changes);
  remoteDirty = true;
  scheduleSync();
}

// Someone else's change waits while this person is mid-gesture or typing, then lands whole.
// Writing on a page does not hold back other people's changes: the page redraws around the caret.
const writingOnPage = () => Boolean(document.activeElement && document.activeElement.closest && document.activeElement.closest('.sheet'));
const busy = () =>
  Boolean(gesture || zoomGesture || (touch && touch.started) || mode === 'travel' || mode === 'zoom' || (isEditing() && !writingOnPage()));

function scheduleSync() {
  if (syncTimer) return;
  syncTimer = setTimeout(() => {
    syncTimer = 0;
    if (!remoteDirty || destroyed) return;
    if (busy()) {
      scheduleSync();
      return;
    }
    const shared = unflatten(storeRecords);
    const nextPages = pagesFrom(shared.pages);
    const outline = (list) => JSON.stringify(list.map((page) => [page.slug, page.meta]));
    const pagesChanged = outline(nextPages) !== outline(pages);
    // A page changing under someone who is reading waits until they are back on the board.
    if (pagesChanged && mode !== 'board') {
      scheduleSync();
      return;
    }
    remoteDirty = false;
    syncedRecords = new Map(storeRecords);
    if (pagesChanged) rebuildPages(nextPages);
    else {
      nextPages.forEach((page, i) => {
        const changed = JSON.stringify(page.blocks) !== JSON.stringify(pages[i].blocks) || page.title !== pages[i].title;
        pages[i] = page;
        if (changed) fillSheet(i);
      });
    }
    restore(engineDoc(shared));
  }, MOTION.remoteSyncMs);
}



const spaceData = (id) => doc.spaces[id];
const findItem = (spaceId, itemId) => spaceData(spaceId).items.find((item) => item.id === itemId);

function runtime(id) {
  if (spaces.has(id)) return spaces.get(id);
  let world = rootWorld;
  let marks = rootWorld.querySelector('.marks');
  if (id !== ROOT) {
    world = element('div', 'world is-space');
    world.dataset.space = id;
    marks = svgElement('svg', { class: 'marks', width: '1', height: '1', 'aria-hidden': 'true' });
    world.append(marks);
  }
  const rt = { id, world, marks, els: new Map(), camera: { x: 0, y: 0, z: 1 }, host: null, mini: { m: 1, ox: 0, oy: 0 } };
  spaces.set(id, rt);
  renderSpace(id);
  return rt;
}

function applyCamera(id = activeId) {
  const rt = runtime(id);
  const { x, y, z } = rt.camera;
  rt.world.style.transform = `translate(${x}px, ${y}px) scale(${z})`;
  rt.world.style.setProperty('--z', String(z));
  if (id === activeId && rt.dots) renderDots();
  if (id === activeId) zoomLevel.textContent = `${Math.round(z * 100)}%`;
  if (id === activeId && !selectionBar.hidden) positionSelectionBar();
  if (id === activeId) renderPeers();
  for (const child of childSpaces(id)) {
    const crt = spaces.get(child.space);
    if (crt && crt.host) crt.world.style.setProperty('--z', String(z * crt.mini.m));
  }
}

function childSpaces(id) {
  const children = spaceData(id).items.filter((item) => item.type === 'board').map((item) => ({ space: item.space, item }));
  if (id === ROOT) {
    pages.forEach((page, i) => {
      for (const block of pageMarks(i).blocks) children.push({ space: block.space, block, page: i });
    });
  }
  return children;
}

function spaceBounds(id) {
  const W = layout.W;
  const rects = spaceData(id).items.filter((item) => item.type !== 'link').map((item) => itemRect(id, item));
  if (id === ROOT) {
    rects.push({ x: 0, y: 0, w: W * 2.4, h: W * BOARD.titleHeight });
    doc.cards.forEach((c) => rects.push({ x: c.x, y: c.y, w: W, h: layout.clipHeight + W * (BOARD.labelGap + BOARD.labelHeight) }));
    // A surface with nothing on it yet keeps room under its title, so the title stays a title.
    if (rects.length === 1) rects.push({ x: 0, y: 0, w: W * BOARD.emptyBounds[0] * 2, h: W * (BOARD.titleHeight + BOARD.emptyBounds[1]) });
  }
  if (!rects.length) return { x: 0, y: 0, w: W * BOARD.emptyBounds[0], h: W * BOARD.emptyBounds[1], empty: true };
  const minX = Math.min(...rects.map((r) => r.x));
  const minY = Math.min(...rects.map((r) => r.y));
  const maxX = Math.max(...rects.map((r) => r.x + r.w));
  const maxY = Math.max(...rects.map((r) => r.y + r.h));
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

function fitCamera(bounds, maxZoom = 0.6) {
  const [top, right, bottom, left] = layout.L.fit;
  const z = clamp(Math.min((layout.vw - left - right) / bounds.w, (layout.vh - top - bottom) / bounds.h), BOARD.minZoom, maxZoom);
  return {
    z,
    x: left + (layout.vw - left - right - bounds.w * z) / 2 - bounds.x * z,
    y: top + (layout.vh - top - bottom - bounds.h * z) / 2 - bounds.y * z,
  };
}

function rootStartCamera() {
  if (layout.kind !== 'phone') return fitCamera(spaceBounds(ROOT));
  const first = spaceData(ROOT).items.find((item) => item.type === 'section');
  const view = first ? fitCamera({ x: 0, y: 0, w: first.x + first.w, h: first.y + first.h }) : fitCamera(spaceBounds(ROOT));
  return { ...view, y: layout.L.fit[0] };
}

function boardCamera(id) {
  return fitCamera(spaceBounds(id), BOARD.boardFitMax);
}

function itemRect(spaceId, item) {
  if (item.type === 'sticky' || item.type === 'sticker') return { x: item.x, y: item.y, w: item.size, h: item.size };
  if (item.type === 'text') {
    const el = runtime(spaceId).els.get(item.id)?.el;
    return { x: item.x, y: item.y, w: el ? el.offsetWidth : layout.W * 0.3, h: el ? el.offsetHeight : layout.W * 0.1 };
  }
  if (item.type === 'ink') {
    const xs = item.points.map((p) => p[0]);
    const ys = item.points.map((p) => p[1]);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }
  if (item.type === 'board') {
    return { x: item.x, y: item.y, w: item.w, h: item.h + layout.W * BOARD.labelHeight * 0.5 };
  }
  return { x: item.x, y: item.y, w: item.w, h: item.h };
}

function cardRect(i) {
  const c = doc.cards[i];
  return { x: c.x, y: c.y, w: layout.W, h: layout.clipHeight };
}

function endRect(spaceId, end) {
  if (end.card !== undefined) return cardRect(end.card);
  if (end.item !== undefined) {
    const item = findItem(spaceId, end.item);
    if (item) {
      const r = itemRect(spaceId, item);
      return item.type === 'board' ? { ...r, h: item.h } : r;
    }
  }
  return null;
}

function endCenter(spaceId, end) {
  const r = endRect(spaceId, end);
  return r ? { x: r.x + r.w / 2, y: r.y + r.h / 2 } : { x: end.x, y: end.y };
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

function arrowHead(tip, ux, uy) {
  const wing = layout.W * BOARD.arrowWing;
  const back = Math.atan2(-uy, -ux);
  const w1 = { x: tip.x + Math.cos(back + MARK.xStrokeAngle) * wing, y: tip.y + Math.sin(back + MARK.xStrokeAngle) * wing };
  const w2 = { x: tip.x + Math.cos(back - MARK.xStrokeAngle) * wing, y: tip.y + Math.sin(back - MARK.xStrokeAngle) * wing };
  return `M${w1.x} ${w1.y}L${tip.x} ${tip.y}L${w2.x} ${w2.y}`;
}

function roundedPath(points, radius) {
  if (points.length < 3) return `M${points[0].x} ${points[0].y}L${points[points.length - 1].x} ${points[points.length - 1].y}`;
  let d = `M${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const prev = points[i - 1];
    const corner = points[i];
    const next = points[i + 1];
    const inLen = Math.hypot(corner.x - prev.x, corner.y - prev.y);
    const outLen = Math.hypot(next.x - corner.x, next.y - corner.y);
    const r = Math.min(radius, inLen / 2, outLen / 2);
    if (r < 0.5) {
      d += `L${corner.x} ${corner.y}`;
      continue;
    }
    const a = { x: corner.x - ((corner.x - prev.x) / inLen) * r, y: corner.y - ((corner.y - prev.y) / inLen) * r };
    const b = { x: corner.x + ((next.x - corner.x) / outLen) * r, y: corner.y + ((next.y - corner.y) / outLen) * r };
    d += `L${a.x} ${a.y}Q${corner.x} ${corner.y} ${b.x} ${b.y}`;
  }
  const last = points[points.length - 1];
  return `${d}L${last.x} ${last.y}`;
}

function exitSides(r1, r2, a, b) {
  if (r1 && r2) {
    if (r2.x >= r1.x + r1.w) return 'right';
    if (r2.x + r2.w <= r1.x) return 'left';
    if (r2.y >= r1.y + r1.h) return 'down';
    if (r2.y + r2.h <= r1.y) return 'up';
  }
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'right' : 'left';
  return dy >= 0 ? 'down' : 'up';
}

const SIDE_VECTOR = { right: [1, 0], left: [-1, 0], down: [0, 1], up: [0, -1] };

function sidePoint(rect, side, along) {
  if (side === 'right') return { x: rect.x + rect.w, y: along };
  if (side === 'left') return { x: rect.x, y: along };
  if (side === 'down') return { x: along, y: rect.y + rect.h };
  return { x: along, y: rect.y };
}

function linkGeometry(spaceId, link) {
  const r1 = endRect(spaceId, link.from);
  const r2 = endRect(spaceId, link.to);
  const a = endCenter(spaceId, link.from);
  const b = endCenter(spaceId, link.to);
  const gap = layout.W * BOARD.linkGap;
  const heads = link.heads || 'end';
  const style = link.style || 'straight';
  let line;
  let p1;
  let p2;
  let endDir;
  let startDir;
  let mid;

  if (style === 'straight') {
    p1 = r1 ? rectEdgeToward(r1, b) : a;
    p2 = r2 ? rectEdgeToward(r2, a) : b;
    const length = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
    const ux = (p2.x - p1.x) / length;
    const uy = (p2.y - p1.y) / length;
    if (r1) p1 = { x: p1.x + ux * gap, y: p1.y + uy * gap };
    if (r2) p2 = { x: p2.x - ux * gap, y: p2.y - uy * gap };
    line = `M${p1.x} ${p1.y}L${p2.x} ${p2.y}`;
    endDir = [ux, uy];
    startDir = [-ux, -uy];
    mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  } else {
    const side = exitSides(r1, r2, a, b);
    const [sx, sy] = SIDE_VECTOR[side];
    const horizontal = sx !== 0;
    const overlap = r1 && r2 && (horizontal
      ? [Math.max(r1.y, r2.y), Math.min(r1.y + r1.h, r2.y + r2.h)]
      : [Math.max(r1.x, r2.x), Math.min(r1.x + r1.w, r2.x + r2.w)]);
    const shared = overlap && overlap[1] - overlap[0] > 0 ? (overlap[0] + overlap[1]) / 2 : null;
    const along1 = shared ?? (horizontal ? a.y : a.x);
    const along2 = shared ?? (horizontal ? b.y : b.x);
    p1 = r1 ? sidePoint(r1, side, along1) : { ...a };
    p2 = r2 ? sidePoint(r2, { right: 'left', left: 'right', down: 'up', up: 'down' }[side], along2) : { ...b };
    if (r1) p1 = { x: p1.x + sx * gap, y: p1.y + sy * gap };
    if (r2) p2 = { x: p2.x - sx * gap, y: p2.y - sy * gap };
    endDir = [sx, sy];
    startDir = [-sx, -sy];
    if (style === 'curve') {
      const reach = Math.max(Math.abs(horizontal ? p2.x - p1.x : p2.y - p1.y) / 2, layout.W * 0.08);
      const c1 = { x: p1.x + sx * reach, y: p1.y + sy * reach };
      const c2 = { x: p2.x - sx * reach, y: p2.y - sy * reach };
      line = `M${p1.x} ${p1.y}C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${p2.x} ${p2.y}`;
      mid = { x: 0.125 * p1.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * p2.x, y: 0.125 * p1.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * p2.y };
    } else {
      const points = horizontal
        ? [p1, { x: (p1.x + p2.x) / 2, y: p1.y }, { x: (p1.x + p2.x) / 2, y: p2.y }, p2]
        : [p1, { x: p1.x, y: (p1.y + p2.y) / 2 }, { x: p2.x, y: (p1.y + p2.y) / 2 }, p2];
      line = roundedPath(points, layout.W * BOARD.elbowRadius);
      mid = { x: (points[1].x + points[2].x) / 2, y: (points[1].y + points[2].y) / 2 };
    }
  }
  let head = heads === 'none' ? '' : arrowHead(p2, endDir[0], endDir[1]);
  if (heads === 'both') head += arrowHead(p1, startDir[0], startDir[1]);
  return { line, head, mid, p1, p2 };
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

function shapePath(item) {
  const { x, y, w, h } = item;
  if (item.shape === 'ellipse') {
    return `M${x} ${y + h / 2}A${w / 2} ${h / 2} 0 1 0 ${x + w} ${y + h / 2}A${w / 2} ${h / 2} 0 1 0 ${x} ${y + h / 2}Z`;
  }
  if (item.shape === 'diamond') return `M${x + w / 2} ${y}L${x + w} ${y + h / 2}L${x + w / 2} ${y + h}L${x} ${y + h / 2}Z`;
  if (item.shape === 'triangle') return `M${x + w / 2} ${y}L${x + w} ${y + h}L${x} ${y + h}Z`;
  if (item.shape === 'slant') {
    const lean = Math.min(w * 0.4, h / Math.tan(Math.PI / 2 - MARK.xStrokeAngle) * 0.5);
    return `M${x + lean} ${y}H${x + w}L${x + w - lean} ${y + h}H${x}Z`;
  }
  const r = item.shape === 'rounded' ? Math.min(w, h) * MARK.oRadiusOverHeight : Math.min(w, h) * 0.04;
  return `M${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z`;
}

function renderSpace(id) {
  const rt = spaces.get(id);
  if (!rt) return;
  if (id === ROOT) doc.cards.forEach((_, i) => placeCard(i));
  const live = new Set();
  for (const item of spaceData(id).items) {
    live.add(item.id);
    renderItem(id, item);
  }
  for (const [itemId, parts] of rt.els) {
    if (live.has(itemId) || itemId.startsWith('preview')) continue;
    parts.el?.remove();
    parts.group?.remove();
    parts.label?.remove();
    rt.els.delete(itemId);
  }
}

function placeCard(i) {
  const c = doc.cards[i];
  cardEls[i].style.transform = `translate(${c.x}px, ${c.y}px)`;
  labelEls[i].style.transform = `translate(${c.x}px, ${c.y + layout.clipHeight + layout.W * BOARD.labelGap}px)`;
}

function parts(spaceId, item) {
  const rt = runtime(spaceId);
  let p = rt.els.get(item.id);
  if (p) return p;
  p = {};
  if (item.type === 'section') {
    p.el = element('div', 'frame');
    const box = element('div', 'frame-box');
    const label = element('div', 'frame-label');
    label.dataset.edit = 'label';
    p.el.append(box, label);
    rt.world.insertBefore(p.el, rt.marks);
  } else if (item.type === 'text') {
    p.el = element('div', 'note');
    p.el.dataset.edit = 'text';
    rt.world.append(p.el);
  } else if (item.type === 'sticky') {
    p.el = element('div', 'sticky');
    p.el.append(element('div', 'sticky-text'));
    p.el.firstChild.dataset.edit = 'text';
    rt.world.append(p.el);
  } else if (item.type === 'shape') {
    p.group = svgElement('g', { class: 'shape' });
    p.group.append(svgElement('path', { class: 'outline' }), svgElement('path', { class: 'hit fill' }));
    rt.marks.append(p.group);
    p.el = element('div', 'shape-text');
    p.el.append(element('div', 'shape-text-inner'));
    p.el.firstChild.dataset.edit = 'text';
    rt.world.append(p.el);
  } else if (item.type === 'sticker') {
    p.el = element('div', 'sticker');
    rt.world.append(p.el);
  } else if (item.type === 'image') {
    p.el = element('div', 'image');
    const img = element('img');
    img.alt = '';
    img.draggable = false;
    p.el.append(img);
    rt.world.insertBefore(p.el, rt.marks);
  } else if (item.type === 'board') {
    p.el = element('div', 'board-card');
    const thumb = element('div', 'thumb');
    thumb.tabIndex = 0;
    thumb.setAttribute('role', 'button');
    p.el.append(thumb, element('div', 'board-label'));
    p.el.querySelector(':scope > .board-label').dataset.edit = 'title';
    rt.world.insertBefore(p.el, rt.marks);
  } else if (item.type === 'link') {
    p.group = svgElement('g', { class: 'link' });
    p.group.append(svgElement('path', { class: 'line' }), svgElement('path', { class: 'head' }), svgElement('path', { class: 'hit' }));
    rt.marks.append(p.group);
    p.label = element('div', 'link-label');
    p.label.dataset.edit = 'label';
    rt.world.append(p.label);
  } else if (item.type === 'ink') {
    p.group = svgElement('g', { class: item.kind === 'marker' ? 'ink is-marker' : 'ink' });
    p.group.append(svgElement('path', { class: 'stroke' }), svgElement('path', { class: 'hit' }));
    rt.marks.append(p.group);
  }
  for (const node of [p.el, p.group, p.label]) {
    if (!node) continue;
    node.setAttribute('data-item', item.id);
    node.setAttribute('data-space', spaceId);
  }
  if (p.group) {
    p.group.setAttribute('data-item', item.id);
    p.group.setAttribute('data-space', spaceId);
  }
  rt.els.set(item.id, p);
  return p;
}

function colourValue(key, onPage = false) {
  if (key === 'ink') return onPage ? 'var(--ink)' : 'var(--board-fg)';
  return `var(--${key})`;
}

function setColour(node, key, onPage = false) {
  if (!node) return;
  if (key) node.style.setProperty('--c', colourValue(key, onPage));
  else node.style.removeProperty('--c');
}

function setEditableText(node, text) {
  if (node && document.activeElement !== node) node.textContent = text;
}

function renderItem(spaceId, item) {
  const p = parts(spaceId, item);
  const selected = isSelected(spaceId, item.id);
  if (item.type === 'section') {
    p.el.style.transform = `translate(${item.x}px, ${item.y}px)`;
    p.el.style.width = `${item.w}px`;
    p.el.style.height = `${item.h}px`;
    setEditableText(p.el.querySelector('.frame-label'), item.label);
  } else if (item.type === 'text') {
    p.el.style.transform = `translate(${item.x}px, ${item.y}px)`;
    p.el.style.setProperty('--fs', String(item.fs || 1));
    setEditableText(p.el, item.text);
  } else if (item.type === 'sticky') {
    p.el.style.transform = `translate(${item.x}px, ${item.y}px)`;
    p.el.style.width = `${item.size}px`;
    p.el.style.height = `${item.size}px`;
    setEditableText(p.el.firstChild, item.text);
  } else if (item.type === 'shape') {
    const d = shapePath(item);
    for (const path of p.group.querySelectorAll('path')) path.setAttribute('d', d);
    p.el.style.transform = `translate(${item.x}px, ${item.y}px)`;
    p.el.style.width = `${item.w}px`;
    p.el.style.height = `${item.h}px`;
    setEditableText(p.el.firstChild, item.text);
  } else if (item.type === 'sticker') {
    p.el.style.transform = `translate(${item.x}px, ${item.y}px) rotate(${item.tilt || 0}deg)`;
    p.el.style.width = `${item.size}px`;
    p.el.style.height = `${item.size}px`;
    if (p.el.dataset.kind !== item.kind) {
      p.el.dataset.kind = item.kind;
      const sticker = STICKERS[item.kind] || STICKERS.plus;
      p.el.setAttribute('aria-label', sticker.label);
      p.el.innerHTML = sticker.path
        ? `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="${sticker.path}"/></svg>`
        : `<span>${sticker.text}</span>`;
    }
  } else if (item.type === 'image') {
    p.el.style.transform = `translate(${item.x}px, ${item.y}px)`;
    p.el.style.width = `${item.w}px`;
    p.el.style.height = `${item.h}px`;
    const img = p.el.firstChild;
    if (img.getAttribute('src') !== item.src) img.setAttribute('src', item.src);
  } else if (item.type === 'board') {
    p.el.style.transform = `translate(${item.x}px, ${item.y}px)`;
    p.el.style.width = `${item.w}px`;
    const thumb = p.el.querySelector(':scope > .thumb');
    thumb.style.height = `${item.h}px`;
    thumb.setAttribute('aria-label', item.title ? `Open the board ${item.title}` : 'Open this board');
    setEditableText(p.el.querySelector(':scope > .board-label'), item.title);
  } else if (item.type === 'link') {
    if (!endRect(spaceId, item.from) && item.from.x === undefined) return;
    const g = linkGeometry(spaceId, item);
    const [line, head, hit] = p.group.children;
    line.setAttribute('d', g.line);
    head.setAttribute('d', g.head);
    hit.setAttribute('d', g.line);
    p.label.style.transform = `translate(${g.mid.x}px, ${g.mid.y}px) translate(-50%, -50%)`;
    setEditableText(p.label, item.label);
    p.label.classList.toggle('is-empty', !item.label);
  } else if (item.type === 'ink') {
    const d = inkPath(item.points);
    for (const path of p.group.querySelectorAll('path')) path.setAttribute('d', d);
  }
  if (COLOURED.has(item.type)) setColour(item.type === 'shape' || item.type === 'ink' ? p.group : p.el, item.color);
  for (const node of [p.el, p.group, p.label]) node?.classList.toggle('is-selected', Boolean(selected));
}

function rerenderLinks(spaceId) {
  for (const item of spaceData(spaceId).items) if (item.type === 'link') renderItem(spaceId, item);
}

function thumbHost(spaceId, child) {
  if (child.block) return blockHost(child.page, child.block.id);
  return runtime(spaceId).els.get(child.item.id)?.el.querySelector(':scope > .thumb');
}

function fitMini(childId, host) {
  const bounds = spaceBounds(childId);
  const hw = host.clientWidth;
  const hh = host.clientHeight;
  const pad = layout.W * BOARD.thumbPad;
  const m = Math.min((hw - 2 * pad) / bounds.w, (hh - 2 * pad) / bounds.h, BOARD.thumbMaxScale);
  return { m, ox: (hw - bounds.w * m) / 2 - bounds.x * m, oy: (hh - bounds.h * m) / 2 - bounds.y * m };
}

function mount(childId, host, parentZ) {
  const crt = runtime(childId);
  if (!host) return;
  if (crt.world.parentElement !== host) host.append(crt.world);
  crt.host = host;
  crt.mini = fitMini(childId, host);
  crt.world.style.transform = `translate(${crt.mini.ox}px, ${crt.mini.oy}px) scale(${crt.mini.m})`;
  crt.world.style.setProperty('--z', String(parentZ * crt.mini.m));
  crt.world.style.opacity = '';
  crt.world.classList.add('is-thumb');
  crt.world.inert = true;
}

function mountChildren(spaceId) {
  const z = runtime(spaceId).camera.z;
  for (const child of childSpaces(spaceId)) {
    if (!doc.spaces[child.space]) continue;
    const crt = runtime(child.space);
    unmountChildren(child.space);
    mount(child.space, thumbHost(spaceId, child), child.block ? 1 : z);
    crt.world.style.display = '';
  }
}

function unmountChildren(spaceId) {
  for (const child of childSpaces(spaceId)) {
    const crt = spaces.get(child.space);
    if (crt && crt.host && crt.world.parentElement === crt.host) crt.world.remove();
    if (crt) crt.host = null;
  }
}

function refreshThumb(childId) {
  const crt = spaces.get(childId);
  if (!crt || !crt.host) return;
  const z = parseFloat(crt.world.style.getPropertyValue('--z')) / crt.mini.m || 1;
  mount(childId, crt.host, z);
}

function setOthers(level, labels = level) {
  rootWorld.style.setProperty('--others', String(level));
  rootWorld.style.setProperty('--labels', String(labels));
}

function returnCameraOfTop() {
  const frame = nav[nav.length - 1];
  return frame && frame.type === 'page' ? frame.returnCamera : null;
}

function focusProgress(z) {
  const from = (returnCameraOfTop() || rootStartCamera()).z;
  if (from >= 0.999) return 1;
  return zoomProgress(z, from, 1);
}

function updateChrome() {
  buildSelectionBar();
  zoomControl.hidden = mode === 'reading';
  const inBoard = activeId !== ROOT;
  const reading = mode === 'reading';
  const showBack = reading || inBoard;
  backButton.style.opacity = showBack ? '1' : '0';
  backButton.style.visibility = showBack ? '' : 'hidden';
  backButton.style.pointerEvents = showBack ? '' : 'none';
  backLabel.textContent = backTarget();
  placeTitle.textContent = inBoard ? spaceData(activeId).title : '';
  placeTitle.style.visibility = inBoard && !reading ? '' : 'hidden';
  emptyState.textContent = 'An empty board. Pick a tool below and start.';
  const showOutline = reading && layout.outlineFits && outlineHeadings.length > 1;
  outline.style.opacity = reading ? '1' : '0';
  outline.style.visibility = showOutline ? '' : 'hidden';
  outline.style.pointerEvents = reading ? '' : 'none';
  emptyState.hidden = !(!reading && mode === 'board' && spaceData(activeId).items.length === 0 && (inBoard || !doc.cards.length));
  root.classList.toggle('is-reading-page', reading);
  buildToolbar(currentTools());
  toolbar.style.opacity = '1';
  toolbar.style.visibility = '';
  if (mode !== 'board') sendCursor(null);
  renderPeers();
}

function backTarget() {
  const frame = nav[nav.length - 1];
  if (!frame) return '';
  if (frame.type === 'page') return spaceData(ROOT).title;
  if (frame.reading) return pages[frame.reading.page].title;
  return spaceData(frame.parent).title || 'Board';
}

function renderFocus(clip) {
  applyCamera(ROOT);
  if (focus < 0) return;
  const q = focusProgress(runtime(ROOT).camera.z);
  setOthers(1 - ramp(MOTION.othersFade, q), 1 - ramp(MOTION.labelFade, q));
  sheetEls[focus].style.height = `${clip === undefined ? lerp(layout.clipHeight, heights[focus], Math.pow(q, MOTION.clipUnrollPower)) : clip}px`;
  const chrome = ramp(MOTION.readingChromeIn, q);
  backButton.style.opacity = String(chrome);
  backButton.style.visibility = chrome > 0 ? '' : 'hidden';
  outline.style.opacity = String(chrome);
  outline.style.visibility = chrome > 0 && layout.outlineFits && outlineHeadings.length > 1 ? '' : 'hidden';
  toolbar.style.opacity = String(1 - ramp([0, 0.3], q) + ramp([0.9, 1], q));
}

function pageCamera(i, scroll = 0) {
  const c = doc.cards[i];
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

function animate(durationMs, ease, frame, done) {
  cancelAnimationFrame(rafId);
  const start = performance.now();
  const step = (now) => {
    const t = clamp01((now - start) / durationMs);
    frame(ease(t), t);
    if (t < 1) rafId = requestAnimationFrame(step);
    else done();
  };
  rafId = requestAnimationFrame(step);
}

function travelRoot(to, durationMs, ease, { unroll = false } = {}, done) {
  const rt = runtime(ROOT);
  const from = { ...rt.camera };
  const clipFrom = focus >= 0 ? sheetEls[focus].offsetHeight : 0;
  rootWorld.classList.add('is-moving');
  animate(durationMs, ease, (p) => {
    rt.camera = cameraBetween(from, to, p);
    renderFocus(unroll && focus >= 0 ? lerp(clipFrom, heights[focus], Math.pow(p, MOTION.clipUnrollPower)) : undefined);
  }, () => {
    rt.camera = { ...to };
    rootWorld.classList.remove('is-moving');
    done();
  });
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
  const from = parseFloat(rootWorld.style.getPropertyValue('--others')) || 1;
  if (from >= 1) return;
  animate(MOTION.othersReturnMs, MOTION.settle, (p) => setOthers(lerp(from, 1, p)), () => setOthers(1));
}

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
  rootWorld.classList.add('is-reading');
  runtime(ROOT).camera = pageCamera(i, 0);
  applyCamera(ROOT);
  // Writable before it is measured, so the page's height is the height it will have.
  setWritable(i, true);
  measurePage(i);
  document.body.style.height = `${layout.pageTop + heights[i] + layout.L.pageBottom}px`;
  sheetEls[i].style.height = 'auto';
  sheetEls[i].removeAttribute('aria-hidden');
  cardEls[i].removeAttribute('href');
  cardEls[i].removeAttribute('aria-label');
  cardEls[i].tabIndex = -1;
  cardEls.forEach((_, j) => setHover(j, false));
  wordmark.href = '#/';
  setOthers(0, 0);
  setTool('select');
  updateChrome();
  renderPageMarks(i);
  window.scrollTo(0, restoreScroll);
  updateOutlineSpy();
  const title = sheetEls[i].querySelector(':scope > h1');
  if (!viewOnly && title.textContent === NEW_PAGE_TITLE) {
    // A page that has never been named opens with its title ready to be typed over.
    title.focus({ preventScroll: true });
    window.getSelection().selectAllChildren(title);
  } else {
    sheetEls[i].focus({ preventScroll: true });
  }
}

function leaveReading() {
  const i = focus;
  pageScroll = window.scrollY;
  viewport.classList.remove('is-reading');
  rootWorld.classList.remove('is-reading');
  runtime(ROOT).camera = pageCamera(i, pageScroll);
  renderFocus(heights[i]);
  root.classList.add('is-board');
  document.body.style.height = '';
  window.scrollTo(0, 0);
  setWritable(i, false);
  sheetEls[i].setAttribute('aria-hidden', 'true');
  cardEls[i].href = navHash(`#/${pages[i].slug}`);
  cardEls[i].setAttribute('aria-label', `Open ${pages[i].title}`);
  cardEls[i].removeAttribute('tabindex');
  wordmark.removeAttribute('href');
  clearSelection();
}

function landOnRoot({ keepOthers = false } = {}) {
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
  applyCamera(ROOT);
  if (keepOthers) returnOthers();
  else setOthers(1);
  updateChrome();
  if (i >= 0) cardEls[i].focus({ preventScroll: true });
}

function openPage(i, returnCamera) {
  if (mode !== 'board' || activeId !== ROOT) return;
  nav.push({ type: 'page', page: i, returnCamera, hash: navHash(`#/${pages[i].slug}`) });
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
  travelRoot(pageCamera(i, 0), MOTION.pushInMs, MOTION.pushIn, { unroll: true }, enterReading);
}

function closePage() {
  if (mode !== 'reading') return;
  const frame = nav.pop();
  mode = 'travel';
  leaveReading();
  const target = frame.returnCamera || rootStartCamera();
  if (reduceMotion.matches) {
    fadeSwap(() => {
      runtime(ROOT).camera = { ...target };
      landOnRoot();
    });
    return;
  }
  nav.push(frame);
  travelRoot(target, MOTION.pullBackMs, MOTION.pullBack, {}, () => {
    nav.pop();
    landOnRoot();
  });
}

function navHash(hash) {
  return hash;
}

function surfaceUrl() {
  return location.pathname + location.search;
}

function slugFromHash() {
  const match = location.hash.match(/^#\/([\w-]+)$/);
  return match ? match[1] : null;
}

function requestOpenPage(i) {
  if (mode !== 'board' || activeId !== ROOT) return;
  const camera = { ...runtime(ROOT).camera };
  history.pushState({ level: nav.length + 1 }, '', navHash(`#/${pages[i].slug}`));
  openPage(i, camera);
}

// Opening a board: the board's own layer lifts out of its card and its camera grows to fit the
// screen; the parent rides along, derived from the board's camera, and fades.

function hostOf(frameOrChild) {
  if (frameOrChild.block || frameOrChild.host?.kind === 'block') {
    const page = frameOrChild.page ?? frameOrChild.host.page;
    const blockId = frameOrChild.block?.id ?? frameOrChild.host.block;
    const el = blockHost(page, blockId);
    const c = doc.cards[page];
    const block = el.closest('.board-block');
    const [bx, by] = borderOf(el);
    return { el, hx: c.x + block.offsetLeft + el.offsetLeft + bx, hy: c.y + block.offsetTop + el.offsetTop + by };
  }
  const itemId = frameOrChild.item?.id ?? frameOrChild.host.item;
  const parent = frameOrChild.parent ?? activeId;
  const item = findItem(parent, itemId);
  const el = runtime(parent).els.get(itemId).el.querySelector(':scope > .thumb');
  const [bx, by] = borderOf(el);
  return { el, hx: item.x + bx, hy: item.y + by };
}

function borderOf(el) {
  const style = getComputedStyle(el);
  return [parseFloat(style.borderLeftWidth) || 0, parseFloat(style.borderTopWidth) || 0];
}

function composeChild(parentCamera, hx, hy, mini) {
  return { z: parentCamera.z * mini.m, x: parentCamera.x + (hx + mini.ox) * parentCamera.z, y: parentCamera.y + (hy + mini.oy) * parentCamera.z };
}

function parentFromChild(childCamera, hx, hy, mini) {
  const z = childCamera.z / mini.m;
  return { z, x: childCamera.x - (hx + mini.ox) * z, y: childCamera.y - (hy + mini.oy) * z };
}

function liftChild(childId) {
  const crt = runtime(childId);
  crt.world.classList.remove('is-thumb');
  crt.world.inert = false;
  viewport.append(crt.world);
  crt.host = null;
}

function openBoard(child, { returnCamera, viaZoom = false, instant = false } = {}) {
  if (mode !== 'board' && mode !== 'reading' && !viaZoom) return;
  const parentId = child.block ? ROOT : activeId;
  const prt = runtime(parentId);
  let reading = null;
  if (mode === 'reading') {
    reading = { page: focus, scroll: window.scrollY };
    leaveReading();
  }
  const { el, hx, hy } = hostOf({ ...child, parent: parentId });
  const crt = runtime(child.space);
  if (crt.host !== el) mount(child.space, el, prt.camera.z);
  const mini = { ...crt.mini };
  const start = composeChild(prt.camera, hx, hy, mini);
  const target = boardCamera(child.space);
  const frame = {
    type: 'board',
    child: child.space,
    parent: parentId,
    host: child.block ? { kind: 'block', page: child.page, block: child.block.id } : { kind: 'item', item: child.item.id },
    returnCamera: returnCamera || { ...prt.camera },
    reading,
    hash: navHash(`#/b/${child.space}`),
  };
  nav.push(frame);
  mode = 'travel';
  clearSelection();
  unmountChildren(child.space);
  liftChild(child.space);
  crt.camera = start;
  applyCamera(child.space);
  const fromZ = start.z;
  const finish = () => {
    prt.world.style.display = 'none';
    prt.world.style.opacity = '';
    activeId = child.space;
    mode = 'board';
    applyCamera(child.space);
    mountChildren(child.space);
    setTool('select');
    updateChrome();
    history.pushState({ level: nav.length }, '', frame.hash);
  };
  if (instant) {
    crt.camera = target;
    finish();
    return;
  }
  if (reduceMotion.matches) {
    fadeSwap(() => {
      crt.camera = target;
      finish();
    });
    return;
  }
  const begin = { ...crt.camera };
  animate(viaZoom ? Math.max(MOTION.settleMinMs, MOTION.pushInMs * 0.4) : MOTION.pushInMs, viaZoom ? MOTION.settle : MOTION.pushIn, (p) => {
    crt.camera = cameraBetween(begin, target, p);
    applyCamera(child.space);
    prt.camera = parentFromChild(crt.camera, hx, hy, mini);
    applyCamera(parentId);
    const q = zoomProgress(crt.camera.z, fromZ, target.z);
    prt.world.style.opacity = String(1 - ramp(MOTION.othersFade, q));
  }, finish);
}

function beginLeaveBoard() {
  const frame = nav[nav.length - 1];
  const crt = runtime(frame.child);
  const prt = runtime(frame.parent);
  unmountChildren(frame.child);
  prt.world.style.display = '';
  prt.world.style.opacity = '0';
  if (frame.reading) {
    focus = frame.reading.page;
    runtime(ROOT).camera = pageCamera(focus, frame.reading.scroll);
    applyCamera(ROOT);
  }
  const { el, hx, hy } = hostOf(frame);
  crt.mini = fitMini(frame.child, el);
  const mini = { ...crt.mini };
  prt.camera = parentFromChild(crt.camera, hx, hy, mini);
  applyCamera(frame.parent);
  return { frame, crt, prt, el, hx, hy, mini };
}

function finishLeaveBoard({ frame, prt, el }) {
  nav.pop();
  prt.world.style.opacity = '';
  activeId = frame.parent;
  mount(frame.child, el, prt.camera.z);
  if (frame.reading) {
    pageScroll = frame.reading.scroll;
    enterReading();
  } else {
    prt.camera = { ...frame.returnCamera };
    applyCamera(frame.parent);
    mode = 'board';
    mountChildren(frame.parent);
    setTool('select');
    updateChrome();
  }
}

function closeBoard() {
  const frame = nav[nav.length - 1];
  if (!frame || frame.type !== 'board' || mode !== 'board') return;
  mode = 'travel';
  clearSelection();
  const leave = beginLeaveBoard();
  const target = composeChild(frame.returnCamera, leave.hx, leave.hy, leave.mini);
  const begin = { ...leave.crt.camera };
  if (reduceMotion.matches) {
    fadeSwap(() => finishLeaveBoard(leave));
    return;
  }
  animate(MOTION.pullBackMs, MOTION.pullBack, (p) => {
    leave.crt.camera = cameraBetween(begin, target, p);
    applyCamera(frame.child);
    leave.prt.camera = parentFromChild(leave.crt.camera, leave.hx, leave.hy, leave.mini);
    applyCamera(frame.parent);
    const q = zoomProgress(leave.crt.camera.z, target.z, begin.z);
    leave.prt.world.style.opacity = String(1 - ramp(MOTION.othersFade, q));
  }, () => finishLeaveBoard(leave));
}

function recordClosed() {
  const level = nav.length;
  if (history.state && history.state.level === level) {
    ignoreNextPop = true;
    history.back();
  } else {
    const previous = nav[nav.length - 2];
    history.pushState({ level: level - 1 }, '', previous ? previous.hash : surfaceUrl());
  }
}

function requestBack() {
  if (mode === 'reading') {
    recordClosed();
    closePage();
  } else if (mode === 'board' && activeId !== ROOT) {
    recordClosed();
    closeBoard();
  }
}

listen(window, 'popstate', () => {
  if (ignoreNextPop) {
    ignoreNextPop = false;
    return;
  }
  const top = nav[nav.length - 1];
  const below = nav[nav.length - 2];
  const hash = location.hash;
  if (top && hash === (below ? below.hash : '')) {
    if (mode === 'reading') closePage();
    else if (mode === 'board' && activeId !== ROOT) closeBoard();
    return;
  }
  const i = pages.findIndex((page) => `#/${page.slug}` === hash);
  if (i >= 0 && !top && mode === 'board') openPage(i, { ...runtime(ROOT).camera });
});

function zoomAt(id, sx, sy, factor, maxZoom = BOARD.maxZoom) {
  const rt = runtime(id);
  const c = rt.camera;
  const z = clamp(c.z * factor, BOARD.minZoom, maxZoom);
  const k = z / c.z;
  rt.camera = { x: sx - (sx - c.x) * k, y: sy - (sy - c.y) * k, z };
}

function toWorld(id, sx, sy) {
  const c = runtime(id).camera;
  return { x: (sx - c.x) / c.z, y: (sy - c.y) / c.z };
}

function pageCardAt(sx, sy) {
  if (activeId !== ROOT) return -1;
  const p = toWorld(ROOT, sx, sy);
  for (let i = doc.cards.length - 1; i >= 0; i -= 1) {
    const r = cardRect(i);
    if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) return i;
  }
  return -1;
}

function boardItemAt(sx, sy) {
  const p = toWorld(activeId, sx, sy);
  const items = spaceData(activeId).items;
  for (let k = items.length - 1; k >= 0; k -= 1) {
    const item = items[k];
    if (item.type !== 'board') continue;
    if (p.x >= item.x && p.x <= item.x + item.w && p.y >= item.y && p.y <= item.y + item.h) return item;
  }
  return null;
}

function itemAt(sx, sy) {
  const p = toWorld(activeId, sx, sy);
  const items = spaceData(activeId).items;
  for (let k = items.length - 1; k >= 0; k -= 1) {
    const item = items[k];
    if (item.type === 'link' || item.type === 'ink' || item.type === 'section') continue;
    const r = itemRect(activeId, item);
    if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) return item;
  }
  return null;
}

function beginZoomGesture() {
  if (zoomGesture) return true;
  if (mode === 'reading') {
    mode = 'zoom';
    leaveReading();
    zoomGesture = { kind: 'page-out' };
    rootWorld.classList.add('is-moving');
    return true;
  }
  if (mode === 'board') {
    mode = 'zoom';
    zoomGesture = { kind: 'free', startCamera: { ...runtime(activeId).camera } };
    return true;
  }
  return false;
}

function updateZoomGesture(sx, sy, factor) {
  const g = zoomGesture;
  if (g.kind === 'page-out') {
    zoomAt(ROOT, sx, sy, factor, BOARD.maxPageZoom);
    renderFocus();
    return;
  }
  if (g.kind === 'board-out') {
    const crt = runtime(g.leave.frame.child);
    zoomAt(g.leave.frame.child, sx, sy, factor);
    applyCamera(g.leave.frame.child);
    g.leave.prt.camera = parentFromChild(crt.camera, g.leave.hx, g.leave.hy, g.leave.mini);
    applyCamera(g.leave.frame.parent);
    const q = zoomProgress(crt.camera.z, g.returnTarget.z, g.fitZ);
    g.leave.prt.world.style.opacity = String(1 - ramp(MOTION.othersFade, q));
    return;
  }
  const candidateBoard = factor > 1 ? boardItemAt(sx, sy) : null;
  let cap = BOARD.maxZoom;
  if (candidateBoard && runtime(candidateBoard.space).host) {
    const needed = (boardCamera(candidateBoard.space).z * MOTION.enterBoardAtFit) / runtime(candidateBoard.space).mini.m;
    cap = Math.max(cap, needed * 1.02);
  }
  zoomAt(activeId, sx, sy, factor, cap);
  applyCamera(activeId);
  if (activeId !== ROOT && factor < 1) {
    const fit = boardCamera(activeId);
    if (runtime(activeId).camera.z < fit.z * MOTION.leaveBoardBelowFit) {
      const frame = nav[nav.length - 1];
      const leave = beginLeaveBoard();
      g.kind = 'board-out';
      g.leave = leave;
      g.fitZ = fit.z;
      g.returnTarget = composeChild(frame.returnCamera, leave.hx, leave.hy, leave.mini);
      return;
    }
  }
  if (activeId === ROOT) {
    const page = pageCardAt(sx, sy);
    if (page >= 0) {
      const q = zoomProgress(runtime(ROOT).camera.z, g.startCamera.z, 1);
      setOthers(1 - ramp(MOTION.candidateFade, q), 1);
      if (runtime(ROOT).camera.z >= MOTION.enterAtZoom) enterPageFromZoom(page);
      return;
    }
    setOthers(1);
  }
  const boardItem = boardItemAt(sx, sy);
  if (boardItem && factor > 1) {
    const crt = runtime(boardItem.space);
    const fit = boardCamera(boardItem.space);
    if (crt.host && runtime(activeId).camera.z * crt.mini.m >= fit.z * MOTION.enterBoardAtFit) {
      const start = g.startCamera;
      clearTimeout(g.idle);
      zoomGesture = null;
      mode = 'board';
      openBoard({ space: boardItem.space, item: boardItem }, { returnCamera: start, viaZoom: true });
    }
  }
}

function enterPageFromZoom(i) {
  const start = zoomGesture.startCamera;
  clearTimeout(zoomGesture.idle);
  zoomGesture = null;
  nav.push({ type: 'page', page: i, returnCamera: start, hash: navHash(`#/${pages[i].slug}`) });
  focus = i;
  pageScroll = 0;
  mode = 'travel';
  markOpen(i, true);
  buildOutline(i);
  clearSelection();
  const remaining = 1 - runtime(ROOT).camera.z;
  travelRoot(pageCamera(i, 0), Math.max(MOTION.settleMinMs, MOTION.pushInMs * remaining), MOTION.settle, { unroll: true }, () => {
    enterReading();
    history.pushState({ level: nav.length }, '', navHash(`#/${pages[i].slug}`));
  });
}

function endZoomGesture() {
  const g = zoomGesture;
  if (!g) return;
  clearTimeout(g.idle);
  zoomGesture = null;
  if (g.kind === 'free') {
    mode = 'board';
    if (activeId === ROOT) returnOthers();
    return;
  }
  if (g.kind === 'page-out') {
    const q = focusProgress(runtime(ROOT).camera.z);
    mode = 'travel';
    if (q >= MOTION.returnAtProgress) {
      travelRoot(pageCamera(focus, pageScroll), Math.max(MOTION.settleMinMs, MOTION.pullBackMs * (1 - q)), MOTION.settle, {}, enterReading);
    } else {
      const frame = nav[nav.length - 1];
      travelRoot(frame.returnCamera || rootStartCamera(), Math.max(MOTION.settleMinMs, MOTION.pullBackMs * q), MOTION.settle, {}, () => {
        nav.pop();
        landOnRoot();
        recordClosedAfterGesture();
      });
    }
    return;
  }
  if (g.kind === 'board-out') {
    const { leave } = g;
    const crt = leave.crt;
    const q = zoomProgress(crt.camera.z, g.returnTarget.z, g.fitZ);
    const begin = { ...crt.camera };
    mode = 'travel';
    if (crt.camera.z >= g.fitZ * MOTION.leaveBoardCommitFit) {
      const fit = boardCamera(leave.frame.child);
      animate(MOTION.settleMinMs, MOTION.settle, (p) => {
        crt.camera = cameraBetween(begin, fit, p);
        applyCamera(leave.frame.child);
        leave.prt.camera = parentFromChild(crt.camera, leave.hx, leave.hy, leave.mini);
        applyCamera(leave.frame.parent);
        leave.prt.world.style.opacity = String(1 - p);
      }, () => {
        leave.prt.world.style.display = 'none';
        leave.prt.world.style.opacity = '';
        mode = 'board';
        mountChildren(leave.frame.child);
        updateChrome();
      });
    } else {
      animate(Math.max(MOTION.settleMinMs, MOTION.pullBackMs * q), MOTION.settle, (p) => {
        crt.camera = cameraBetween(begin, g.returnTarget, p);
        applyCamera(leave.frame.child);
        leave.prt.camera = parentFromChild(crt.camera, leave.hx, leave.hy, leave.mini);
        applyCamera(leave.frame.parent);
        leave.prt.world.style.opacity = String(1 - ramp(MOTION.othersFade, zoomProgress(crt.camera.z, g.returnTarget.z, g.fitZ)));
      }, () => {
        finishLeaveBoard(leave);
        recordClosedAfterGesture();
      });
    }
  }
}

function recordClosedAfterGesture() {
  if (history.state && history.state.level === nav.length + 1) {
    ignoreNextPop = true;
    history.back();
  } else {
    const previous = nav[nav.length - 1];
    history.pushState({ level: nav.length }, '', previous ? previous.hash : surfaceUrl());
  }
}

function armZoomIdle() {
  clearTimeout(zoomGesture.idle);
  zoomGesture.idle = setTimeout(endZoomGesture, MOTION.scrubIdleMs);
}

listen(window, 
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
    const rt = runtime(activeId);
    rt.camera = { ...rt.camera, x: rt.camera.x - event.deltaX * unit, y: rt.camera.y - event.deltaY * unit };
    applyCamera(activeId);
  },
  { passive: false },
);

function isSelected(spaceId, id) {
  return Boolean(selection && selection.space === spaceId && selection.ids.includes(id));
}

function isMarkSelected(page, id) {
  return Boolean(selection && selection.page === page && selection.ids.includes(id));
}

function selectedItems() {
  if (!selection || selection.space === undefined || !doc.spaces[selection.space]) return [];
  return selection.ids.map((id) => findItem(selection.space, id)).filter(Boolean);
}

function selectedCards() {
  if (!selection || selection.space !== ROOT) return [];
  return selection.ids.filter((id) => id.startsWith('card:')).map((id) => Number(id.slice(5)));
}

function selectedColourables() {
  if (!selection) return [];
  if (selection.page !== undefined) {
    const marks = pageMarks(selection.page);
    return [...marks.ink, ...marks.stickies].filter((k) => selection.ids.includes(k.id));
  }
  return selectedItems().filter((item) => COLOURED.has(item.type));
}

function swatchTarget() {
  const picked = mode === 'reading' ? selectedColourables() : [];
  if (picked.length) return { colour: picked[0].color, apply: (key) => recolourSelection(key) };
  if (toolColours[tool]) return { colour: toolColours[tool], apply: (key) => { toolColours[tool] = key; } };
  return null;
}

function recolourSelection(key) {
  const picked = selectedColourables();
  if (!picked.length) return;
  for (const item of picked) item.color = key;
  if (selection.page !== undefined) renderPageMarks(selection.page);
  else for (const item of picked) renderItem(selection.space, item);
  commit();
}

function buildToolbar(set) {
  const target = vivid ? swatchTarget() : null;
  const signature = set.map((t) => t.tool).join(',') + `|${shapeKind}|${connectorStyle}|${tool}|${target ? target.colour : '-'}|${stickerKind}|${vivid}`;
  if (toolbar.dataset.signature === signature) return;
  toolbar.dataset.signature = signature;
  toolbar.replaceChildren();
  toolbar.setAttribute('aria-label', set === PAGE_TOOLS ? 'Page tools' : 'Board tools');
  for (const entry of set) {
    const button = element('button');
    button.type = 'button';
    button.dataset.tool = entry.tool;
    const key = entry.key.toUpperCase();
    button.setAttribute('aria-label', `${entry.label} (${key})`);
    button.title = `${entry.label} (${key})`;
    const iconName = entry.tool === 'shape' ? `shape-${shapeKind}` : entry.tool === 'connector' ? `connector-${connectorStyle}` : entry.tool;
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[iconName]}</svg>`;
    if (!entry.action) button.setAttribute('aria-pressed', String(entry.tool === tool));
    toolbar.append(button);
  }
  if (tool === 'sticker' && set === SPACE_TOOLS) {
    const tray = element('div', 'swatches stickers');
    tray.setAttribute('role', 'group');
    tray.setAttribute('aria-label', 'Stickers');
    for (const [kind, sticker] of Object.entries(STICKERS)) {
      const pick = element('button', 'sticker-pick');
      pick.type = 'button';
      pick.dataset.sticker = kind;
      pick.setAttribute('aria-label', sticker.label);
      pick.title = sticker.label;
      pick.setAttribute('aria-pressed', String(kind === stickerKind));
      pick.innerHTML = sticker.path ? `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="${sticker.path}"/></svg>` : `<span>${sticker.text}</span>`;
      tray.append(pick);
    }
    toolbar.append(tray);
  }
  if (!target) return;
  const swatches = element('div', 'swatches');
  swatches.setAttribute('role', 'group');
  swatches.setAttribute('aria-label', 'Colour');
  for (const key of PALETTE) {
    const swatch = element('button', 'swatch');
    swatch.type = 'button';
    swatch.dataset.colour = key;
    swatch.style.setProperty('--c', colourValue(key));
    swatch.setAttribute('aria-label', PALETTE_NAMES[key]);
    swatch.title = PALETTE_NAMES[key];
    swatch.setAttribute('aria-pressed', String(key === target.colour));
    swatches.append(swatch);
  }
  toolbar.append(swatches);
}

function currentTools() {
  if (mode === 'reading') return PAGE_TOOLS;
  return activeId === ROOT ? ROOT_TOOLS : SPACE_TOOLS;
}

function setTool(next) {
  if (viewOnly && next !== 'select') return;
  const set = currentTools();
  const entry = set.find((t) => t.tool === next);
  if (!entry) return;
  if (entry.action) {
    if (next === 'board' && mode === 'reading') addBoardBlock();
    if (next === 'image' && mode === 'board') imagePicker.click();
    if (next === 'page' && mode === 'board' && activeId === ROOT) createPage();
    return;
  }
  if (next === tool && next === 'shape') shapeKind = SHAPE_KINDS[(SHAPE_KINDS.indexOf(shapeKind) + 1) % SHAPE_KINDS.length];
  if (next === tool && next === 'connector') connectorStyle = CONNECTOR_STYLES[(CONNECTOR_STYLES.indexOf(connectorStyle) + 1) % CONNECTOR_STYLES.length];
  tool = next;
  // Words can be written with Select; the pen, highlighter and stickies draw over them instead.
  if (mode === 'reading' && focus >= 0) setWritable(focus, next === 'select');
  for (const name of ['select', 'sticky', 'shape', 'connector', 'text', 'section', 'pen', 'marker', 'board', 'sticker']) root.classList.remove(`tool-${name}`);
  root.classList.add(`tool-${next}`);
  buildToolbar(set);
}

toolbar.addEventListener('click', (event) => {
  const pick = event.target.closest('.sticker-pick');
  if (pick) {
    stickerKind = pick.dataset.sticker;
    buildToolbar(currentTools());
    return;
  }
  const swatch = event.target.closest('.swatch');
  if (swatch) {
    const target = swatchTarget();
    if (target) target.apply(swatch.dataset.colour);
    buildToolbar(currentTools());
    return;
  }
  const button = event.target.closest('button[data-tool]');
  if (button) setTool(button.dataset.tool);
});

function loadMode() {
  try {
    return localStorage.getItem(MODE_KEY) !== 'focus';
  } catch {
    return true;
  }
}

function applyMode() {
  root.classList.toggle('is-vivid', vivid);
  modeSwitch.setAttribute('aria-checked', String(!vivid));
  modeSwitch.title = vivid ? 'Focus: black and white' : 'Focus is on: colour is hidden';
  try {
    localStorage.setItem(MODE_KEY, vivid ? 'vivid' : 'focus');
  } catch {
    // Without storage the mode simply resets on the next visit.
  }
  if (layout) buildToolbar(currentTools());
}

modeSwitch.addEventListener('click', () => {
  vivid = !vivid;
  applyMode();
});

function renderSelection(sel) {
  if (!sel) return;
  if (sel.page !== undefined) {
    renderPageMarks(sel.page);
    return;
  }
  if (!doc.spaces[sel.space]) return;
  for (const id of sel.ids) {
    if (id.startsWith('card:')) {
      const i = Number(id.slice(5));
      cardEls[i]?.classList.toggle('is-selected', isSelected(sel.space, id));
      continue;
    }
    const item = findItem(sel.space, id);
    if (item) renderItem(sel.space, item);
  }
  renderHandle(sel.space);
}

function clearSelection() {
  if (!selection) return;
  const previous = selection;
  selection = null;
  renderSelection(previous);
  buildToolbar(currentTools());
  buildSelectionBar();
}

function select(spaceId, ids, { add = false } = {}) {
  const list = Array.isArray(ids) ? ids : [ids];
  const previous = selection;
  let next = list;
  if (add && previous && previous.space === spaceId) {
    next = [...previous.ids];
    for (const id of list) {
      const at = next.indexOf(id);
      if (at >= 0) next.splice(at, 1);
      else next.push(id);
    }
  }
  selection = next.length ? { space: spaceId, ids: next } : null;
  renderSelection(previous);
  renderSelection(selection);
  buildToolbar(currentTools());
  buildSelectionBar();
}

function deleteSpace(id) {
  const space = doc.spaces[id];
  if (!space) return;
  for (const item of space.items) if (item.type === 'board') deleteSpace(item.space);
  const rt = spaces.get(id);
  if (rt) rt.world.remove();
  spaces.delete(id);
  delete doc.spaces[id];
}

function deleteItems(spaceId, ids) {
  const space = spaceData(spaceId);
  const gone = new Set(ids.filter((id) => !id.startsWith('card:')));
  if (!gone.size) return;
  for (const item of space.items) if (gone.has(item.id) && item.type === 'board') deleteSpace(item.space);
  const attached = (end) => end && gone.has(end.item);
  space.items = space.items.filter((it) => !gone.has(it.id) && !(it.type === 'link' && (attached(it.from) || attached(it.to))));
  renderSpace(spaceId);
  renderHandle(spaceId);
  commit();
  updateChrome();
}

function deleteItem(spaceId, id) {
  deleteItems(spaceId, [id]);
}

function deleteSelection() {
  if (!selection) return;
  const previous = selection;
  selection = null;
  buildToolbar(currentTools());
  if (previous.page !== undefined) {
    deletePageMarks(previous.page, previous.ids);
    return;
  }
  const cards = previous.space === ROOT ? previous.ids.filter((id) => id.startsWith('card:')).map((id) => Number(id.slice(5))) : [];
  deleteItems(previous.space, previous.ids);
  if (cards.length) deletePages(cards);
  renderSelection(previous);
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

function editItem(spaceId, item) {
  const p = runtime(spaceId).els.get(item.id);
  if (!p) return;
  clearSelection();
  const field = { section: 'label', text: 'text', sticky: 'text', shape: 'text', board: 'title', link: 'label' }[item.type];
  const node = item.type === 'section' ? p.el.querySelector('.frame-label')
    : item.type === 'sticky' || item.type === 'shape' ? p.el.firstChild
      : item.type === 'board' ? p.el.querySelector(':scope > .board-label')
        : item.type === 'link' ? p.label : p.el;
  if (!field || !node) return;
  editText(node, (text) => {
    if (!findItem(spaceId, item.id)) return;
    if (item.type === 'text' && !text) {
      deleteItem(spaceId, item.id);
      return;
    }
    item[field] = text;
    if (item.type === 'board') doc.spaces[item.space].title = text;
    renderItem(spaceId, item);
    if (item.type === 'text' || item.type === 'link') rerenderLinks(spaceId);
    commit();
    updateChrome();
  });
}

viewport.addEventListener('dblclick', (event) => {
  if (mode !== 'board' || tool !== 'select' || viewOnly) return;
  const node = event.target.closest('[data-item]');
  if (!node || node.dataset.space !== activeId) return;
  const item = findItem(activeId, node.dataset.item);
  if (item && item.type !== 'ink') editItem(activeId, item);
});

function membersOf(spaceId, section) {
  const inside = (r) => {
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    return cx >= section.x && cx <= section.x + section.w && cy >= section.y && cy <= section.y + section.h;
  };
  const items = spaceData(spaceId).items.filter((it) => it !== section && it.type !== 'link' && it.type !== 'section' && inside(itemRect(spaceId, it)));
  const cards = spaceId === ROOT ? doc.cards.map((c, i) => (inside(cardRect(i)) ? i : -1)).filter((i) => i >= 0) : [];
  return {
    items: items.map((it) => [it, it.points ? it.points.map((p) => [...p]) : { x: it.x, y: it.y }]),
    cards: cards.map((i) => [i, { ...doc.cards[i] }]),
  };
}

function moveItem(item, origin, dx, dy) {
  if (item.points) item.points = origin.map(([x, y]) => [x + dx, y + dy]);
  else {
    item.x = origin.x + dx;
    item.y = origin.y + dy;
  }
}

function preview(id, children) {
  const rt = runtime(activeId);
  let g = rt.els.get(id)?.group;
  if (!g) {
    g = svgElement('g', { class: 'preview' });
    rt.marks.append(g);
    rt.els.set(id, { group: g });
  }
  g.replaceChildren(...children);
}

function clearPreview(id) {
  const rt = runtime(activeId);
  rt.els.get(id)?.group?.remove();
  rt.els.delete(id);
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

function endAt(sx, sy, exclude) {
  const page = pageCardAt(sx, sy);
  if (page >= 0 && !(exclude && exclude.card === page)) return { card: page };
  const item = itemAt(sx, sy);
  if (item && !(exclude && exclude.item === item.id)) return { item: item.id };
  const p = toWorld(activeId, sx, sy);
  return { x: p.x, y: p.y };
}

function addItem(item) {
  spaceData(activeId).items.push(item);
  renderItem(activeId, item);
  commit();
  updateChrome();
  return item;
}

function createBoardItem(x, y, w, h) {
  const space = newId('b');
  doc.spaces[space] = { id: space, title: '', items: [] };
  const item = addItem({ id: newId('i'), type: 'board', x, y, w, h, space, title: '' });
  mount(space, runtime(activeId).els.get(item.id).el.querySelector(':scope > .thumb'), runtime(activeId).camera.z);
  return item;
}

// Capturing only once a drag starts keeps double-clicks aimed at what was clicked.
function capture(g) {
  try {
    g.captureOn.setPointerCapture(g.pointerId);
  } catch {
    // The pointer may already be gone when a drag starts on its last move.
  }
}

// A finger draws when a drawing tool is chosen; with Select it moves the board, and two fingers pinch.
let drawingPointer = null;
const fingerDraws = (event) => event.pointerType === 'touch' && tool !== 'select' && !viewOnly;
const ownPointer = (event) => event.pointerType !== 'touch' || event.pointerId === drawingPointer;

function onPointerDown(event) {
  if ((event.pointerType === 'touch' && !fingerDraws(event)) || (event.button !== 0 && event.button !== 1)) return;
  if (event.pointerType === 'touch') drawingPointer = event.pointerId;
  if (mode === 'reading') {
    onPagePointerDown(event);
    return;
  }
  if (mode !== 'board') return;
  if (event.target.closest('.toolbar')) return;
  if (event.target === boardTitle && boardTitle.isContentEditable) return;
  if (event.target.closest('[contenteditable="true"]')) return;
  if (isEditing()) document.activeElement.blur();
  const start = { x: event.clientX, y: event.clientY };
  const at = toWorld(activeId, start.x, start.y);
  const cardEl = activeId === ROOT ? event.target.closest('.card') : null;
  const node = event.target.closest('[data-item]');
  const item = node && node.dataset.space === activeId ? findItem(activeId, node.dataset.item) : null;

  if (viewOnly) {
    const boardEl = event.target.closest('.board-card');
    const boardItem = boardEl && boardEl.dataset.space === activeId ? findItem(activeId, boardEl.dataset.item) : null;
    gesture = {
      type: 'view',
      start,
      origin: { ...runtime(activeId).camera },
      card: cardEl ? Number(cardEl.dataset.index) : -1,
      board: event.target.closest('.thumb') ? boardItem : null,
      moved: false,
      pointerId: event.pointerId,
      captureOn: viewport,
    };
    event.preventDefault();
    return;
  }
  const handle = event.target.closest('.resize-handle');
  const dot = event.target.closest('.connect-dot');
  const linkHandle = event.target.closest('.link-handle');
  if (spaceHeld || event.button === 1) {
    gesture = { type: 'pan', start, origin: { ...runtime(activeId).camera }, moved: false };
  } else if (tool === 'select' && dot) {
    const from = JSON.parse(dot.parentElement.dataset.target);
    hoverTarget = null;
    renderDots();
    gesture = { type: 'connector', from, start, moved: false };
  } else if (tool === 'select' && linkHandle) {
    const link = findItem(activeId, linkHandle.parentElement.dataset.link);
    if (!link) return;
    const end = linkHandle.dataset.end;
    gesture = { type: 'reconnect', link, end, other: link[end === 'from' ? 'to' : 'from'], start, moved: false };
  } else if (tool === 'select') {
    if (handle) {
      const target = findItem(activeId, handle.dataset.handleFor);
      if (!target) return;
      gesture = { type: 'resize', item: target, start, origin: { w: target.w, h: target.h, size: target.size }, moved: false };
    } else if (cardEl || item) {
      const id = cardEl ? `card:${cardEl.dataset.index}` : item.id;
      if (event.shiftKey) {
        select(activeId, id, { add: true });
        return;
      }
      if (!isSelected(activeId, id)) select(activeId, id);
      if (item && item.type === 'link') return;
      gesture = {
        type: 'group',
        start,
        entries: groupEntries(),
        card: cardEl ? Number(cardEl.dataset.index) : -1,
        item,
        onThumb: Boolean(event.target.closest('.thumb')),
        moved: false,
      };
    } else {
      gesture = { type: 'marquee', start, from: at, additive: event.shiftKey, moved: false };
      if (!event.shiftKey) clearSelection();
    }
  } else if (tool === 'connector') {
    gesture = { type: 'connector', from: endAt(start.x, start.y), start, moved: false };
  } else if (tool === 'pen' || tool === 'marker') {
    gesture = { type: 'ink', kind: tool, points: [[at.x, at.y]], start, moved: false };
  } else if (tool === 'sticky' || tool === 'text' || tool === 'sticker') {
    gesture = { type: 'place', at, start, moved: false };
  } else if (tool === 'shape' || tool === 'section' || tool === 'board') {
    gesture = { type: 'draw', from: at, start, moved: false };
  }
  if (gesture) {
    event.preventDefault();
    gesture.pointerId = event.pointerId;
    gesture.captureOn = viewport;
    cardEls.forEach((_, j) => setHover(j, false));
  }
}

function onPointerMove(event) {
  if (mode === 'reading') {
    onPagePointerMove(event);
    return;
  }
  if (!gesture || !ownPointer(event)) return;
  const dx = event.clientX - gesture.start.x;
  const dy = event.clientY - gesture.start.y;
  if (!gesture.moved && Math.hypot(dx, dy) < MOTION.dragThresholdPx) return;
  if (!gesture.moved) capture(gesture);
  gesture.moved = true;
  const rt = runtime(activeId);
  const wx = dx / rt.camera.z;
  const wy = dy / rt.camera.z;
  const at = toWorld(activeId, event.clientX, event.clientY);

  if (gesture.type === 'pan' || gesture.type === 'view') {
    viewport.classList.add('is-panning');
    rt.camera = { ...rt.camera, x: gesture.origin.x + dx, y: gesture.origin.y + dy };
    applyCamera(activeId);
  } else if (gesture.type === 'group') {
    for (const entry of gesture.entries) {
      if (entry.card !== undefined) {
        cardEls[entry.card].classList.add('is-dragging');
        doc.cards[entry.card] = { x: entry.origin.x + wx, y: entry.origin.y + wy };
        placeCard(entry.card);
      } else {
        moveItem(entry.item, entry.origin, wx, wy);
        renderItem(activeId, entry.item);
      }
    }
    rerenderLinks(activeId);
    renderHandle(activeId);
  } else if (gesture.type === 'resize') {
    resizeItem(gesture, wx, wy, event.shiftKey);
  } else if (gesture.type === 'marquee') {
    const x = Math.min(gesture.from.x, at.x);
    const y = Math.min(gesture.from.y, at.y);
    preview('preview-marquee', [svgElement('rect', { x, y, width: Math.abs(at.x - gesture.from.x), height: Math.abs(at.y - gesture.from.y), class: 'marquee' })]);
  } else if (gesture.type === 'reconnect') {
    const target = endAt(event.clientX, event.clientY, gesture.other);
    gesture.link[gesture.end] = target;
    setConnectHighlight(target.x === undefined ? target : null);
    renderItem(activeId, gesture.link);
    renderHandle(activeId);
  } else if (gesture.type === 'connector') {
    const to = endAt(event.clientX, event.clientY, gesture.from);
    setConnectHighlight(to.x === undefined ? to : null);
    const g = linkGeometry(activeId, { from: gesture.from, to, style: connectorStyle });
    preview('preview-link', [svgElement('path', { d: g.line }), svgElement('path', { d: g.head })]);
  } else if (gesture.type === 'ink') {
    const last = gesture.points[gesture.points.length - 1];
    if (Math.hypot(at.x - last[0], at.y - last[1]) * rt.camera.z >= BOARD.inkMinStepPx) gesture.points.push([at.x, at.y]);
    preview('preview-ink', [svgElement('path', { d: inkPath(gesture.points), class: gesture.kind === 'marker' ? 'stroke is-marker' : 'stroke' })]);
  } else if (gesture.type === 'draw') {
    const x = Math.min(gesture.from.x, at.x);
    const y = Math.min(gesture.from.y, at.y);
    const w = Math.abs(at.x - gesture.from.x);
    const h = Math.abs(at.y - gesture.from.y);
    const d = tool === 'shape' ? shapePath({ shape: shapeKind, x, y, w, h }) : shapePath({ shape: 'rect', x, y, w, h });
    preview('preview-draw', [svgElement('path', { d, class: 'draft' })]);
  }
}

function onPointerUp(event) {
  if (event.pointerId === drawingPointer) setTimeout(() => (drawingPointer = null));
  if (mode === 'reading') {
    onPagePointerUp(event);
    return;
  }
  if (!gesture || !ownPointer(event)) return;
  const g = gesture;
  gesture = null;
  viewport.classList.remove('is-panning');
  const rt = runtime(activeId);
  const at = toWorld(activeId, event.clientX, event.clientY);
  const W = layout.W;
  const big = (w, h) => Math.min(w, h) * rt.camera.z >= BOARD.minDrawPx;

  if (g.type === 'view') {
    if (!g.moved && g.card >= 0) requestOpenPage(g.card);
    else if (!g.moved && g.board) requestOpenBoard(g.board);
  } else if (g.type === 'group') {
    cardEls.forEach((card) => card.classList.remove('is-dragging'));
    if (g.moved) {
      commit();
      for (const entry of g.entries) if (entry.item && entry.item.type === 'board') refreshThumb(entry.item.space);
    } else if (g.card >= 0) {
      requestOpenPage(g.card);
    } else if (g.item && g.item.type === 'board' && g.onThumb) {
      requestOpenBoard(g.item);
    }
  } else if (g.type === 'resize') {
    if (g.moved) commit();
  } else if (g.type === 'reconnect') {
    setConnectHighlight(null);
    if (g.moved) commit();
  } else if (g.type === 'marquee') {
    clearPreview('preview-marquee');
    if (g.moved) {
      const box = { x: Math.min(g.from.x, at.x), y: Math.min(g.from.y, at.y), w: Math.abs(at.x - g.from.x), h: Math.abs(at.y - g.from.y) };
      select(activeId, idsInBox(box), { add: g.additive });
    }
  } else if (g.type === 'connector') {
    clearPreview('preview-link');
    setConnectHighlight(null);
    const to = endAt(event.clientX, event.clientY, g.from);
    const a = endCenter(activeId, g.from);
    const b = endCenter(activeId, to);
    if (Math.hypot(b.x - a.x, b.y - a.y) * rt.camera.z >= BOARD.minDrawPx) {
      addItem({ id: newId('l'), type: 'link', style: connectorStyle, from: g.from, to, label: '' });
      setTool('select');
    }
  } else if (g.type === 'ink') {
    clearPreview('preview-ink');
    const points = simplify(g.points, BOARD.inkSimplifyPx / rt.camera.z).map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
    if (points.length >= 2) addItem({ id: newId('k'), type: 'ink', kind: g.kind, points, color: toolColours[g.kind] });
  } else if (g.type === 'place') {
    let item;
    if (tool === 'sticker') {
      const size = W * BOARD.stickerSize;
      const tilt = Math.round((Math.random() * 2 - 1) * BOARD.stickerTilt);
      addItem({ id: newId('m'), type: 'sticker', kind: stickerKind, x: g.at.x - size / 2, y: g.at.y - size / 2, size, tilt, color: toolColours.sticker });
      return;
    }
    if (tool === 'sticky') {
      const size = W * BOARD.stickySize;
      item = addItem({ id: newId('s'), type: 'sticky', x: g.at.x - size / 2, y: g.at.y - size / 2, size, text: '', color: toolColours.sticky });
    } else {
      item = addItem({ id: newId('t'), type: 'text', x: g.at.x, y: g.at.y, text: '' });
    }
    setTool('select');
    editItem(activeId, item);
  } else if (g.type === 'draw') {
    clearPreview('preview-draw');
    let x = Math.min(g.from.x, at.x);
    let y = Math.min(g.from.y, at.y);
    let w = Math.abs(at.x - g.from.x);
    let h = Math.abs(at.y - g.from.y);
    if (!big(w, h)) {
      const size = tool === 'board' ? BOARD.boardSize : tool === 'shape' ? BOARD.shapeSize : [1.2, 0.8];
      w = W * size[0];
      h = W * size[1];
      x = g.from.x - w / 2;
      y = g.from.y - h / 2;
    }
    let item;
    if (tool === 'shape') item = addItem({ id: newId('r'), type: 'shape', shape: shapeKind, x, y, w, h, text: '', color: toolColours.shape });
    else if (tool === 'section') item = addItem({ id: newId('f'), type: 'section', x, y, w, h, label: '', color: toolColours.section });
    else item = createBoardItem(x, y, w, h);
    setTool('select');
    if (item.type !== 'shape') editItem(activeId, item);
  }
}

function groupEntries() {
  const entries = [];
  const seenItems = new Set();
  const seenCards = new Set();
  const addEntry = (it) => {
    if (seenItems.has(it.id) || it.type === 'link') return;
    seenItems.add(it.id);
    entries.push({ item: it, origin: it.points ? it.points.map((p) => [...p]) : { x: it.x, y: it.y } });
  };
  const addCard = (i) => {
    if (seenCards.has(i)) return;
    seenCards.add(i);
    entries.push({ card: i, origin: { ...doc.cards[i] } });
  };
  for (const id of selection ? selection.ids : []) {
    if (id.startsWith('card:')) {
      addCard(Number(id.slice(5)));
      continue;
    }
    const it = findItem(activeId, id);
    if (!it) continue;
    addEntry(it);
    if (it.type === 'section') {
      const members = membersOf(activeId, it);
      for (const [member] of members.items) addEntry(member);
      for (const [i] of members.cards) addCard(i);
    }
  }
  return entries;
}

function idsInBox(box) {
  const overlaps = (r) => r.x < box.x + box.w && r.x + r.w > box.x && r.y < box.y + box.h && r.y + r.h > box.y;
  const contains = (r) => r.x >= box.x && r.y >= box.y && r.x + r.w <= box.x + box.w && r.y + r.h <= box.y + box.h;
  const ids = spaceData(activeId).items
    .filter((it) => it.type !== 'link' && (it.type === 'section' ? contains(itemRect(activeId, it)) : overlaps(itemRect(activeId, it))))
    .map((it) => it.id);
  if (activeId === ROOT) doc.cards.forEach((_, i) => overlaps(cardRect(i)) && ids.push(`card:${i}`));
  return ids;
}

function resizeItem(g, wx, wy, keepRatio) {
  const item = g.item;
  const min = BOARD.minItemPx / runtime(activeId).camera.z;
  if (item.type === 'sticky' || item.type === 'sticker') {
    item.size = Math.max(min, g.origin.size + Math.max(wx, wy));
  } else {
    let w = Math.max(min, g.origin.w + wx);
    let h = Math.max(min, g.origin.h + wy);
    if (keepRatio !== (item.type === 'image')) {
      const scale = Math.max(w / g.origin.w, h / g.origin.h);
      w = g.origin.w * scale;
      h = g.origin.h * scale;
    }
    item.w = w;
    item.h = h;
  }
  renderItem(activeId, item);
  if (item.type === 'board') refreshThumb(item.space);
  rerenderLinks(activeId);
  renderHandle(activeId);
}

function renderLinkHandles(spaceId) {
  const rt = spaces.get(spaceId);
  if (!rt) return;
  const items = selection && selection.space === spaceId ? selectedItems() : [];
  const link = items.length === 1 && selection.ids.length === 1 && items[0].type === 'link' ? items[0] : null;
  if (!link || spaceId !== activeId) {
    rt.linkHandles?.remove();
    rt.linkHandles = null;
    return;
  }
  if (!rt.linkHandles) {
    rt.linkHandles = element('div', 'link-handles');
    for (const end of ['from', 'to']) {
      const handle = element('div', 'link-handle');
      handle.dataset.end = end;
      rt.linkHandles.append(handle);
    }
    rt.world.append(rt.linkHandles);
  }
  rt.linkHandles.dataset.link = link.id;
  const g = linkGeometry(spaceId, link);
  rt.linkHandles.children[0].style.transform = `translate(${g.p1.x}px, ${g.p1.y}px)`;
  rt.linkHandles.children[1].style.transform = `translate(${g.p2.x}px, ${g.p2.y}px)`;
}

function renderHandle(spaceId) {
  renderLinkHandles(spaceId);
  if (spaceId === activeId) positionSelectionBar();
  const rt = spaces.get(spaceId);
  if (!rt) return;
  const items = selection && selection.space === spaceId ? selectedItems() : [];
  const target = items.length === 1 && selection.ids.length === 1 && RESIZABLE.has(items[0].type) ? items[0] : null;
  if (!target || spaceId !== activeId) {
    rt.handle?.remove();
    rt.handle = null;
    return;
  }
  if (!rt.handle) {
    rt.handle = element('div', 'resize-handle');
    rt.handle.setAttribute('aria-hidden', 'true');
    rt.world.append(rt.handle);
  }
  rt.handle.dataset.handleFor = target.id;
  const w = target.type === 'sticky' || target.type === 'sticker' ? target.size : target.w;
  const h = target.type === 'sticky' || target.type === 'sticker' ? target.size : target.h;
  rt.handle.style.transform = `translate(${target.x + w}px, ${target.y + h}px)`;
}

function selectionRect() {
  if (!selection || selection.space !== activeId) return null;
  const rects = [];
  for (const id of selection.ids) {
    if (id.startsWith('card:')) {
      rects.push(cardRect(Number(id.slice(5))));
      continue;
    }
    const item = findItem(activeId, id);
    if (!item) continue;
    if (item.type === 'link') {
      const g = linkGeometry(activeId, item);
      rects.push({ x: Math.min(g.p1.x, g.p2.x), y: Math.min(g.p1.y, g.p2.y), w: Math.abs(g.p2.x - g.p1.x), h: Math.abs(g.p2.y - g.p1.y) });
    } else {
      rects.push(itemRect(activeId, item));
    }
  }
  if (!rects.length) return null;
  const minX = Math.min(...rects.map((r) => r.x));
  const minY = Math.min(...rects.map((r) => r.y));
  const maxX = Math.max(...rects.map((r) => r.x + r.w));
  const maxY = Math.max(...rects.map((r) => r.y + r.h));
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

function barButton(action, icon, label, pressed) {
  const button = element('button');
  button.type = 'button';
  button.dataset.action = action;
  button.setAttribute('aria-label', label);
  button.title = label;
  button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[icon]}</svg>`;
  if (pressed !== undefined) button.setAttribute('aria-pressed', String(pressed));
  return button;
}

function barGroup(...buttons) {
  const group = element('div', 'bar-group');
  group.append(...buttons);
  return group;
}

function buildSelectionBar() {
  const items = mode === 'board' && !viewOnly && selection && selection.space === activeId ? selectedItems() : [];
  const cards = mode === 'board' ? selectedCards() : [];
  if (!items.length && !cards.length) {
    selectionBar.hidden = true;
    selectionBar.dataset.signature = '';
    return;
  }
  const shapes = items.filter((it) => it.type === 'shape');
  const links = items.filter((it) => it.type === 'link');
  const texts = items.filter((it) => it.type === 'text');
  const colourables = items.filter((it) => COLOURED.has(it.type));
  const movable = items.filter((it) => it.type !== 'link').length + cards.length;
  const same = (list, key, value) => list.length > 0 && list.every((it) => (it[key] || '') === value);
  const signature = JSON.stringify([selection.ids, shapes.map((it) => it.shape), links.map((it) => [it.style, it.heads]), texts.map((it) => it.fs), colourables.map((it) => it.color), vivid]);
  if (selectionBar.dataset.signature === signature && !selectionBar.hidden) {
    positionSelectionBar();
    return;
  }
  selectionBar.dataset.signature = signature;
  selectionBar.replaceChildren();
  const names = { rect: 'Rectangle', rounded: 'Rounded rectangle', ellipse: 'Ellipse', diamond: 'Diamond', triangle: 'Triangle', slant: 'Slanted' };
  if (shapes.length) selectionBar.append(barGroup(...SHAPE_KINDS.map((kind) => barButton(`shape:${kind}`, `shape-${kind}`, names[kind], same(shapes, 'shape', kind)))));
  if (links.length) {
    const styleNames = { elbow: 'Elbow line', curve: 'Curved line', straight: 'Straight line' };
    const headNames = { end: 'Arrow at the end', both: 'Arrows at both ends', none: 'No arrows' };
    selectionBar.append(barGroup(...CONNECTOR_STYLES.map((style) => barButton(`style:${style}`, `connector-${style}`, styleNames[style], links.every((it) => (it.style || 'straight') === style)))));
    selectionBar.append(barGroup(...HEAD_KINDS.map((heads) => barButton(`heads:${heads}`, `heads-${heads}`, headNames[heads], links.every((it) => (it.heads || 'end') === heads)))));
  }
  if (texts.length) {
    const sizeNames = { s: 'Small text', m: 'Medium text', l: 'Large text' };
    selectionBar.append(barGroup(...Object.entries(BOARD.textSizes).map(([key, value]) => barButton(`text:${key}`, `text-${key}`, sizeNames[key], texts.every((it) => (it.fs || 1) === value)))));
  }
  if (colourables.length && vivid) {
    const swatches = element('div', 'bar-group swatches');
    for (const key of PALETTE) {
      const swatch = element('button', 'swatch');
      swatch.type = 'button';
      swatch.dataset.action = `colour:${key}`;
      swatch.style.setProperty('--c', colourValue(key));
      swatch.setAttribute('aria-label', PALETTE_NAMES[key]);
      swatch.title = PALETTE_NAMES[key];
      swatch.setAttribute('aria-pressed', String(colourables.every((it) => it.color === key)));
      swatches.append(swatch);
    }
    selectionBar.append(swatches);
  }
  if (movable >= 2) {
    const alignNames = { left: 'Align left', centre: 'Align centres', right: 'Align right', top: 'Align tops', middle: 'Align middles', bottom: 'Align bottoms' };
    selectionBar.append(barGroup(...Object.keys(alignNames).map((dir) => barButton(`align:${dir}`, `align-${dir}`, alignNames[dir]))));
  }
  if (items.length) {
    selectionBar.append(barGroup(
      barButton('front', 'front', 'Bring to front'),
      barButton('back', 'back', 'Send to back'),
      barButton('duplicate', 'duplicate', 'Duplicate (Ctrl+D)'),
      barButton('remove', 'remove', 'Delete'),
    ));
  }
  selectionBar.hidden = false;
  positionSelectionBar();
}

function positionSelectionBar() {
  if (selectionBar.hidden) return;
  const rect = selectionRect();
  if (!rect || mode !== 'board') {
    selectionBar.hidden = true;
    return;
  }
  const c = runtime(activeId).camera;
  const left = rect.x * c.z + c.x;
  const top = rect.y * c.z + c.y;
  const bottom = (rect.y + rect.h) * c.z + c.y;
  const width = selectionBar.offsetWidth;
  const height = selectionBar.offsetHeight;
  const x = clamp(left + (rect.w * c.z) / 2 - width / 2, 12, layout.vw - width - 12);
  let y = top - height - BOARD.barGapPx;
  if (y < 76) y = Math.min(bottom + BOARD.barGapPx, layout.vh - height - 96);
  selectionBar.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}

function reorder(toFront) {
  const items = selectedItems();
  if (!items.length) return;
  const space = spaceData(activeId);
  const chosen = new Set(items.map((it) => it.id));
  const picked = space.items.filter((it) => chosen.has(it.id));
  const rest = space.items.filter((it) => !chosen.has(it.id));
  space.items = toFront ? [...rest, ...picked] : [...picked, ...rest];
  const rt = runtime(activeId);
  for (const it of toFront ? picked : [...picked].reverse()) {
    const p = rt.els.get(it.id);
    if (!p) continue;
    for (const node of [p.group, p.el, p.label]) {
      if (!node) continue;
      const parent = node.parentNode;
      if (toFront) parent.append(node);
      else parent.insertBefore(node, parent.firstChild);
    }
  }
  commit();
}

function alignSelection(dir) {
  if (!selection || selection.space !== activeId) return;
  const entries = [];
  for (const id of selection.ids) {
    if (id.startsWith('card:')) {
      const i = Number(id.slice(5));
      entries.push({ card: i, rect: cardRect(i) });
      continue;
    }
    const item = findItem(activeId, id);
    if (item && item.type !== 'link') entries.push({ item, rect: itemRect(activeId, item) });
  }
  if (entries.length < 2) return;
  const minX = Math.min(...entries.map((e) => e.rect.x));
  const minY = Math.min(...entries.map((e) => e.rect.y));
  const maxX = Math.max(...entries.map((e) => e.rect.x + e.rect.w));
  const maxY = Math.max(...entries.map((e) => e.rect.y + e.rect.h));
  for (const { item, card, rect } of entries) {
    let dx = 0;
    let dy = 0;
    if (dir === 'left') dx = minX - rect.x;
    if (dir === 'centre') dx = (minX + maxX) / 2 - (rect.x + rect.w / 2);
    if (dir === 'right') dx = maxX - (rect.x + rect.w);
    if (dir === 'top') dy = minY - rect.y;
    if (dir === 'middle') dy = (minY + maxY) / 2 - (rect.y + rect.h / 2);
    if (dir === 'bottom') dy = maxY - (rect.y + rect.h);
    if (card !== undefined) {
      doc.cards[card] = { x: doc.cards[card].x + dx, y: doc.cards[card].y + dy };
      placeCard(card);
    } else {
      shiftItem(item, dx, dy);
      renderItem(activeId, item);
    }
  }
  rerenderLinks(activeId);
  renderHandle(activeId);
  commit();
}

function applyToSelected(type, change) {
  const items = selectedItems().filter((it) => it.type === type);
  for (const item of items) {
    change(item);
    renderItem(activeId, item);
  }
  if (type === 'text') rerenderLinks(activeId);
  renderHandle(activeId);
  commit();
  buildSelectionBar();
}

selectionBar.addEventListener('pointerdown', (event) => event.stopPropagation());
selectionBar.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const [action, value] = button.dataset.action.split(':');
  if (action === 'shape') applyToSelected('shape', (it) => { it.shape = value; });
  else if (action === 'style') applyToSelected('link', (it) => { it.style = value; });
  else if (action === 'heads') applyToSelected('link', (it) => { it.heads = value; });
  else if (action === 'text') applyToSelected('text', (it) => { it.fs = BOARD.textSizes[value]; });
  else if (action === 'colour') {
    recolourSelection(value);
    buildSelectionBar();
  } else if (action === 'align') alignSelection(value);
  else if (action === 'front') reorder(true);
  else if (action === 'back') reorder(false);
  else if (action === 'duplicate') duplicate();
  else if (action === 'remove') deleteSelection();
});

function connectTarget(event) {
  if (mode !== 'board' || tool !== 'select' || gesture || viewOnly) return null;
  if (event.target.closest('.connect-dot')) return hoverTarget;
  const cardEl = activeId === ROOT ? event.target.closest('.card') : null;
  if (cardEl) return { card: Number(cardEl.dataset.index) };
  const node = event.target.closest('[data-item]');
  if (node && node.dataset.space === activeId) {
    const item = findItem(activeId, node.dataset.item);
    if (item && CONNECTABLE.has(item.type)) return { item: item.id };
  }
  if (hoverTarget) {
    const r = endRect(activeId, hoverTarget);
    const p = toWorld(activeId, event.clientX, event.clientY);
    const reach = BOARD.dotReachPx / runtime(activeId).camera.z;
    if (r && p.x >= r.x - reach && p.x <= r.x + r.w + reach && p.y >= r.y - reach && p.y <= r.y + r.h + reach) return hoverTarget;
  }
  return null;
}

function renderDots() {
  const rt = spaces.get(activeId);
  if (!rt) return;
  const r = hoverTarget && mode === 'board' && tool === 'select' ? endRect(activeId, hoverTarget) : null;
  if (!r) {
    rt.dots?.remove();
    rt.dots = null;
    return;
  }
  if (!rt.dots) {
    rt.dots = element('div', 'connect-dots');
    for (const side of ['up', 'right', 'down', 'left']) {
      const dot = element('div', 'connect-dot');
      dot.dataset.side = side;
      dot.title = 'Drag to connect';
      rt.dots.append(dot);
    }
    rt.world.append(rt.dots);
  }
  rt.dots.dataset.target = JSON.stringify(hoverTarget);
  const off = BOARD.dotOffsetPx / rt.camera.z;
  const spots = {
    up: [r.x + r.w / 2, r.y - off],
    right: [r.x + r.w + off, r.y + r.h / 2],
    down: [r.x + r.w / 2, r.y + r.h + off],
    left: [r.x - off, r.y + r.h / 2],
  };
  for (const dot of rt.dots.children) {
    const [x, y] = spots[dot.dataset.side];
    dot.style.transform = `translate(${x}px, ${y}px)`;
  }
}

function setConnectHighlight(end) {
  for (const el of host.querySelectorAll('.is-connect-target')) el.classList.remove('is-connect-target');
  if (!end) return;
  if (end.card !== undefined) cardEls[end.card]?.classList.add('is-connect-target');
  if (end.item !== undefined) {
    const p = runtime(activeId).els.get(end.item);
    (p?.el || p?.group)?.classList.add('is-connect-target');
  }
}

function nudge(dx, dy) {
  if (!selection || selection.space !== activeId) return;
  const entries = groupEntries();
  for (const entry of entries) {
    if (entry.card !== undefined) {
      doc.cards[entry.card] = { x: entry.origin.x + dx, y: entry.origin.y + dy };
      placeCard(entry.card);
    } else {
      moveItem(entry.item, entry.origin, dx, dy);
      renderItem(activeId, entry.item);
    }
  }
  rerenderLinks(activeId);
  renderHandle(activeId);
}

function collectSpaces(items, into = {}) {
  for (const item of items) {
    if (item.type !== 'board' || into[item.space] || !doc.spaces[item.space]) continue;
    into[item.space] = JSON.parse(JSON.stringify(doc.spaces[item.space]));
    collectSpaces(doc.spaces[item.space].items, into);
  }
  return into;
}

function clipOfSelection() {
  const items = selectedItems();
  if (!items.length) return null;
  const ids = new Set(items.map((it) => it.id));
  const endKept = (end) => end.item === undefined || ids.has(end.item);
  const chosen = items.filter((it) => it.type !== 'link' || (endKept(it.from) && endKept(it.to)));
  return { from: activeId, items: JSON.parse(JSON.stringify(chosen)), spaces: collectSpaces(chosen) };
}

function copySelection() {
  const clip = clipOfSelection();
  if (clip) clipboard = clip;
  return Boolean(clip);
}

function prefixOf(id) {
  return id.replace(/\d+$/, '') || 'i';
}

function cloneSpaceFrom(clip, oldId, spaceMap) {
  if (spaceMap.has(oldId)) return spaceMap.get(oldId);
  const source = clip.spaces[oldId];
  const id = newId('b');
  spaceMap.set(oldId, id);
  const itemMap = new Map();
  const items = source.items.map((it) => {
    const copy = JSON.parse(JSON.stringify(it));
    copy.id = newId(prefixOf(copy.id));
    itemMap.set(it.id, copy.id);
    if (copy.type === 'board') copy.space = cloneSpaceFrom(clip, copy.space, spaceMap);
    return copy;
  });
  for (const copy of items) {
    if (copy.type !== 'link') continue;
    for (const key of ['from', 'to']) if (copy[key].item !== undefined) copy[key].item = itemMap.get(copy[key].item);
  }
  doc.spaces[id] = { id, title: source.title, items };
  return id;
}

function shiftItem(item, dx, dy) {
  if (item.points) item.points = item.points.map(([x, y]) => [x + dx, y + dy]);
  if (typeof item.x === 'number') {
    item.x += dx;
    item.y += dy;
  }
  for (const key of ['from', 'to']) {
    const end = item[key];
    if (end && end.x !== undefined) {
      end.x += dx;
      end.y += dy;
    }
  }
}

function pasteClip(clip, dx, dy) {
  const spaceMap = new Map();
  const idMap = new Map();
  const created = clip.items.map((it) => {
    const copy = JSON.parse(JSON.stringify(it));
    copy.id = newId(prefixOf(copy.id));
    idMap.set(it.id, copy.id);
    if (copy.type === 'board') {
      copy.space = cloneSpaceFrom(clip, copy.space, spaceMap);
      doc.spaces[copy.space].title = copy.title;
    }
    shiftItem(copy, dx, dy);
    return copy;
  });
  const valid = created.filter((copy) => {
    if (copy.type !== 'link') return true;
    for (const key of ['from', 'to']) {
      const end = copy[key];
      if (end.item !== undefined) end.item = idMap.get(end.item);
      if (end.card !== undefined && activeId !== ROOT) return false;
    }
    return true;
  });
  spaceData(activeId).items.push(...valid);
  renderSpace(activeId);
  mountChildren(activeId);
  select(activeId, valid.filter((it) => it.type !== 'link').map((it) => it.id));
  commit();
  updateChrome();
}

function clipCentre(clip) {
  const rects = clip.items.filter((it) => it.type !== 'link').map((it) => (it.type === 'sticky' || it.type === 'sticker' ? { x: it.x, y: it.y, w: it.size, h: it.size } : it.points ? itemRect(activeId, it) : { x: it.x, y: it.y, w: it.w || 0, h: it.h || 0 }));
  if (!rects.length) return { x: 0, y: 0 };
  const minX = Math.min(...rects.map((r) => r.x));
  const minY = Math.min(...rects.map((r) => r.y));
  const maxX = Math.max(...rects.map((r) => r.x + r.w));
  const maxY = Math.max(...rects.map((r) => r.y + r.h));
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

function paste() {
  if (!clipboard || mode !== 'board') return;
  const z = runtime(activeId).camera.z;
  if (pointerAt) {
    const target = toWorld(activeId, pointerAt.x, pointerAt.y);
    const centre = clipCentre(clipboard);
    pasteClip(clipboard, target.x - centre.x, target.y - centre.y);
  } else {
    pasteClip(clipboard, BOARD.pasteOffsetPx / z, BOARD.pasteOffsetPx / z);
  }
}

function duplicate() {
  const clip = clipOfSelection();
  if (!clip) return;
  const step = BOARD.pasteOffsetPx / runtime(activeId).camera.z;
  pasteClip(clip, step, step);
}

function selectAll() {
  const ids = spaceData(activeId).items.filter((it) => it.type !== 'link').map((it) => it.id);
  if (activeId === ROOT) doc.cards.forEach((_, i) => ids.push(`card:${i}`));
  select(activeId, ids);
}

function animateCamera(target) {
  if (mode !== 'board') return;
  const rt = runtime(activeId);
  const from = { ...rt.camera };
  mode = 'travel';
  animate(MOTION.settleMinMs + 120, MOTION.settle, (p) => {
    rt.camera = cameraBetween(from, target, p);
    applyCamera(activeId);
  }, () => {
    rt.camera = { ...target };
    applyCamera(activeId);
    mode = 'board';
  });
}

function zoomAround(z) {
  const rt = runtime(activeId);
  const cx = layout.vw / 2;
  const cy = layout.vh / 2;
  const next = clamp(z, BOARD.minZoom, BOARD.maxZoom);
  const k = next / rt.camera.z;
  animateCamera({ x: cx - (cx - rt.camera.x) * k, y: cy - (cy - rt.camera.y) * k, z: next });
}

function fitView() {
  animateCamera(activeId === ROOT ? fitCamera(spaceBounds(ROOT)) : boardCamera(activeId));
}

function undo() {
  if (mode === 'travel' || mode === 'zoom' || viewOnly) return;
  commit();
  store.undo();
}

function redo() {
  if (mode === 'travel' || mode === 'zoom' || viewOnly) return;
  commit();
  store.redo();
}

function resetToRoot() {
  for (const [id, rt] of spaces) {
    if (id !== ROOT && rt.world.parentElement === viewport) rt.world.remove();
  }
  if (focus >= 0) {
    markOpen(focus, false);
    sheetEls[focus].style.height = `${layout.clipHeight}px`;
  }
  rootWorld.style.display = '';
  rootWorld.style.opacity = '';
  nav = [];
  activeId = ROOT;
  focus = -1;
  mode = 'board';
  setOthers(1);
  root.classList.add('is-board');
  runtime(ROOT).camera = rootStartCamera();
  applyCamera(ROOT);
  history.replaceState({ level: 0 }, '', surfaceUrl());
}

function restore(next) {
  const previous = selection;
  selection = null;
  doc = next;
  if (document.activeElement !== boardTitle) boardTitle.textContent = spaceData(ROOT).title;
  for (const [id, rt] of [...spaces]) {
    if (id !== ROOT && !doc.spaces[id]) {
      rt.world.remove();
      spaces.delete(id);
    }
  }
  if (activeId !== ROOT && !doc.spaces[activeId]) resetToRoot();
  for (const id of spaces.keys()) renderSpace(id);
  pages.forEach((_, i) => renderPageMarks(i));
  mountChildren(mode === 'reading' ? ROOT : activeId);
  if (previous && previous.space !== undefined && doc.spaces[previous.space]) renderSelection(previous);
  if (previous && previous.page !== undefined) renderPageMarks(previous.page);
  for (const id of spaces.keys()) renderHandle(id);
  cardEls.forEach((card) => card.classList.remove('is-selected'));
  updateChrome();
}

const imagePicker = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', multiple: true, hidden: true });
host.append(imagePicker);
imagePicker.addEventListener('change', () => {
  const files = [...imagePicker.files];
  imagePicker.value = '';
  imagePicker.blur();
  placeImages(files, { x: layout.vw / 2, y: layout.vh / 2 });
});

function readImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, BOARD.imageMaxPx / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve({ src: canvas.toDataURL('image/webp', BOARD.imageQuality), w: canvas.width, h: canvas.height });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('unreadable image'));
    };
    img.src = url;
  });
}

async function placeImages(files, screenPoint) {
  const images = files.filter((file) => file.type.startsWith('image/'));
  if (!images.length || mode !== 'board') return;
  const at = toWorld(activeId, screenPoint.x, screenPoint.y);
  const step = BOARD.pasteOffsetPx / runtime(activeId).camera.z;
  const placed = [];
  for (const [k, file] of images.entries()) {
    try {
      const { src, w, h } = await readImage(file);
      const width = Math.min(layout.W * BOARD.imageWidth, w);
      const height = (width / w) * h;
      const item = { id: newId('g'), type: 'image', x: at.x - width / 2 + k * step, y: at.y - height / 2 + k * step, w: width, h: height, src };
      spaceData(activeId).items.push(item);
      renderItem(activeId, item);
      placed.push(item.id);
    } catch {
      // A file that is not a readable image is skipped.
    }
  }
  if (!placed.length) return;
  select(activeId, placed);
  commit();
  updateChrome();
}

viewport.addEventListener('dragover', (event) => {
  if (mode === 'board' && [...event.dataTransfer.types].includes('Files')) event.preventDefault();
});
viewport.addEventListener('drop', (event) => {
  if (mode !== 'board' || viewOnly) return;
  event.preventDefault();
  placeImages([...event.dataTransfer.files], { x: event.clientX, y: event.clientY });
});

let pastePending = false;
listen(window, 'paste', (event) => {
  if (mode !== 'board' || isEditing() || viewOnly) return;
  const files = [...(event.clipboardData?.files || [])].filter((file) => file.type.startsWith('image/'));
  event.preventDefault();
  pastePending = false;
  if (files.length) placeImages(files, pointerAt || { x: layout.vw / 2, y: layout.vh / 2 });
  else paste();
});

zoomControl.addEventListener('click', (event) => {
  const button = event.target.closest('[data-zoom]');
  if (!button || mode !== 'board') return;
  const z = runtime(activeId).camera.z;
  const action = button.dataset.zoom;
  if (action === 'in') zoomAround(z * BOARD.zoomStep);
  if (action === 'out') zoomAround(z / BOARD.zoomStep);
  if (action === 'actual') zoomAround(1);
  if (action === 'fit') fitView();
  if (action === 'keys') keysDialog.showModal();
});

function searchableText(item) {
  return [item.text, item.label, item.title].filter(Boolean).join(' ');
}

function searchMatches(query) {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return [];
  const found = [];
  if (activeId === ROOT) {
    pages.forEach((page, i) => {
      const words = `${titleOf(page)} ${page.meta} ${page.blocks.map((b) => (EDITABLE_KINDS.has(b.kind) ? wordsOf(textKey(page, b.id)) : '')).join(' ')}`;
      if (words.toLocaleLowerCase().includes(needle)) found.push({ label: page.title, kind: 'Page', rect: cardRect(i) });
    });
  }
  for (const item of spaceData(activeId).items) {
    const words = searchableText(item);
    if (words && words.toLocaleLowerCase().includes(needle)) {
      const kinds = { sticky: 'Sticky', text: 'Text', section: 'Section', shape: 'Shape', board: 'Board', link: 'Connector' };
      const rect = item.type === 'link' ? selectionRectOf(item) : itemRect(activeId, item);
      found.push({ label: words, kind: kinds[item.type] || 'Item', rect, id: item.id });
    }
  }
  return found.slice(0, 8);
}

function selectionRectOf(link) {
  const g = linkGeometry(activeId, link);
  return { x: Math.min(g.p1.x, g.p2.x), y: Math.min(g.p1.y, g.p2.y), w: Math.abs(g.p2.x - g.p1.x) || 1, h: Math.abs(g.p2.y - g.p1.y) || 1 };
}

function flyTo(rect) {
  const pad = layout.W * 0.3;
  const target = fitCamera({ x: rect.x - pad, y: rect.y - pad, w: rect.w + pad * 2, h: rect.h + pad * 2 }, 1);
  animateCamera(target);
}

function renderSearch() {
  const matches = searchMatches(searchInput.value);
  searchResults.replaceChildren();
  matches.forEach((match, k) => {
    const li = element('li');
    const button = element('button');
    button.type = 'button';
    button.dataset.index = String(k);
    button.append(element('span', 'result-kind', match.kind), element('span', 'result-label', match.label));
    li.append(button);
    searchResults.append(li);
  });
  searchForm.matches = matches;
}

function openSearch() {
  if (mode !== 'board') return;
  searchForm.hidden = false;
  searchInput.placeholder = activeId === ROOT ? 'Search pages and this board' : 'Search this board';
  searchInput.value = '';
  renderSearch();
  searchInput.focus();
}

function closeSearch() {
  searchForm.hidden = true;
  searchInput.blur();
}

function chooseResult(k) {
  const match = (searchForm.matches || [])[k];
  if (!match) return;
  closeSearch();
  if (match.id) select(activeId, match.id);
  flyTo(match.rect);
}

searchInput.addEventListener('input', renderSearch);
searchInput.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    closeSearch();
  }
});
searchForm.addEventListener('submit', (event) => {
  event.preventDefault();
  chooseResult(0);
});
searchResults.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-index]');
  if (button) chooseResult(Number(button.dataset.index));
});
searchInput.addEventListener('blur', () => {
  setTimeout(() => {
    if (!searchForm.contains(document.activeElement)) searchForm.hidden = true;
  }, 150);
});

function hostOfSpace(spaceId) {
  for (const space of Object.values(doc.spaces)) {
    const item = space.items.find((it) => it.type === 'board' && it.space === spaceId);
    if (item) return { parent: space.id, child: { space: spaceId, item } };
  }
  for (let i = 0; i < pages.length; i += 1) {
    const block = pageMarks(i).blocks.find((b) => b.space === spaceId);
    if (block) return { parent: ROOT, page: i, child: { space: spaceId, block, page: i } };
  }
  return null;
}

function pathToSpace(spaceId) {
  const steps = [];
  let current = spaceId;
  while (current && current !== ROOT) {
    const host = hostOfSpace(current);
    if (!host) return null;
    steps.unshift(host);
    current = host.parent;
  }
  return steps;
}

function openPageInstant(i) {
  nav.push({ type: 'page', page: i, returnCamera: { ...runtime(ROOT).camera }, hash: navHash(`#/${pages[i].slug}`) });
  focus = i;
  markOpen(i, true);
  buildOutline(i);
  history.pushState({ level: nav.length }, '', navHash(`#/${pages[i].slug}`));
  enterReading();
}

function openLocation(location) {
  if (!location) return;
  if (location.page) {
    const i = pages.findIndex((page) => page.slug === location.page);
    if (i >= 0) openPageInstant(i);
    return;
  }
  const steps = location.space ? pathToSpace(location.space) : null;
  if (!steps) return;
  for (const step of steps) {
    if (step.page !== undefined && mode !== 'reading') openPageInstant(step.page);
    openBoard(step.child, { instant: true });
  }
}


function requestOpenBoard(item) {
  openBoard({ space: item.space, item }, { returnCamera: { ...runtime(activeId).camera } });
}

viewport.addEventListener('pointerdown', onPointerDown);
// Other people: their pointers on the board you are looking at, and their names in a row.
const peerLayer = element('div', 'peers');
const hereRow = element('div', 'here');
hereRow.setAttribute('aria-label', 'Also here');
host.append(peerLayer, hereRow);
const peerEls = new Map();
let peers = [];
const PEER_ARROW = 'M2 2 L2 17 L6.6 12.8 L9.6 19.4 L12.4 18.1 L9.5 11.7 L15.6 11.4 Z';

function renderPeers() {
  // People can be here before this screen has measured itself; they are drawn once it has.
  if (!layout || !doc) return;
  const { x, y, z } = runtime(activeId).camera;
  const scale = (layout.W / CANON) * z;
  const shown = new Set();
  for (const peer of mode === 'board' ? peers : []) {
    if (!peer.cursor || peer.cursor.space !== activeId) continue;
    let el = peerEls.get(peer.key);
    if (!el) {
      el = element('div', 'peer');
      const arrow = svgElement('svg', { viewBox: '0 0 20 22', 'aria-hidden': 'true' });
      arrow.append(svgElement('path', { d: PEER_ARROW }));
      el.append(arrow, element('span', 'peer-name'));
      peerLayer.append(el);
      peerEls.set(peer.key, el);
    }
    el.lastChild.textContent = peer.name;
    el.style.setProperty('--peer', `var(--${peer.colour})`);
    el.style.transform = `translate(${peer.cursor.x * scale + x}px, ${peer.cursor.y * scale + y}px)`;
    shown.add(peer.key);
  }
  for (const [key, el] of peerEls) {
    if (!shown.has(key)) {
      el.remove();
      peerEls.delete(key);
    }
  }
}

const HERE_SHOWN = 4;
function renderHere() {
  hereRow.replaceChildren(
    ...peers.slice(0, HERE_SHOWN).map((peer) => {
      const tag = element('span', 'here-tag', peer.name.split(' ')[0]);
      tag.title = peer.name;
      tag.style.setProperty('--peer', `var(--${peer.colour})`);
      return tag;
    }),
  );
  if (peers.length > HERE_SHOWN) hereRow.append(element('span', 'here-more', `+${peers.length - HERE_SHOWN}`));
  hereRow.hidden = !peers.length;
}

const unsubscribePeers = store.onPeers((next) => {
  peers = next;
  renderPeers();
  renderHere();
});
cleanups.push(unsubscribePeers);

let lastCursor = null;
function sendCursor(cursor) {
  const key = cursor && `${cursor.space}|${cursor.x}|${cursor.y}`;
  if (key === lastCursor) return;
  lastCursor = key;
  store.setCursor(cursor);
}
listen(viewport, 'pointermove', (event) => {
  if (event.pointerType === 'touch' || mode !== 'board') return;
  const at = toWorld(activeId, event.clientX, event.clientY);
  const k = CANON / layout.W;
  sendCursor({ space: activeId, x: Math.round(at.x * k), y: Math.round(at.y * k) });
});
listen(viewport, 'pointerleave', () => sendCursor(null));

const boardTitle = rootWorld.querySelector('.board-title h1');
boardTitle.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === 'Escape') {
    event.preventDefault();
    if (event.key === 'Escape') boardTitle.textContent = spaceData(ROOT).title;
    boardTitle.blur();
  }
});
boardTitle.addEventListener('blur', async () => {
  const typed = boardTitle.textContent.replace(/\s+/g, ' ').trim();
  if (!typed || typed === spaceData(ROOT).title) {
    boardTitle.textContent = spaceData(ROOT).title;
    return;
  }
  const name = await onRename(typed);
  if (!name) {
    boardTitle.textContent = spaceData(ROOT).title;
    return;
  }
  spaceData(ROOT).title = name;
  boardTitle.textContent = name;
  commit();
  updateChrome();
});

listen(window, 'pointermove', onPointerMove);
listen(window, 'pointerup', onPointerUp);
viewport.addEventListener('pointercancel', (event) => {
  if (event.pointerType === 'touch') return;
  gesture = null;
  viewport.classList.remove('is-panning');
  for (const id of ['preview-link', 'preview-ink', 'preview-draw', 'preview-marquee']) clearPreview(id);
});
viewport.addEventListener('dragstart', (event) => event.preventDefault());
// The middle button drags the board. Without this, Windows starts autoscroll and Linux pastes.
viewport.addEventListener('mousedown', (event) => {
  if (event.button === 1) event.preventDefault();
});
viewport.addEventListener('auxclick', (event) => {
  if (event.button === 1) event.preventDefault();
});

const writable = (el) => el && el.dataset && (el.dataset.block === 'title' || el.tagName === 'H2' || (el.tagName === 'P' && !el.classList.contains('meta')));

function setWritable(i, on) {
  for (const el of sheetEls[i].querySelectorAll(':scope > [data-block]')) {
    if (!writable(el)) continue;
    if (on && !viewOnly) {
      el.contentEditable = 'plaintext-only';
      el.spellcheck = true;
      if (el.dataset.block !== 'title') el.dataset.placeholder = 'Write here';
    } else {
      el.removeAttribute('contenteditable');
      delete el.dataset.placeholder;
    }
  }
}

function caretIn(el) {
  const selected = window.getSelection();
  if (!selected || !selected.rangeCount) return null;
  const range = selected.getRangeAt(0);
  if (!el.contains(range.startContainer)) return null;
  const before = range.cloneRange();
  before.selectNodeContents(el);
  before.setEnd(range.startContainer, range.startOffset);
  return before.toString().length;
}

function placeCaret(el, offset) {
  const text = el.firstChild && el.firstChild.nodeType === Node.TEXT_NODE ? el.firstChild : null;
  const range = document.createRange();
  if (text) range.setStart(text, Math.min(offset, text.length));
  else range.setStart(el, 0);
  range.collapse(true);
  const selected = window.getSelection();
  selected.removeAllRanges();
  selected.addRange(range);
}

/** Where a caret ends up after someone else's edits: it moves with the text before it. */
function shiftCaret(caret, changes) {
  let at = caret;
  for (const change of changes) {
    if (change.index + change.remove <= at && !(change.remove === 0 && change.index === at)) at += change.insert.length - change.remove;
    else if (change.index < at) at = change.index + change.insert.length;
  }
  return at;
}

function afterWriting(i) {
  renderPageMarks(i);
  if (mode === 'reading' && focus === i) buildOutline(i);
}

listen(host, 'input', (event) => {
  const el = event.target;
  const i = sheetEls.indexOf(el.parentElement);
  if (i < 0 || !writable(el) || viewOnly) return;
  const page = pages[i];
  const key = textKey(page, el.dataset.block);
  const text = el.textContent;
  // '# ' at the start of a paragraph makes it a heading.
  if (el.tagName === 'P' && text.startsWith('# ')) {
    const block = page.blocks.find((b) => b.id === el.dataset.block);
    store.editText(key, textChange(store.readText(key), text.slice(2)));
    block.kind = 'h';
    commit();
    fillSheet(i);
    placeCaret(sheetEls[i].querySelector(`:scope > [data-block="${block.id}"]`), 0);
    return;
  }
  const change = textChange(store.readText(key), text);
  if (change) store.editText(key, change);
  if (el.dataset.block === 'title') {
    page.title = text;
    labelEls[i].firstChild.textContent = text;
  }
  afterWriting(i);
});

listen(host, 'focusout', (event) => {
  // A page's title in the records follows its shared text, for lists and search elsewhere.
  if (event.target.dataset && event.target.dataset.block === 'title' && sheetEls.includes(event.target.parentElement)) commit();
});

listen(
  host,
  'keydown',
  (event) => {
    const el = event.target;
    const i = sheetEls.indexOf(el.parentElement);
    if (i < 0 || !writable(el) || viewOnly || event.isComposing) return;
    const page = pages[i];
    const caret = caretIn(el);
    if (event.key === 'Enter' && !event.shiftKey && el.dataset.block === 'title') {
      // Enter in the title goes on to the first paragraph, making one if the page has none.
      event.preventDefault();
      event.stopPropagation();
      const first = page.blocks.find((block) => EDITABLE_KINDS.has(block.kind));
      if (!first) {
        page.blocks.unshift({ id: newId('b'), kind: 'p' });
        commit();
        fillSheet(i);
      }
      const target = sheetEls[i].querySelector(`:scope > [data-block="${(first || page.blocks[0]).id}"]`);
      target.focus();
      placeCaret(target, 0);
    } else if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      const id = newId('b');
      const at = el.dataset.block === 'title' ? -1 : page.blocks.findIndex((b) => b.id === el.dataset.block);
      if (el.dataset.block !== 'title') {
        const key = textKey(page, el.dataset.block);
        const text = store.readText(key);
        const tail = text.slice(caret ?? text.length);
        if (tail) {
          store.editText(key, { index: text.length - tail.length, remove: tail.length, insert: '' });
          store.editText(textKey(page, id), { index: 0, remove: 0, insert: tail });
        }
      }
      page.blocks.splice(at + 1, 0, { id, kind: 'p' });
      commit();
      fillSheet(i);
      const next = sheetEls[i].querySelector(`:scope > [data-block="${id}"]`);
      next.focus();
      placeCaret(next, 0);
    } else if (event.key === 'Backspace' && caret === 0 && el.dataset.block !== 'title' && window.getSelection().isCollapsed) {
      const at = page.blocks.findIndex((b) => b.id === el.dataset.block);
      const block = page.blocks[at];
      if (block.kind === 'h') {
        // Backspace at the start of a heading turns it back into a paragraph.
        event.preventDefault();
        block.kind = 'p';
        commit();
        fillSheet(i);
        return;
      }
      const previous = page.blocks.slice(0, at).reverse().find((b) => EDITABLE_KINDS.has(b.kind));
      if (!previous) return;
      event.preventDefault();
      event.stopPropagation();
      const text = store.readText(textKey(page, block.id));
      const joinAt = store.readText(textKey(page, previous.id)).length;
      if (text) store.editText(textKey(page, previous.id), { index: joinAt, remove: 0, insert: text });
      page.blocks.splice(at, 1);
      // Marks on the paragraph that went move to the one it joined.
      const marks = pageMarks(i);
      for (const mark of [...marks.ink, ...marks.stickies]) if (String(mark.block) === block.id) mark.block = previous.id;
      for (const board of marks.blocks) if (String(board.after) === block.id) board.after = previous.id;
      commit();
      fillSheet(i);
      const joined = sheetEls[i].querySelector(`:scope > [data-block="${previous.id}"]`);
      joined.focus();
      placeCaret(joined, joinAt);
    }
  },
  true,
);

const unsubscribeTexts = store.onText((key, text, changes) => {
  const cut = key.indexOf('/');
  const i = pages.findIndex((page) => page.slug === key.slice(0, cut));
  if (i < 0) return;
  const blockId = key.slice(cut + 1);
  const el = sheetEls[i].querySelector(`:scope > [data-block="${blockId}"]`);
  if (!el) return;
  if (el.textContent !== text) {
    const caret = document.activeElement === el ? caretIn(el) : null;
    el.textContent = text;
    if (caret !== null) placeCaret(el, changes ? shiftCaret(caret, changes) : Math.min(caret, text.length));
  }
  if (blockId === 'title') {
    pages[i].title = text;
    labelEls[i].firstChild.textContent = text;
  }
  afterWriting(i);
});
cleanups.push(unsubscribeTexts);

function contentBlocks(i) {
  return [...sheetEls[i].querySelectorAll(':scope > [data-block]')];
}

function blockAnchor(i, y) {
  const blocks = contentBlocks(i);
  let anchor = blocks[0];
  for (const block of blocks) if (block.offsetTop <= y) anchor = block;
  return anchor;
}

function sheetPoint(i, event) {
  const r = sheetEls[i].getBoundingClientRect();
  return { x: event.clientX - r.left, y: event.clientY - r.top };
}

function blockHost(i, blockId) {
  return sheetEls[i].querySelector(`.board-block[data-id="${blockId}"] .thumb`);
}

function renderPageMarks(i) {
  const sheet = sheetEls[i];
  const marks = pageMarks(i);
  const svg = sheet.querySelector('.page-marks');
  const blocksById = new Map(contentBlocks(i).map((el) => [el.dataset.block, el]));
  for (const block of marks.blocks) {
    let el = sheet.querySelector(`.board-block[data-id="${block.id}"]`);
    if (!el) {
      el = element('figure', 'board-block');
      el.dataset.id = block.id;
      const caption = element('figcaption', 'board-block-title');
      caption.dataset.edit = 'title';
      const thumb = element('div', 'thumb');
      thumb.tabIndex = 0;
      thumb.setAttribute('role', 'button');
      el.append(thumb, caption);
    }
    // Placed after its paragraph every time, as paragraphs come and go above it.
    const after = blocksById.get(String(block.after));
    if (after && after.nextElementSibling !== el) after.after(el);
    else if (!after && el.parentElement !== sheet) sheet.append(el);
    setEditableText(el.querySelector('.board-block-title'), block.title);
    el.querySelector(':scope > .thumb').setAttribute('aria-label', block.title ? `Open the board ${block.title}` : 'Open this board');
    el.classList.toggle('is-selected', isMarkSelected(i, block.id));
  }
  for (const el of sheet.querySelectorAll('.board-block')) {
    if (!marks.blocks.some((b) => b.id === el.dataset.id)) el.remove();
  }
  measurePage(i);
  svg.replaceChildren();
  for (const stroke of marks.ink) {
    const anchor = blocksById.get(String(stroke.block));
    if (!anchor) continue;
    const points = stroke.points.map(([x, y]) => [anchor.offsetLeft + x, anchor.offsetTop + y]);
    const g = svgElement('g', { class: stroke.kind === 'marker' ? 'page-ink is-marker' : 'page-ink', 'data-mark': stroke.id });
    if (isMarkSelected(i, stroke.id)) g.classList.add('is-selected');
    setColour(g, stroke.color, true);
    const d = inkPath(points);
    g.append(svgElement('path', { d, class: 'stroke' }), svgElement('path', { d, class: 'hit' }));
    svg.append(g);
  }
  for (const el of sheet.querySelectorAll('.page-sticky')) {
    if (!marks.stickies.some((s) => s.id === el.dataset.id)) el.remove();
  }
  for (const sticky of marks.stickies) {
    const anchor = blocksById.get(String(sticky.block));
    if (!anchor) continue;
    let el = sheet.querySelector(`.page-sticky[data-id="${sticky.id}"]`);
    if (!el) {
      el = element('div', 'page-sticky');
      el.dataset.id = sticky.id;
      el.dataset.mark = sticky.id;
      el.append(element('div', 'page-sticky-text'));
      sheet.append(el);
    }
    el.style.transform = `translate(${anchor.offsetLeft + sticky.dx}px, ${anchor.offsetTop + sticky.dy}px)`;
    setColour(el, sticky.color, true);
    setEditableText(el.firstChild, sticky.text);
    el.classList.toggle('is-selected', isMarkSelected(i, sticky.id));
  }
  if (mode === 'reading' && focus === i) {
    sheet.style.height = 'auto';
    document.body.style.height = `${layout.pageTop + heights[i] + layout.L.pageBottom}px`;
  }
}

function deletePageMarks(i, ids) {
  const marks = pageMarks(i);
  const gone = new Set(ids);
  for (const block of marks.blocks) if (gone.has(block.id)) deleteSpace(block.space);
  marks.ink = marks.ink.filter((k) => !gone.has(k.id));
  marks.stickies = marks.stickies.filter((k) => !gone.has(k.id));
  marks.blocks = marks.blocks.filter((k) => !gone.has(k.id));
  renderPageMarks(i);
  commit();
}

function deletePageMark(i, id) {
  deletePageMarks(i, [id]);
}

function selectPageMark(i, id, { add = false } = {}) {
  const previous = selection;
  let ids = [id];
  if (add && previous && previous.page === i) {
    ids = previous.ids.includes(id) ? previous.ids.filter((x) => x !== id) : [...previous.ids, id];
  }
  selection = ids.length ? { page: i, ids } : null;
  if (previous && previous.page !== i) renderSelection(previous);
  renderPageMarks(i);
  buildToolbar(currentTools());
}

function editPageSticky(i, sticky) {
  const el = sheetEls[i].querySelector(`.page-sticky[data-id="${sticky.id}"] .page-sticky-text`);
  editText(el, (text) => {
    if (!text) {
      deletePageMark(i, sticky.id);
      return;
    }
    sticky.text = text;
    commit();
  });
}

function editBlockTitle(i, block) {
  const el = sheetEls[i].querySelector(`.board-block[data-id="${block.id}"] .board-block-title`);
  editText(el, (text) => {
    block.title = text;
    doc.spaces[block.space].title = text;
    commit();
  });
}

function addBoardBlock() {
  if (mode !== 'reading') return;
  const i = focus;
  const line = window.scrollY + window.innerHeight * 0.45 - layout.pageTop;
  let anchor = blockAnchor(i, line);
  if (anchor.tagName === 'H1' || anchor.tagName === 'H2' || anchor.classList.contains('meta')) {
    const blocks = contentBlocks(i);
    anchor = blocks.slice(blocks.indexOf(anchor) + 1).find((el) => el.tagName !== 'H2') || anchor;
  }
  const space = newId('b');
  doc.spaces[space] = { id: space, title: '', items: [] };
  const block = { id: newId('o'), after: anchor.dataset.block, space, title: '' };
  pageMarks(i).blocks.push(block);
  renderPageMarks(i);
  mount(space, blockHost(i, block.id), 1);
  commit();
  editBlockTitle(i, block);
}

function onPagePointerDown(event) {
  if ((event.pointerType === 'touch' && !fingerDraws(event)) || event.button !== 0) return;
  if (event.pointerType === 'touch') drawingPointer = event.pointerId;
  const i = focus;
  const sheet = sheetEls[i];
  if (!sheet.contains(event.target)) return;
  if (viewOnly) {
    const block = event.target.closest('.board-block');
    if (block && event.target.closest('.thumb')) {
      const data = pageMarks(i).blocks.find((b) => b.id === block.dataset.id);
      gesture = { type: 'open-block', data, start: { x: event.clientX, y: event.clientY }, moved: false, pointerId: event.pointerId, captureOn: sheet };
    }
    return;
  }
  if (tool === 'select' && event.target.closest('[contenteditable]:not([contenteditable="false"])')) return;
  if (isEditing()) document.activeElement.blur();
  const at = sheetPoint(i, event);
  const block = event.target.closest('.board-block');
  const stickyEl = event.target.closest('.page-sticky');
  const markEl = event.target.closest('.page-ink');
  if (tool === 'select') {
    if (block && event.target.closest('.thumb')) {
      const data = pageMarks(i).blocks.find((b) => b.id === block.dataset.id);
      gesture = { type: 'open-block', data, start: { x: event.clientX, y: event.clientY }, moved: false };
    } else if (block) {
      selectPageMark(i, block.dataset.id, { add: event.shiftKey });
      return;
    } else if (stickyEl) {
      const sticky = pageMarks(i).stickies.find((s) => s.id === stickyEl.dataset.id);
      gesture = { type: 'page-sticky', sticky, start: { x: event.clientX, y: event.clientY }, origin: { dx: sticky.dx, dy: sticky.dy }, shift: event.shiftKey, moved: false };
    } else if (markEl) {
      selectPageMark(i, markEl.dataset.mark, { add: event.shiftKey });
      return;
    } else {
      clearSelection();
      return;
    }
  } else if (tool === 'pen' || tool === 'marker') {
    const anchor = blockAnchor(i, at.y);
    gesture = { type: 'page-ink', kind: tool, anchor, points: [[at.x, at.y]], start: { x: event.clientX, y: event.clientY }, moved: false };
  } else if (tool === 'sticky') {
    gesture = { type: 'page-sticky-place', at, start: { x: event.clientX, y: event.clientY }, moved: false };
  }
  if (gesture) {
    event.preventDefault();
    gesture.pointerId = event.pointerId;
    gesture.captureOn = sheet;
  }
}

function onPagePointerMove(event) {
  if (!gesture || !ownPointer(event)) return;
  const i = focus;
  const dx = event.clientX - gesture.start.x;
  const dy = event.clientY - gesture.start.y;
  if (!gesture.moved && Math.hypot(dx, dy) < MOTION.dragThresholdPx) return;
  if (!gesture.moved) capture(gesture);
  gesture.moved = true;
  if (gesture.type === 'page-sticky') {
    gesture.sticky.dx = gesture.origin.dx + dx;
    gesture.sticky.dy = gesture.origin.dy + dy;
    renderPageMarks(i);
  } else if (gesture.type === 'page-ink') {
    const at = sheetPoint(i, event);
    const last = gesture.points[gesture.points.length - 1];
    if (Math.hypot(at.x - last[0], at.y - last[1]) >= BOARD.inkMinStepPx) gesture.points.push([at.x, at.y]);
    const svg = sheetEls[i].querySelector('.page-marks');
    let draft = svg.querySelector('.page-draft');
    if (!draft) {
      draft = svgElement('path', { class: gesture.kind === 'marker' ? 'page-draft is-marker' : 'page-draft' });
      svg.append(draft);
    }
    draft.setAttribute('d', inkPath(gesture.points));
  }
}

function onPagePointerUp(event) {
  if (!gesture || !ownPointer(event)) return;
  const i = focus;
  const g = gesture;
  gesture = null;
  const marks = pageMarks(i);
  if (g.type === 'open-block') {
    if (!g.moved && g.data) openBoard({ space: g.data.space, block: g.data, page: i });
  } else if (g.type === 'page-sticky') {
    if (g.moved) commit();
    else selectPageMark(i, g.sticky.id, { add: g.shift });
  } else if (g.type === 'page-ink') {
    const anchor = g.anchor;
    const points = simplify(g.points, BOARD.inkSimplifyPx).map(([x, y]) => [Math.round((x - anchor.offsetLeft) * 10) / 10, Math.round((y - anchor.offsetTop) * 10) / 10]);
    if (points.length >= 2) marks.ink.push({ id: newId('k'), kind: g.kind, block: anchor.dataset.block, points, color: toolColours[g.kind] });
    renderPageMarks(i);
    commit();
  } else if (g.type === 'page-sticky-place') {
    const size = layout.W * PAGE_MARKS.stickySize;
    const anchor = blockAnchor(i, g.at.y);
    const sticky = { id: newId('s'), block: anchor.dataset.block, dx: g.at.x - size / 2 - anchor.offsetLeft, dy: g.at.y - size / 2 - anchor.offsetTop, text: '', color: toolColours.sticky };
    marks.stickies.push(sticky);
    renderPageMarks(i);
    setTool('select');
    editPageSticky(i, sticky);
  }
}

listen(document, 'dblclick', (event) => {
  if (mode !== 'reading' || tool !== 'select' || viewOnly) return;
  const i = focus;
  const stickyEl = event.target.closest('.page-sticky');
  if (stickyEl) {
    const sticky = pageMarks(i).stickies.find((s) => s.id === stickyEl.dataset.id);
    if (sticky) editPageSticky(i, sticky);
    return;
  }
  const titleEl = event.target.closest('.board-block-title');
  if (titleEl) {
    const block = pageMarks(i).blocks.find((b) => b.id === titleEl.parentElement.dataset.id);
    if (block) editBlockTitle(i, block);
  }
});

listen(window, 'keydown', (event) => {
  if (keysDialog.open) return;
  if (isEditing()) {
    if (event.key === 'Escape') document.activeElement.blur();
    return;
  }
  const mod = event.ctrlKey || event.metaKey;
  if (viewOnly && (mod || ['Delete', 'Backspace'].includes(event.key) || event.key.startsWith('Arrow') || /^[a-z]$/i.test(event.key))) {
    if (mod && event.key.toLowerCase() === 'f' && mode === 'board') {
      event.preventDefault();
      openSearch();
    }
    return;
  }
  if (mod && !event.altKey) {
    const key = event.key.toLowerCase();
    if (key === 'z') {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
      return;
    }
    if (key === 'y') {
      event.preventDefault();
      redo();
      return;
    }
    if (mode !== 'board') return;
    if (key === 'f') {
      event.preventDefault();
      openSearch();
      return;
    }
    if (key === 'c') {
      if (copySelection()) event.preventDefault();
    } else if (key === 'x') {
      if (copySelection()) {
        event.preventDefault();
        deleteSelection();
      }
    } else if (key === 'v') {
      pastePending = true;
      setTimeout(() => {
        if (pastePending) paste();
        pastePending = false;
      }, 40);
    } else if (key === 'd') {
      event.preventDefault();
      duplicate();
    } else if (key === 'a') {
      event.preventDefault();
      selectAll();
    } else if (key === '=' || key === '+') {
      event.preventDefault();
      zoomAround(runtime(activeId).camera.z * BOARD.zoomStep);
    } else if (key === '-') {
      event.preventDefault();
      zoomAround(runtime(activeId).camera.z / BOARD.zoomStep);
    } else if (key === '0') {
      event.preventDefault();
      zoomAround(1);
    }
    return;
  }
  if (event.altKey) return;
  const focused = document.activeElement;
  if ((event.key === 'Enter' || event.key === ' ') && focused && focused.matches('.board-card .thumb, .board-block .thumb')) {
    event.preventDefault();
    openFocusedThumb(focused);
    return;
  }
  if (event.key === 'Escape') {
    if (gesture) return;
    if (tool !== 'select') setTool('select');
    else if (selection) clearSelection();
    else {
      event.preventDefault();
      requestBack();
    }
    return;
  }
  if (mode !== 'board' && mode !== 'reading') return;
  if (mode === 'board' && event.code === 'Space') {
    event.preventDefault();
    spaceHeld = true;
    viewport.classList.add('is-space');
    return;
  }
  if (mode === 'board' && event.key === '/') {
    event.preventDefault();
    openSearch();
    return;
  }
  if (event.key === '?') {
    event.preventDefault();
    keysDialog.showModal();
    return;
  }
  if (mode === 'board' && event.shiftKey && event.code === 'Digit1') {
    event.preventDefault();
    fitView();
    return;
  }
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (mode === 'board' && arrows[event.key] && selection && selection.space === activeId) {
    event.preventDefault();
    const step = (event.shiftKey ? BOARD.nudgeBigPx : BOARD.nudgePx) / runtime(activeId).camera.z;
    nudge(arrows[event.key][0] * step, arrows[event.key][1] * step);
    return;
  }
  const entry = currentTools().find((t) => t.key === event.key.toLowerCase());
  if (entry) {
    event.preventDefault();
    setTool(entry.tool);
    return;
  }
  if ((event.key === 'Delete' || event.key === 'Backspace') && selection) {
    event.preventDefault();
    deleteSelection();
  }
});

listen(window, 'keyup', (event) => {
  if (event.code === 'Space') {
    spaceHeld = false;
    viewport.classList.remove('is-space');
  }
  if (event.key.startsWith('Arrow') && mode === 'board') commit();
});

listen(window, 'pointermove', (event) => {
  if (event.pointerType === 'touch') return;
  pointerAt = { x: event.clientX, y: event.clientY };
  const next = connectTarget(event);
  if (JSON.stringify(next) !== JSON.stringify(hoverTarget)) {
    hoverTarget = next;
    renderDots();
  }
}, { passive: true });

function openFocusedThumb(thumb) {
  const card = thumb.closest('.board-card');
  if (card && mode === 'board' && card.dataset.space === activeId) {
    const item = findItem(activeId, card.dataset.item);
    if (item) requestOpenBoard(item);
    return;
  }
  const figure = thumb.closest('.board-block');
  if (figure && mode === 'reading') {
    const block = pageMarks(focus).blocks.find((b) => b.id === figure.dataset.id);
    if (block) openBoard({ space: block.space, block, page: focus });
  }
}

backButton.addEventListener('click', requestBack);
wordmark.addEventListener('click', (event) => {
  // On the surface's own board the wordmark leads home; anywhere deeper it steps back a level.
  if (!nav.length && activeId === ROOT) return;
  event.preventDefault();
  requestBack();
});

function touchCenter(touches) {
  return { x: (touches[0].clientX + touches[1].clientX) / 2, y: (touches[0].clientY + touches[1].clientY) / 2 };
}

function touchSpread(touches) {
  return Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
}

listen(window, 
  'touchstart',
  (event) => {
    if (mode === 'travel') return;
    if (event.touches.length === 2 && drawingPointer !== null) {
      gesture = null;
      if (mode === 'board') for (const id of ['preview-link', 'preview-ink', 'preview-draw', 'preview-marquee']) clearPreview(id);
      drawingPointer = null;
    }
    if (event.touches.length === 1 && tool !== 'select' && !viewOnly) {
      touch = null;
      return;
    }
    if (event.touches.length === 2) {
      touch = { pinch: true, spread: touchSpread(event.touches), center: touchCenter(event.touches), started: false };
    } else if (event.touches.length === 1 && mode === 'board') {
      const t = event.touches[0];
      const cardEl = activeId === ROOT ? event.target.closest('.card') : null;
      const boardEl = event.target.closest('.board-card');
      touch = {
        pinch: false,
        start: { x: t.clientX, y: t.clientY },
        origin: { ...runtime(activeId).camera },
        card: cardEl ? Number(cardEl.dataset.index) : -1,
        board: boardEl && boardEl.dataset.space === activeId ? findItem(activeId, boardEl.dataset.item) : null,
        moved: false,
      };
    }
  },
  { passive: true },
);

listen(window, 
  'touchmove',
  (event) => {
    if (!touch) return;
    if (touch.pinch && event.touches.length === 2) {
      event.preventDefault();
      const spread = touchSpread(event.touches);
      const center = touchCenter(event.touches);
      const factor = spread / touch.spread;
      if (!touch.started) {
        if (mode === 'reading' && factor >= 1) return;
        if (!beginZoomGesture()) return;
        touch.started = true;
      }
      if (!zoomGesture) return;
      const id = zoomGesture.kind === 'page-out' ? ROOT : zoomGesture.kind === 'board-out' ? zoomGesture.leave.frame.child : activeId;
      const rt = runtime(id);
      rt.camera = { ...rt.camera, x: rt.camera.x + center.x - touch.center.x, y: rt.camera.y + center.y - touch.center.y };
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
      const rt = runtime(activeId);
      rt.camera = { ...rt.camera, x: touch.origin.x + dx, y: touch.origin.y + dy };
      applyCamera(activeId);
    }
  },
  { passive: false },
);

listen(window, 'touchend', (event) => {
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
  if (t.moved || mode !== 'board') return;
  if (t.card >= 0) requestOpenPage(t.card);
  else if (t.board) requestOpenBoard(t.board);
});

function headingY(heading) {
  return layout.pageTop + heading.offsetTop;
}

function buildOutline(i) {
  outline.replaceChildren();
  outlineHeadings = [...sheetEls[i].querySelectorAll(':scope > h2')];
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
  const from = window.scrollY;
  animate(MOTION.outlineScrollMs, MOTION.outlineScroll, (p) => window.scrollTo(0, lerp(from, to, p)), () => {});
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

listen(window, 'scroll', updateOutlineSpy, { passive: true });

function relayout() {
  if (mode !== 'board' && mode !== 'reading') return;
  const before = measureLayout();
  if (before !== layout.W) scaleDoc(doc, layout.W / before);
  for (const id of spaces.keys()) renderSpace(id);
  if (mode === 'reading') {
    const i = focus;
    renderPageMarks(i);
    sheetEls[i].style.height = 'auto';
    document.body.style.height = `${layout.pageTop + heights[i] + layout.L.pageBottom}px`;
    runtime(ROOT).camera = pageCamera(i, 0);
    applyCamera(ROOT);
    updateOutlineSpy();
  } else {
    doc.cards.forEach((_, i) => {
      if (i !== focus) sheetEls[i].style.height = `${layout.clipHeight}px`;
    });
    if (before !== layout.W) runtime(activeId).camera = activeId === ROOT ? rootStartCamera() : boardCamera(activeId);
    applyCamera(activeId);
  }
  mountChildren(activeId === ROOT || mode === 'reading' ? ROOT : activeId);
}

let resizeTimer = 0;
listen(window, 'resize', () => {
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
  vivid = loadMode();
  applyMode();
  storeRecords = store.records();
  const sample = storeRecords.size ? null : sampleSeed(seedPages);
  pages = sample ? pagesFrom(sample.entries) : pagesFrom(unflatten(storeRecords).pages);
  // The sample's words go in before its pages are drawn; a viewer, who cannot write, reads them from here.
  if (sample && !viewOnly) store.seedTexts(sample.texts);
  seededTexts = sample ? sample.texts : {};
  buildCards();
  await Promise.all(FACES_TO_MEASURE.map((face) => document.fonts.load(face)));
  await document.fonts.ready;
  if (destroyed) return;
  measureLayout();
  if (!storeRecords.size) {
    const first = flatten(recordsDoc(initialDoc()));
    if (!viewOnly) store.seed(diff(new Map(), first));
    storeRecords = first;
  }
  syncedRecords = new Map(storeRecords);
  doc = engineDoc(unflatten(storeRecords));
  unsubscribeStore = store.subscribe(onStoreChanges);
  root.classList.toggle('is-view-only', viewOnly);
  host.surfaceDoc = () => recordsDoc(doc);
  if (canRename && !viewOnly) {
    boardTitle.contentEditable = 'plaintext-only';
    boardTitle.spellcheck = false;
    boardTitle.title = 'Type to rename this surface';
  }
  onChange(recordsDoc(doc));
  runtime(ROOT);
  pages.forEach((_, i) => renderPageMarks(i));
  sheetEls.forEach((sheet) => {
    sheet.style.height = `${layout.clipHeight}px`;
  });
  runtime(ROOT).camera = rootStartCamera();
  applyCamera(ROOT);
  mountChildren(ROOT);
  setTool('select');
  updateChrome();
  const i = pages.findIndex((page) => page.slug === slugFromHash());
  const boardMatch = location.hash.match(/^#\/b\/([\w-]+)$/);
  if (i >= 0) {
    nav.push({ type: 'page', page: i, returnCamera: null, hash: navHash(`#/${pages[i].slug}`) });
    focus = i;
    markOpen(i, true);
    buildOutline(i);
    history.replaceState({ level: 1 }, '', navHash(`#/${pages[i].slug}`));
    enterReading();
  } else if (boardMatch && doc.spaces[boardMatch[1]]) {
    history.replaceState({ level: 0 }, '', location.pathname + location.search);
    openLocation({ space: boardMatch[1] });
  } else if (location.hash) {
    history.replaceState({ level: 0 }, '', location.pathname + location.search);
  }
  reveal();
}

start();

function destroy() {
  destroyed = true;
  cancelAnimationFrame(rafId);
  clearTimeout(syncTimer);
  if (unsubscribeStore) unsubscribeStore();
  cleanups.splice(0).forEach((undo) => undo());
  root.className = classesBefore;
  document.body.style.height = '';
  document.body.style.opacity = '';
  host.innerHTML = '';
}

return { destroy };
}
