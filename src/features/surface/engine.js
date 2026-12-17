// The surface engine: pages and boards on one zoomable surface, drawn straight into the DOM.
// mountSurface() builds it inside `host` and returns destroy(), which removes every listener it added.
// What it draws is kept in `store` (see store.ts) as flat records, so several people can edit at once.

import { locateQuote, textAnchor } from '@/lib/anchors';
import { askText, confirmAction } from '@/lib/confirm';
import { figJamEmbed, figJamLink } from '@/lib/figjam';
import { randomId } from '@/lib/ids';
import { blocksToMarkdown, fileName, pageToMarkdown, wordCount } from './export';
import { blocksFromHtml, blocksFromText } from './paste';
import { applyChanges, diff, flatten, isKnown, mergeRecord, same, unflatten } from './records';
import { asRich, attrsForTyping, fromPlain, rangeHas, rangeValue, richLength, richText, safeHref, sliceRich } from './rich';
import { colourFor, textChange } from './store';
import { caretOnEdgeLine, caretRect, offsetAtPoint, offsetsIn, pointAt, renderRich, richFromNode, selectIn, showsRich } from './text-dom';

/**
 * @param {HTMLElement} host
 * @param {{
 *   pages: object[],
 *   board?: ((ctx: any) => { cards: object[], items: object[] }) | null,
 *   title: string,
 *   markup: string,
 *   store: import('./store').SurfaceStore,
 *   readOnly?: boolean,
 *   canComment?: boolean,
 *   surfaceId?: string | null,
 *   uploadImage?: ((image: Blob) => Promise<string | null>) | null,
 *   readFigJam?: ((url: string) => Promise<{ ok: boolean, error?: string, name?: string, items?: object[], more?: boolean }>) | null,
 *   canRename?: boolean,
 *   onRename?: (name: string) => Promise<string | null>,
 *   onChange?: (doc: object) => void,
 *   goHome?: (() => void) | null,
 * }} options
 */
export function mountSurface(host, { pages: seedPages, board: seedBoard = null, title, markup, store, readOnly = false, canComment = false, surfaceId = null, uploadImage = null, readFigJam = null, canRename = false, onRename = async () => null, onChange = () => {}, goHome = null }) {
let pages = [];
let destroyed = false;
const cleanups = [];
// Things on a board with a comment pin on them: when one is drawn again (moved, sized), its pins follow.
const pinnedItems = new Set();
let pinsFrame = 0;
// The actions of a board picked between a page's paragraphs, made the first time one is picked.
let boardBlockActions = null;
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
  // A note's time on screen; one that offers an action stays long enough to reach it.
  toastMs: 2600,
  toastActionMs: 6000,
  // Following the speaker: each frame the view closes this share of the way to theirs, so it eases in and settles.
  followEase: 0.16,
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
  // A fingertip wanders a little on a tap: past this it is a drag.
  touchSlopPx: 10,
  // Held this long without moving, a finger picks without opening or writing.
  pressMs: 480,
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
  // A connector's head, along the line, in page widths; a short connector gets a smaller one, never less than half.
  arrowLength: 0.034,
  stickySize: 0.4,
  guideStep: 0.05,
  guidePx: [18, 36],
  guideArmPx: 4,
  // How close, on screen, a moved thing has to come to a guide line or its own start before it snaps there.
  snapPx: 6,
  // A FigJam board shown live: its width against the board's, and its height against its width.
  embedWidth: 1.6,
  embedAspect: 0.62,
  // The space left between what is on the board and something new set beside it.
  clearGap: 0.25,
  // How far from the pointer, on screen, the eraser reaches.
  eraserPx: 12,
  // A tape shorter than this on screen is a slip, not a strip.
  tapeMinPx: 12,
  // Tape: its width against the board's, and how many teeth its torn ends have.
  tapeWidth: 0.05,
  tapeTeeth: 4,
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
  phoneFitMax: 0.8,
  fitGapPx: 16,
  dockFullPx: 340,
  // The space kept between the tool row and zoom when they share the bottom line.
  besideZoomPx: 8,
  shortPx: 520,
  writeCloseUp: 0.62,
  writeTopPx: 96,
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
  // A sticker on a page, and the shortest tape or arrow a drag leaves, in page widths.
  stickerSize: 0.09,
  lineMin: 0.03,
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
    pageWidth: 0, side: 16, pageTop: 68, pageBottom: 112, cardRatio: 1.18,
    pad: [48, 20, 64], type: [32, 21, 17], fit: [76, 20, 92, 20], outlineGap: 0, outlineRoom: Infinity,
    buttonHeight: 40, toolSize: 40,
  },
};

const SPACE_TOOLS = [
  { tool: 'select', key: 'v', label: 'Select and move' },
  { tool: 'hand', key: 'h', label: 'Hand, drag to move around the board' },
  { tool: 'sticky', key: 's', label: 'Sticky note' },
  { tool: 'shape', key: 'r', label: 'Shape, press again to change it' },
  { tool: 'connector', key: 'l', label: 'Connector, press again for elbow, curved or straight' },
  { tool: 'text', key: 't', label: 'Text' },
  { tool: 'section', key: 'f', label: 'Section' },
  { tool: 'pen', key: 'p', label: 'Pen' },
  { tool: 'marker', key: 'm', label: 'Highlighter' },
  { tool: 'eraser', key: 'e', label: 'Eraser, drag across pen, highlighter and tape' },
  { tool: 'tape', key: 'w', label: 'Tape, drag where it goes' },
  { tool: 'sticker', key: 'k', label: 'Sticker, pick one from the row' },
  { tool: 'image', key: 'i', label: 'Image from your files', action: true },
  { tool: 'board', key: 'b', label: 'Board inside this board' },
  { tool: 'comment', key: 'c', label: 'Comment, then click where it belongs' },
];
// On a phone the dock keeps these in reach, on a board and on a page; the other tools wait behind More,
// with their names.
const PHONE_FIRST = { board: new Set(['select', 'sticky', 'shape', 'pen', 'text']), page: new Set(['select', 'insert', 'blocks']) };
const SHEET_NAMES = { hand: 'Hand', eraser: 'Eraser', tape: 'Tape', connector: 'Connector', arrow: 'Arrow', section: 'Section', pen: 'Pen', marker: 'Highlighter', sticky: 'Sticky', sticker: 'Sticker', image: 'Image', board: 'Board', comment: 'Comment', page: 'New page' };

// What someone who may only comment can pick on a board.
const COMMENT_TOOLS = [SPACE_TOOLS[0], SPACE_TOOLS[SPACE_TOOLS.length - 1]];
// The surface's own board also makes pages.
const ROOT_TOOLS = [...SPACE_TOOLS, { tool: 'page', key: 'n', label: 'New page', action: true }];

// A page's tools on a wide screen: a column at the side with the ones used most, and ⋯ for the full row along the
// bottom, which has its own way back to the column. Each browser keeps its choice.
const PAGE_SIDE = new Set(['select', 'insert', 'blocks', 'pen', 'marker', 'eraser', 'sticky', 'board']);
const PAGE_BAR_KEY = 'xdocs-page-bar';
let pageBar = (() => {
  try {
    return localStorage.getItem(PAGE_BAR_KEY) === 'full' ? 'full' : 'side';
  } catch {
    return 'side';
  }
})();

/** On a page only the block chooser and Select answer a bare key; the other tools take Alt with their letter. */
const pageNeedsAlt = (key) => mode === 'reading' && key !== '/' && key !== 'v';
const PAGE_TOOLS = [
  { tool: 'select', key: 'v', label: 'Read and select' },
  { tool: 'insert', key: '/', label: 'Insert a block', action: true },
  { tool: 'blocks', key: 'g', label: 'Select a block', action: true },
  { tool: 'pen', key: 'p', label: 'Pen on the page' },
  { tool: 'marker', key: 'm', label: 'Highlighter on the page' },
  { tool: 'arrow', key: 'l', label: 'Arrow on the page, drag from where it starts' },
  { tool: 'tape', key: 'w', label: 'Tape on the page, drag where it goes' },
  { tool: 'eraser', key: 'e', label: 'Eraser on the page' },
  { tool: 'sticky', key: 's', label: 'Sticky note on the page' },
  { tool: 'sticker', key: 'k', label: 'Sticker on the page, pick one from the row' },
  { tool: 'image', key: 'i', label: 'Image after this paragraph', action: true },
  { tool: 'board', key: 'b', label: 'Add a board after this paragraph', action: true },
];

const ICONS = {
  done: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  'back-to': '<path d="M14.5 6l-6 6 6 6"/>',
  open: '<path d="M13.5 4.5h6v6M19.5 4.5l-8 8M10 5.5H5.5v13h13V14"/>',
  style: '<circle cx="12" cy="12" r="7"/>',
  more: '<circle cx="6" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18" cy="12" r="1.6"/>',
  'to-side': '<rect x="4" y="5" width="16" height="14" rx="3"/><path d="M9.5 5v14"/>',
  undo: '<path d="M9 7 4.5 11.5 9 16M5 11.5h9a5 5 0 0 1 0 10h-3"/>',
  redo: '<path d="M15 7l4.5 4.5L15 16M19 11.5h-9a5 5 0 0 0 0 10h3"/>',
  page: '<path d="M5.5 3.5h8.2a4.8 4.8 0 0 1 4.8 4.8v12.2h-13z"/><path d="M9 10h6M9 14h4"/>',
  select: '<path d="M6.5 3.5v15.2l4.1-3.9 2.9 6.2 2.6-1.2-2.9-6.1h5.6z"/>',
  hand: '<path d="M8 13.5V6.5a1.5 1.5 0 0 1 3 0V12M11 11.5V5a1.5 1.5 0 0 1 3 0v6.5M14 11.5V6.5a1.5 1.5 0 0 1 3 0V14c0 4-2.5 6.5-6 6.5-2.6 0-4.4-1.3-5.4-3.6l-1.3-3a1.4 1.4 0 0 1 2.5-1.3L8 14"/>',
  eraser: '<path d="M8.5 19.5 3.8 14.8a1.5 1.5 0 0 1 0-2.1l8.9-8.9a1.5 1.5 0 0 1 2.1 0l5.4 5.4a1.5 1.5 0 0 1 0 2.1L12 19.5zM8 9.5l6.5 6.5M12 19.5h8"/>',
  tape: '<path d="M3.8 10.2 18.6 5.6l.6 1.6-.7 1.2.9 1.4L5.6 14.4l-.6-1.6.7-1.2z"/>',
  arrow: '<path d="M5 19 17.5 6.5M9.5 5.5h9v9"/>',
  grid: '<path d="M4.5 4.5h15v15h-15zM9.5 4.5v15M14.5 4.5v15M4.5 9.5h15M4.5 14.5h15"/>',
  insert: '<path d="M12 5v14M5 12h14"/>',
  blocks: '<circle cx="9" cy="6.5" r="1.4"/><circle cx="15" cy="6.5" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="17.5" r="1.4"/><circle cx="15" cy="17.5" r="1.4"/>',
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
  'write-up': '<path d="M5.5 3.5h8.5a4.5 4.5 0 0 1 4.5 4.5v12.5h-13z"/><path d="M8.5 9.5h7M8.5 13h7M8.5 16.5h4"/>',
  remove: '<path d="M5 7h14M10 4.5h4M7 7l1 12.5h8L17 7"/>',
  rename: '<path d="M4.5 19.5h4.2L19 9.2 14.8 5 4.5 15.3z"/><path d="M12.6 7.2l4.2 4.2"/>',
  comment: '<path d="M4.5 5.5h15v10h-8.5l-4.5 4v-4h-2z"/>',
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

const PALETTE = ['ink', 'lemon', 'sand', 'tangerine', 'coral', 'rose', 'lilac', 'sky', 'ocean', 'mint', 'forest', 'slate'];
const PALETTE_NAMES = { ink: 'Ink', lemon: 'Lemon', sand: 'Sand', tangerine: 'Tangerine', coral: 'Coral', rose: 'Rose', lilac: 'Lilac', sky: 'Sky', ocean: 'Ocean', mint: 'Mint', forest: 'Forest', slate: 'Slate' };
/** A colour of one's own, from the wheel, is kept as its hex value. */
const isOwnColour = (key) => typeof key === 'string' && /^#[0-9a-f]{6}$/i.test(key);
const colourName = (key) => (isOwnColour(key) ? `Your colour ${key.toUpperCase()}` : PALETTE_NAMES[key] || key);
const COLOURED = new Set(['sticky', 'shape', 'section', 'ink']);
// Stickers are drawn in xDocs' own hand: flat colours, one ink outline, cut out with a white edge (see .sticker svg).
const STICKERS = {
  plus: { label: '+1', art: '<rect x="6" y="9" width="36" height="30" rx="9" fill="#4fb3ff" stroke="#141414" stroke-width="2.5"/><path d="M14 24h9M18.5 19.5v9M28 20l4-2.5V31" fill="none" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"/>' },
  yes: { label: 'Yes', art: '<path d="M15 21h-6v17h6zM15 22l6.5-11c1.5-2.6 5.5-1.6 5.3 1.4L26.4 19H36a3.6 3.6 0 0 1 3.5 4.4l-2.8 11.7A3.6 3.6 0 0 1 33.2 38H15z" fill="#ffe14d" stroke="#141414" stroke-width="2.5" stroke-linejoin="round"/>' },
  no: { label: 'No', art: '<g transform="rotate(180 24 24)"><path d="M15 21h-6v17h6zM15 22l6.5-11c1.5-2.6 5.5-1.6 5.3 1.4L26.4 19H36a3.6 3.6 0 0 1 3.5 4.4l-2.8 11.7A3.6 3.6 0 0 1 33.2 38H15z" fill="#ff8c42" stroke="#141414" stroke-width="2.5" stroke-linejoin="round"/></g>' },
  heart: { label: 'Love it', art: '<path d="M24 40 8.6 25.2a9.3 9.3 0 0 1 13.1-13.1L24 14.4l2.3-2.3a9.3 9.3 0 0 1 13.1 13.1z" fill="#ff5d73" stroke="#141414" stroke-width="2.5" stroke-linejoin="round"/><path d="M13 19.5a4.5 4.5 0 0 1 4.5-3.5" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/>' },
  star: { label: 'Star', art: '<path d="m24 5.5 5.4 11.6 12.7 1.5-9.4 8.7 2.6 12.5L24 33.5l-11.3 6.3 2.6-12.5-9.4-8.7 12.7-1.5z" fill="#ffe14d" stroke="#141414" stroke-width="2.5" stroke-linejoin="round"/>' },
  check: { label: 'Done', art: '<circle cx="24" cy="24" r="17" fill="#38d996" stroke="#141414" stroke-width="2.5"/><path d="m15.5 24.5 6 6 11-12" fill="none" stroke="#fff" stroke-width="4" stroke-linejoin="round"/>' },
  question: { label: 'Question', art: '<circle cx="24" cy="24" r="17" fill="#b49bff" stroke="#141414" stroke-width="2.5"/><path d="M18.5 19.5a5.5 5.5 0 1 1 8 4.9c-1.6.8-2.5 2-2.5 3.6v1" fill="none" stroke="#fff" stroke-width="3.5"/><rect x="22.2" y="32" width="3.6" height="3.6" fill="#fff"/>' },
  wow: { label: 'Wow', art: '<circle cx="24" cy="24" r="17" fill="#ff8c42" stroke="#141414" stroke-width="2.5"/><path d="M24 13v13" stroke="#fff" stroke-width="4"/><rect x="22" y="30" width="4" height="4" fill="#fff"/>' },
  fire: { label: 'On fire', art: '<path d="M24 42c-8 0-13-5.4-13-12.2 0-6.4 5-10.3 6.4-16.3 3.4 2.3 4.4 5.5 4.4 8.2C24.5 17 26 11 31 6c.6 7.5 6 11.6 6 19.6C37 34.6 32 42 24 42z" fill="#ff8c42" stroke="#141414" stroke-width="2.5" stroke-linejoin="round"/><path d="M24 39c-3.6 0-6-2.4-6-5.6 0-3.4 3-5 3.8-8.6 2.4 1.6 2.6 3.6 2.6 5 1.2-1.6 2.4-3 3.8-4.4.6 2.4 2 4.2 2 7.8 0 3.4-2.6 5.8-6.2 5.8z" fill="#ffe14d"/>' },
  party: { label: 'Party', art: '<path d="M7 41 17 15l16 16z" fill="#b49bff" stroke="#141414" stroke-width="2.5" stroke-linejoin="round"/><path d="M12.5 27.5 20.5 35.5M15 21l12 12" stroke="#fff" stroke-width="2.5"/><path d="M27 9v5M37 12l-3.5 3.5M40 22h-5" stroke="#141414" stroke-width="2.5"/><rect x="31" y="5" width="4" height="4" fill="#ff5d73"/><rect x="38" y="16" width="4" height="4" fill="#4fb3ff"/><rect x="23" y="18" width="3.5" height="3.5" fill="#ffe14d"/>' },
  idea: { label: 'Idea', art: '<path d="M24 6a12 12 0 0 0-7 21.8c1.2.9 2 2.4 2 3.9V33h10v-1.3c0-1.5.8-3 2-3.9A12 12 0 0 0 24 6z" fill="#ffe14d" stroke="#141414" stroke-width="2.5" stroke-linejoin="round"/><path d="M19 33h10v4.5a3 3 0 0 1-3 3h-4a3 3 0 0 1-3-3z" fill="#8d97a8" stroke="#141414" stroke-width="2.5" stroke-linejoin="round"/><path d="M20.5 16.5a5 5 0 0 1 4-3" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/>' },
  eyes: { label: 'Looking', art: '<ellipse cx="16" cy="24" rx="9" ry="12.5" fill="#fff" stroke="#141414" stroke-width="2.5"/><ellipse cx="32" cy="24" rx="9" ry="12.5" fill="#fff" stroke="#141414" stroke-width="2.5"/><circle cx="19" cy="27" r="4" fill="#141414"/><circle cx="35" cy="27" r="4" fill="#141414"/>' },
  rocket: { label: 'Ship it', art: '<path d="M24 5c6 4.5 9 11.5 9 19.5V32H15v-7.5C15 16.5 18 9.5 24 5z" fill="#fff" stroke="#141414" stroke-width="2.5" stroke-linejoin="round"/><path d="M15 24.5 9 31v5l6-4zM33 24.5l6 6.5v5l-6-4z" fill="#ff5d73" stroke="#141414" stroke-width="2.5" stroke-linejoin="round"/><circle cx="24" cy="19" r="4" fill="#4fb3ff" stroke="#141414" stroke-width="2.5"/><path d="M19.5 32h9l-1.5 6-3 4-3-4z" fill="#ff8c42" stroke="#141414" stroke-width="2.5" stroke-linejoin="round"/>' },
};
const RESIZABLE = new Set(['sticky', 'shape', 'section', 'board', 'image', 'sticker', 'embed']);
const CONNECTABLE = new Set(['sticky', 'shape', 'text', 'board', 'image', 'sticker']);
const SHAPE_KINDS = ['rect', 'rounded', 'ellipse', 'diamond', 'triangle', 'slant'];
const CONNECTOR_STYLES = ['elbow', 'curve', 'straight'];
const HEAD_KINDS = ['end', 'both', 'none'];
// Black and white is xDocs' own look; colour is the choice someone makes, kept only once they make it.
const MODE_KEY = 'xdocs-colour';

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
const guides = element('div', 'guides');
guides.setAttribute('aria-hidden', 'true');
viewport.prepend(guides);
const backButton = host.querySelector('.back');
const emptyState = host.querySelector('.empty-board');
const wordmark = host.querySelector('.wordmark');
const outline = host.querySelector('.outline');
const toolbar = host.querySelector('.toolbar');
const toolTray = element('div', 'tool-tray');
toolTray.hidden = true;
toolbar.after(toolTray);
const toolSheet = element('div', 'tool-sheet');
toolSheet.hidden = true;
toolSheet.setAttribute('role', 'group');
toolSheet.setAttribute('aria-label', 'More tools');
toolTray.after(toolSheet);
const selectionBar = host.querySelector('.selection-bar');
const zoomControl = host.querySelector('.zoom-control');
const historyControl = host.querySelector('.history');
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
// Reading, the words at the top of the screen and where they stood (noteReadingTop), for a resize to keep.
let readingTop = null;
let readingTopFrame = 0;
let nav = [];
let tool = 'select';
let shapeKind = 'rect';
let connectorStyle = 'elbow';
let selection = null;
let gesture = null;
let zoomGesture = null;
let touch = null;
// The + beside a page's block (made on first use) and the block the pointer is over.
let insertButton = null;
let hoverBlock = null;
// The handle beside it, and the blocks picked on the open page: { i, ids, anchor }.
let blockGrip = null;
let blockPick = null;
let ignoreNextPop = false;
let rafId = 0;
let outlineHeadings = [];
let vivid = false;
let spaceHeld = false;
let clipboard = null;
let pointerAt = null;
let hoverTarget = null;
let viewOnly = readOnly;
const toolColours = { sticky: 'lemon', shape: 'sky', section: 'mint', pen: 'ink', marker: 'lemon', tape: 'lemon', arrow: 'ink' };
// Pen and highlighter lines come thin or thick; thin unless chosen.
const toolSizes = { pen: 'thin', marker: 'thin' };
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

// A page's words: its title and each text block are shared texts with inline styles, keyed `page/block`.
const textKey = (page, blockId) => `${page.slug}/${blockId}`;
let seededTexts = {};
const richOf = (key) => {
  const stored = store.readRich(key);
  return stored.length ? stored : asRich(seededTexts[key] || '');
};
const wordsOf = (key) => richText(richOf(key));
const titleOf = (page) => wordsOf(textKey(page, 'title')) || page.title;
/** The line under a page's title: what was typed into it, or what the page came with. */
const metaOf = (page) => (richOf(textKey(page, 'meta')).length ? wordsOf(textKey(page, 'meta')) : page.meta || '');
/** A page's head is its title and the line under it: written like any text, but not blocks. */
const isHead = (id) => id === 'title' || id === 'meta';
// Blocks that hold words. `list` and `rows` are the sample's first, fixed kinds, drawn as they were.
const TEXT_KINDS = new Set(['h', 'p', 'bullet', 'number', 'todo', 'quote', 'code', 'callout']);
const LIST_KINDS = new Set(['bullet', 'number', 'todo']);
const MAX_INDENT = 4;
const PLACEHOLDERS = {
  title: 'Untitled',
  meta: 'A line under the title',
  p: 'Write, or press / for blocks',
  h: 'Heading',
  bullet: 'List',
  number: 'List',
  todo: 'To-do',
  quote: 'Quote',
  code: 'Code',
  callout: 'Callout',
};
const indentOf = (block) => clamp(Math.round(Number(block.indent) || 0), 0, MAX_INDENT);
const levelOf = (block) => clamp(Math.round(Number(block.level) || 1), 1, 3);

function textElement(tag, className, page, id, placeholder) {
  const el = element(tag, className);
  el.dataset.text = id;
  el.dataset.hint = placeholder;
  const fallback = id === 'title' ? page.title : id === 'meta' ? page.meta || '' : '';
  renderRich(el, isHead(id) && !richOf(textKey(page, id)).length ? fromPlain(fallback) : richOf(textKey(page, id)));
  return el;
}

function blockElements(page) {
  const nodes = [];
  const add = (node, id) => {
    node.dataset.block = id;
    nodes.push(node);
  };
  add(textElement('h1', '', page, 'title', PLACEHOLDERS.title), 'title');
  add(textElement('p', 'meta', page, 'meta', PLACEHOLDERS.meta), 'meta');
  // Numbers count up through a run of numbered items at one depth; anything else at that depth starts again.
  const counters = [];
  for (const block of page.blocks) {
    const indent = indentOf(block);
    if (block.kind === 'number') {
      counters.length = indent + 1;
      counters[indent] = (counters[indent] || 0) + 1;
    } else if (LIST_KINDS.has(block.kind)) counters.length = indent;
    else counters.length = 0;
    const hint = PLACEHOLDERS[block.kind];
    if (block.kind === 'h') {
      add(textElement(`h${levelOf(block) + 1}`, '', page, block.id, hint), block.id);
    } else if (block.kind === 'p') {
      add(textElement('p', '', page, block.id, hint), block.id);
    } else if (LIST_KINDS.has(block.kind)) {
      const item = element('div', `li is-${block.kind}`);
      item.style.setProperty('--indent', String(indent));
      item.dataset.depth = String(indent);
      if (block.kind === 'todo') {
        const check = element('button', 'check');
        check.type = 'button';
        check.tabIndex = -1;
        check.setAttribute('role', 'checkbox');
        check.setAttribute('aria-checked', String(Boolean(block.done)));
        check.setAttribute('aria-label', 'Done');
        check.disabled = viewOnly;
        item.classList.toggle('is-done', Boolean(block.done));
        item.append(check);
      } else {
        const marker = element('span', 'marker', block.kind === 'number' ? `${counters[indent]}.` : '');
        marker.setAttribute('aria-hidden', 'true');
        item.append(marker);
      }
      item.append(textElement('div', 'li-text', page, block.id, hint));
      add(item, block.id);
    } else if (block.kind === 'quote') {
      add(textElement('blockquote', '', page, block.id, hint), block.id);
    } else if (block.kind === 'code') {
      const pre = element('pre');
      pre.append(textElement('code', '', page, block.id, hint));
      add(pre, block.id);
    } else if (block.kind === 'callout') {
      const box = element('div', 'callout');
      const mark = element('span', 'callout-mark');
      mark.setAttribute('aria-hidden', 'true');
      box.append(mark, textElement('div', 'callout-text', page, block.id, hint));
      add(box, block.id);
    } else if (block.kind === 'divider') {
      add(element('hr'), block.id);
    } else if (block.kind === 'image') {
      // A picture between paragraphs, at its own shape, never wider than the page's words or than itself.
      const figure = element('figure', 'image-block');
      const w = Number(block.w) || 4;
      const h = Number(block.h) || 3;
      figure.style.setProperty('--ratio', `${w} / ${h}`);
      figure.style.setProperty('--natural', `${w}px`);
      const img = element('img');
      img.alt = typeof block.alt === 'string' ? block.alt : '';
      img.draggable = false;
      img.decoding = 'async';
      if (typeof block.src === 'string') img.src = block.src;
      figure.append(img);
      add(figure, block.id);
    } else if (block.kind === 'table') {
      add(tableElement(page, block), block.id);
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
  // A page with nothing written yet shows its prompt without being clicked first.
  const texts = nodes.filter((node) => node.dataset.block !== 'title' && node.dataset.block !== 'meta');
  if (texts.length === 1 && texts[0].matches('p') && !texts[0].textContent) texts[0].classList.add('is-lonely');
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

/** Draws a page's blocks again after its structure changed, keeping the caret and selection where they were. */
function fillSheet(i) {
  const sheet = sheetEls[i];
  const activeEl = sheet.contains(document.activeElement) ? document.activeElement : null;
  const active = activeEl && activeEl.dataset.text;
  const range = active ? offsetsIn(activeEl) : null;
  for (const el of sheet.querySelectorAll(':scope > [data-block]')) el.remove();
  sheet.prepend(...blockElements(pages[i]));
  setLabel(i);
  if (mode === 'reading' && focus === i) {
    setWritable(i, true);
    buildOutline(i);
  }
  renderPageMarks(i);
  const again = active && textElementOf(i, active);
  if (again) {
    again.focus({ preventScroll: true });
    selectIn(again, range ? range.start : 0, range ? range.end : 0);
  }
  if (i === focus) {
    syncInsertButton();
    markPicked();
  }
}

function buildCards() {
  pages.forEach((page, i) => {
    const card = element('a', 'card');
    card.href = `#/${page.slug}`;
    card.dataset.index = String(i);
    card.setAttribute('aria-label', `Open ${titleOf(page) || 'the untitled page'}`);
    card.draggable = false;
    const lift = element('div', 'lift');
    const sheet = buildSheet(page);
    sheet.setAttribute('aria-hidden', 'true');
    lift.append(sheet);
    card.append(lift);

    const label = element('div', 'label');
    label.setAttribute('aria-hidden', 'true');
    label.append(element('span', `t${titleOf(page).trim() ? '' : ' is-untitled'}`, titleOf(page).trim() || UNTITLED), element('span', 'm', metaOf(page)));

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

/** The name under a page's card, and the card's name for screen readers. */
function setLabel(i) {
  const name = titleOf(pages[i]).trim();
  const t = labelEls[i].firstChild;
  t.textContent = name || UNTITLED;
  t.classList.toggle('is-untitled', !name);
  const line = labelEls[i].querySelector('.m');
  if (line) line.textContent = metaOf(pages[i]);
  if (cardEls[i].hasAttribute('href')) cardEls[i].setAttribute('aria-label', `Open ${name || 'the untitled page'}`);
  if (focus === i) nameTab();
}

/** The browser tab says where you are: the page or board, then the surface. */
function nameTab() {
  const surface = (doc && spaceData(ROOT).title) || title;
  const page = focus >= 0 && pages[focus] ? titleOf(pages[focus]).trim() || UNTITLED : null;
  const board = activeId !== ROOT && doc && doc.spaces[activeId] ? doc.spaces[activeId].title || 'Board' : null;
  // A page named like its surface is said once.
  const parts = [page && mode === 'reading' ? page : board, surface, 'xDocs'].filter(Boolean);
  document.title = parts.filter((part, i) => part !== parts[i - 1]).join(' · ');
}

function setHover(i, on) {
  const active = on && mode === 'board' && activeId === ROOT && tool === 'select' && !gesture;
  cardEls[i].classList.toggle('is-hover', active);
  labelEls[i].classList.toggle('is-hover', active);
}

// The page's own measures go on the root element for the stylesheet; they leave with the surface, so the next
// screen never inherits them.
const rootVars = new Set();
function setRootVar(name, value) {
  root.style.setProperty(name, value);
  rootVars.add(name);
}

function measureLayout() {
  const vw = root.clientWidth;
  const vh = window.innerHeight;
  const kind = vw < 720 ? 'phone' : vw < 1200 ? 'tablet' : 'desktop';
  const L = LAYOUTS[kind];
  // A phone reads a page edge to edge, its words on the same edge as the header's.
  const W = kind === 'phone' ? vw : Math.min(L.pageWidth, vw - 2 * L.side);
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
    '--page-top': `${L.pageTop}px`,
    '--lift-px': `${MOTION.hoverLiftPx}px`,
    '--block-h': `${Math.round(W * PAGE_MARKS.blockHeight)}px`,
    '--page-sticky': `${Math.round(W * PAGE_MARKS.stickySize)}px`,
  };
  for (const [name, value] of Object.entries(vars)) setRootVar(name, value);

  sheetEls.forEach((sheet, i) => {
    if (cardEls[i].style.display === 'none') return;
    sheet.style.height = 'auto';
    heights[i] = sheet.offsetHeight;
  });

  const pageLeft = Math.round((vw - W) / 2);
  const outlineFits = kind === 'desktop' && vw - (pageLeft + W) >= L.outlineRoom;
  setRootVar('--outline-left', `${pageLeft + W + L.outlineGap}px`);
  // Where an open page stands: its tools keep beside its left edge, level with its top.
  setRootVar('--page-left', `${pageLeft}px`);
  setRootVar('--page-top', `${L.pageTop}px`);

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

/**
 * A template's board: its own layout of cards and items, in units of the page width, with boards inside it and
 * boards and notes on its pages. Every id is fixed, so two screens seeding the same new surface write the same
 * records.
 */
function templateDoc() {
  const W = layout.W;
  const G = Math.round(W * BOARD.gap);
  const top = Math.round(W * BOARD.titleHeight);
  const spaces = {};
  const pageMarks = {};
  const marksOf = (slug) => (pageMarks[slug] ||= { ink: [], stickies: [], blocks: [] });
  const frame = () => ({ x: 0, y: 0, w: W * BOARD.emptyBounds[0], h: W * BOARD.emptyBounds[1] });
  // A connector's end: a sticky by its short name (the first templates), a card ({ card }), or any item made here.
  const end = (ref) => (typeof ref === 'string' ? { item: `s-${ref}` } : ref.card !== undefined ? { card: ref.card } : { item: ref.id });
  const ctx = {
    W,
    G,
    top,
    card: (col, row = 0) => ({ x: G + col * (W + G), y: top + G + row * (layout.clipHeight + G * 3) }),
    sticky: (id, x, y, text, color, scale = 1) => ({ id: `s-${id}`, type: 'sticky', x, y, size: W * BOARD.stickySize * scale, text, color }),
    section: (id, x, y, w, h, label, color) => ({ id: `f-${id}`, type: 'section', x, y, w, h, label, color }),
    shape: (id, x, y, w, h, shape, text, color) => ({ id: `r-${id}`, type: 'shape', shape, x, y, w, h, text, color }),
    text: (id, x, y, text, size = 'm') => ({ id: `t-${id}`, type: 'text', x, y, text, fs: BOARD.textSizes[size] }),
    sticker: (id, kind, x, y, tilt = 0, scale = 1) => ({ id: `m-${id}`, type: 'sticker', kind, x, y, size: W * BOARD.stickerSize * scale, tilt }),
    tape: (id, from, to, color = 'lemon') => ({ id: `k-${id}`, type: 'ink', kind: 'tape', points: [from, to], color }),
    pen: (id, points, color = 'ink', { kind = 'pen', thick = false } = {}) => ({ id: `k-${id}`, type: 'ink', kind, points, color, ...(thick ? { size: 'thick' } : {}) }),
    link: (id, from, to, { style = 'straight', heads, label = '' } = {}) => ({ id: `l-${id}`, type: 'link', style, from: end(from), to: end(to), label, ...(heads ? { heads } : {}) }),
    /** A board inside the board: its items are laid out by `build` in its own space, inside the frame it opens on. */
    board: (id, x, y, w, h, title, build) => {
      spaces[`b-${id}`] = { id: `b-${id}`, title, items: build ? build(ctx) : [], frame: frame() };
      return { id: `i-${id}`, type: 'board', x, y, w, h, space: `b-${id}`, title };
    },
    /** A board between a page's paragraphs, after its block number `after` (counted from 1, as written). */
    pageBoard: (slug, after, id, title, build) => {
      spaces[`b-${id}`] = { id: `b-${id}`, title, items: build ? build(ctx) : [], frame: frame() };
      marksOf(slug).blocks.push({ id: `o-${id}`, after: `b${after}`, space: `b-${id}`, title });
    },
    /** A note stuck on a page beside its block number `block`, `dx` and `dy` from the block's top left. */
    pageNote: (slug, block, id, text, color, dx, dy) => {
      marksOf(slug).stickies.push({ id: `s-${id}`, block: `b${block}`, dx, dy, text, color });
    },
  };
  const laid = seedBoard(ctx);
  return {
    width: W,
    cards: pages.map((_, i) => laid.cards[i] || ctx.card(i)),
    spaces: { [ROOT]: { id: ROOT, title, items: laid.items }, ...spaces },
    pageMarks,
  };
}

function initialDoc() {
  const W = layout.W;
  if (!pages.length) return { width: W, cards: [], spaces: { [ROOT]: { id: ROOT, title, items: [] } }, pageMarks: {} };
  if (seedBoard) return templateDoc();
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

/** Where a page is now, by its slug: other people's pages coming and going move it in the list. */
function pageIndexOf(slug) {
  return pages.findIndex((page) => page.slug === slug);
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
    if (space.frame) space.frame = { x: s(space.frame.x), y: s(space.frame.y), w: s(space.frame.w), h: s(space.frame.h) };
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

// How a template writes its blocks: one key per block, holding its words.
const SEED_KINDS = [
  ['h', 'h', 1],
  ['h2', 'h', 2],
  ['h3', 'h', 3],
  ['p', 'p'],
  ['bullet', 'bullet'],
  ['number', 'number'],
  ['todo', 'todo'],
  ['quote', 'quote'],
  ['callout', 'callout'],
];

/** A template's pages as records, and the words that go with them. */
function sampleSeed(sample) {
  const texts = {};
  const entries = sample.map((page) => {
    texts[`${page.slug}/title`] = page.title;
    if (page.meta) texts[`${page.slug}/meta`] = page.meta;
    const blocks = page.blocks.flatMap((block, n) => {
      const id = `b${n + 1}`;
      for (const [key, kind, level] of SEED_KINDS) {
        if (!(key in block)) continue;
        if (block[key]) texts[`${page.slug}/${id}`] = block[key];
        return [{ id, kind, ...(level ? { level } : {}), ...(kind === 'todo' ? { done: Boolean(block.done) } : {}) }];
      }
      if ('divider' in block) return [{ id, kind: 'divider' }];
      if (block.table) {
        const { header = true, rows: cells } = block.table;
        const width = Math.max(...cells.map((row) => row.length));
        const table = { id, kind: 'table', header, rows: cells.map((_, r) => ({ id: `r${r + 1}` })), cols: Array.from({ length: width }, (_, c) => ({ id: `c${c + 1}`, w: 1 })) };
        cells.forEach((row, r) => row.forEach((cell, c) => cell && (texts[`${page.slug}/${id}:r${r + 1}:c${c + 1}`] = cell)));
        return [table];
      }
      if (block.list) {
        return block.list.map((item, k) => {
          texts[`${page.slug}/${id}-${k + 1}`] = item;
          return { id: `${id}-${k + 1}`, kind: 'number' };
        });
      }
      // The readings: a two-column table without a header row.
      const table = { id, kind: 'table', header: false, rows: block.rows.map((_, r) => ({ id: `r${r + 1}` })), cols: [{ id: 'c1', w: 1 }, { id: 'c2', w: 1.5 }] };
      block.rows.forEach((cells, r) => cells.forEach((cell, c) => (texts[`${page.slug}/${id}:r${r + 1}:c${c + 1}`] = cell)));
      return [table];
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

// Pages made before titles had a placeholder were named this; they open ready to be named too.
const OLD_UNTITLED = 'Untitled page';
// The name the server gives a new surface (surface-actions.ts).
const NEW_SURFACE_TITLE = 'Untitled surface';
const UNTITLED = 'Untitled';

function createPage() {
  if (viewOnly) return;
  const id = newId('p');
  const centre = toWorld(ROOT, layout.vw / 2, layout.vh / 2);
  const k = CANON / layout.W;
  editPages((next) => {
    next.pages.push({ id, title: '', meta: '', blocks: [{ id: newId('b'), kind: 'p' }] });
    next.cards[id] = { x: toThousandths((centre.x - layout.W / 2) * k), y: toThousandths((centre.y - layout.clipHeight / 2) * k) };
  });
  const i = pages.findIndex((page) => page.slug === id);
  if (i >= 0) {
    fillSheet(i);
    select(ROOT, [`card:${i}`]);
  }
}

/**
 * Stickies written up as a page: a bullet for each, read in rows from the top and left to right, on a new
 * page under them, named after the section they share and joined to it. The page opens to be finished.
 */
function writeUp() {
  if (viewOnly || activeId !== ROOT) return;
  const notes = selectedItems().filter((it) => it.type === 'sticky');
  if (!notes.length) return;
  const row = layout.W * BOARD.stickySize * 0.5;
  const ordered = [...notes].sort((a, b) => Math.round(a.y / row) - Math.round(b.y / row) || a.x - b.x);
  const lines = ordered.map((it) => String(it.text || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  const inside = (box) => notes.every((it) => it.x >= box.x && it.y >= box.y && it.x + it.size <= box.x + box.w && it.y + it.size <= box.y + box.h);
  const home = spaceData(ROOT).items.find((it) => it.type === 'section' && inside(it));
  const name = home ? String(home.label || '').trim() : '';
  const rects = [...(home ? [itemRect(ROOT, home)] : []), ...notes.map((it) => itemRect(ROOT, it))];
  const left = Math.min(...rects.map((r) => r.x));
  const below = Math.max(...rects.map((r) => r.y + r.h)) + layout.W * BOARD.gap;
  const id = newId('p');
  const blocks = (lines.length ? lines : ['']).map(() => ({ id: newId('b'), kind: 'bullet' }));
  const k = CANON / layout.W;
  store.group(() => {
    if (name) store.insertRich(`${id}/title`, 0, [[name]]);
    lines.forEach((line, n) => store.insertRich(`${id}/${blocks[n].id}`, 0, [[line]]));
    editPages((next) => {
      next.pages.push({ id, title: name, meta: '', blocks });
      next.cards[id] = { x: toThousandths(left * k), y: toThousandths(below * k) };
      if (home && next.spaces[ROOT]) next.spaces[ROOT].items.push({ id: newId('l'), type: 'link', style: 'elbow', from: { item: home.id }, to: { page: id }, label: '' });
    });
  });
  const i = pages.findIndex((page) => page.slug === id);
  if (i < 0) return;
  fillSheet(i);
  clearSelection();
  requestOpenPage(i);
}

function deletePages(indexes) {
  const ids = new Set(indexes.map((i) => pages[i] && pages[i].slug).filter(Boolean));
  if (!ids.size || viewOnly) return;
  const gone = indexes.map((i) => pages[i]).filter(Boolean);
  store.group(() => {
    for (const page of gone) {
      store.dropText(textKey(page, 'title'));
      store.dropText(textKey(page, 'meta'));
      for (const block of page.blocks) blockTextKeys(page, block).forEach((key) => store.dropText(key));
    }
    deletePageRecords(ids);
  });
}

function deletePageRecords(ids) {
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
    // A page someone else took away while this person reads it keeps its place until they are back on the board.
    if (heldPages?.has(page.slug) && doc?.cards?.[i]) return { x: (doc.cards[i].x * CANON) / layout.W, y: (doc.cards[i].y * CANON) / layout.W };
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

/**
 * While someone reads a page, pages that came or went wait for the board: the open page is never taken down under
 * them. Until then the page records (each page's place in the order) and every record of a page that came or went
 * are left to whoever changed them, and everything else arrives and is written as usual.
 */
let heldPages = null;
/** Words of texts someone else just deleted, as this screen showed them (store.onText), until the next redraw. */
const droppedWords = new Map();
const PAGE_PARTS = new Set(['block', 'row', 'col', 'card', 'mark']);
const held = (key) => {
  if (!heldPages) return false;
  const [type, page] = key.split('/', 2);
  return type === 'page' || (PAGE_PARTS.has(type) && heldPages.has(page));
};
const owned = (key) => isKnown(key) && !parkedKeys.has(key) && !held(key);
let boardWait = 0;
function waitForBoard() {
  if (boardWait) return;
  boardWait = window.setInterval(() => {
    if (destroyed || (heldPages && mode !== 'board')) {
      if (destroyed) window.clearInterval(boardWait);
      return;
    }
    window.clearInterval(boardWait);
    boardWait = 0;
    remoteDirty = true;
    scheduleSync();
  }, MOTION.remoteSyncMs * 4);
}

function commit() {
  const now = flatten(recordsDoc(doc), syncedRecords);
  const lost = [];
  // Someone else may have changed a record since this screen last drew it (a move that arrived while this person
  // was writing on the same sticky, say). Only the fields this person changed are written over theirs.
  const merged = diff(syncedRecords, now, owned).flatMap((change) => {
    const current = storeRecords.get(change.key);
    // Someone deleted it while this person was still writing on it or moving it: it stays deleted, and is offered
    // back with Undo, rather than coming back on its own without what went with it.
    if (change.before !== undefined && change.after !== undefined && current === undefined) {
      lost.push(change);
      return [];
    }
    const after = mergeRecord(change.before, change.after, current);
    return [after === change.after ? change : { key: change.key, before: current, after }];
  });
  if (lost.length) {
    offerBack(lost, now);
    remoteDirty = true;
  }
  // A value the store already holds (an undo that has not been drawn yet, say) is never written again:
  // writing it would be a step of its own and would cost the redo after it.
  const changes = merged.filter((change) => !same(storeRecords.get(change.key), change.after));
  for (const [key, value] of syncedRecords) if (!now.has(key) && !owned(key)) now.set(key, value);
  syncedRecords = now;
  host.lastCommitSize = changes.length;
  if (!changes.length || viewOnly) return;
  applyChanges(storeRecords, changes);
  store.apply(changes);
  const fresh = newTextKeys(changes);
  if (fresh.length) store.ensureTexts(fresh);
  onChange(recordsDoc(doc));
  if (remoteDirty) scheduleSync();
}

/** Who else is here, for a note about what someone did: their name when there is one other person, else Someone. */
function someoneElse() {
  const names = [...new Set(peers.map((peer) => peer.name).filter(Boolean))];
  return names.length === 1 ? names[0] : 'Someone';
}

const NOUNS = { sticky: 'sticky', shape: 'shape', text: 'text', section: 'section', board: 'board', link: 'connector', image: 'image', ink: 'drawing', sticker: 'sticker', embed: 'embed' };

/**
 * Things someone else deleted while this person was writing on them or moving them (`lost`, as this person left
 * them, their words included) are offered back with Undo, together with what went with them: the connectors on
 * them, and a board's own contents. `drawn` is every record as this screen still shows it.
 */
function offerBack(lost, drawn) {
  const back = new Map(lost.map((change) => [change.key, change.after]));
  const gone = (key) => !storeRecords.has(key);
  const withSpace = (spaceId) => {
    for (const [key, value] of drawn) {
      if (!gone(key) || back.has(key)) continue;
      if (key === `space/${spaceId}`) back.set(key, value);
      else if (key.startsWith(`item/${spaceId}/`)) {
        back.set(key, value);
        if (value.type === 'board') withSpace(value.space);
      }
    }
  };
  for (const change of lost) {
    const [type, spaceId, id] = change.key.split('/');
    if (type !== 'item') continue;
    for (const [key, value] of drawn) {
      const end = (side) => value[side] && value[side].item === id;
      if (key.startsWith(`item/${spaceId}/`) && value.type === 'link' && (end('from') || end('to')) && gone(key)) back.set(key, value);
    }
    if (change.after.type === 'board') withSpace(change.after.space);
  }
  const kind = lost.length === 1 ? NOUNS[lost[0].after.type] ?? (lost[0].key.startsWith('mark/') ? 'sticky' : '') : '';
  const what = lost.length > 1 ? 'what you were changing' : kind ? `this ${kind}` : 'this';
  say(`${someoneElse()} deleted ${what}`, { label: 'Undo', run: () => bringBack(back) });
}

/** Writes records back as they were, in one step of undo, and draws them. */
function bringBack(records) {
  if (viewOnly) return;
  const changes = [...records].filter(([key]) => !storeRecords.has(key)).map(([key, after]) => ({ key, before: undefined, after }));
  if (!changes.length) return;
  applyChanges(storeRecords, changes);
  store.apply(changes);
  remoteDirty = true;
  scheduleSync();
}

/** The texts that new pages, blocks, rows and columns need, so they exist before anyone types in them. */
function newTextKeys(changes) {
  const keys = [];
  for (const change of changes) {
    if (change.before !== undefined || change.after === undefined) continue;
    const [type, pageId, blockId] = change.key.split('/');
    const page = pages.find((entry) => entry.slug === pageId);
    if (!page) continue;
    if (type === 'page') keys.push(textKey(page, 'title'), textKey(page, 'meta'));
    else if (type === 'block' || type === 'row' || type === 'col') {
      const block = page.blocks.find((entry) => entry.id === blockId);
      if (block) keys.push(...blockTextKeys(page, block));
    }
  }
  return keys;
}

function onStoreChanges(changes) {
  applyChanges(storeRecords, changes);
  remoteDirty = true;
  scheduleSync();
}

// Someone else's change waits while this person is mid-gesture or typing, then lands whole.
// Writing a page's own words does not hold back other people's changes: the page redraws around the caret.
// A note or a board's name on a page is redrawn whole, so writing on one waits like writing on the board.
const writingOnPage = () => {
  const active = document.activeElement;
  return Boolean(active && active.closest && active.closest('.sheet') && active.closest('[data-text]'));
};
// A word being composed on a phone keyboard holds them too: redrawing the page under it would lose its suggestions.
const busy = () =>
  Boolean(gesture || zoomGesture || (touch && touch.started) || mode === 'travel' || mode === 'zoom' || (composing && writingOnPage()) || (isEditing() && !writingOnPage()));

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
    // Only pages coming or going count: a page's title and the line under it arrive as shared text.
    const outline = (list) => JSON.stringify(list.map((page) => page.slug));
    const pagesChanged = outline(nextPages) !== outline(pages);
    // The page being read was deleted by someone else: the reader goes back to the board, with Restore.
    const open = mode === 'reading' && focus >= 0 ? pages[focus] : null;
    const openGone = Boolean(open && pagesChanged && !nextPages.some((page) => page.slug === open.slug));
    // Pages coming or going under someone who is reading wait until they are back on the board; the rest arrives.
    if (pagesChanged && mode !== 'board' && !openGone) {
      const here = new Set(pages.map((page) => page.slug));
      const there = new Set(nextPages.map((page) => page.slug));
      heldPages = new Set([...here, ...there].filter((slug) => here.has(slug) !== there.has(slug)));
      remoteDirty = false;
      syncedRecords = new Map(storeRecords);
      const bySlug = new Map(nextPages.map((page) => [page.slug, page]));
      pages.forEach((page, i) => {
        const next = bySlug.get(page.slug);
        if (!next) return;
        const changed = !same(next.blocks, page.blocks) || next.title !== page.title;
        pages[i] = next;
        if (changed) fillSheet(i);
      });
      restore(engineDoc(shared));
      waitForBoard();
      return;
    }
    heldPages = null;
    const kept = openGone ? pageSnapshot(focus) : null;
    if (openGone) {
      leaveReading();
      resetToRoot();
    }
    remoteDirty = false;
    syncedRecords = new Map(storeRecords);
    if (pagesChanged) rebuildPages(nextPages);
    else {
      nextPages.forEach((page, i) => {
        const changed = !same(page.blocks, pages[i].blocks) || page.title !== pages[i].title;
        pages[i] = page;
        if (changed) fillSheet(i);
      });
    }
    restore(engineDoc(shared));
    droppedWords.clear();
    if (kept) {
      const names = [...new Set(peers.map((peer) => peer.name).filter(Boolean))];
      say(`${names.length === 1 ? names[0] : 'Someone'} deleted this page`, { label: 'Restore', run: () => restorePage(kept) });
    }
  }, MOTION.remoteSyncMs);
}

/**
 * A page as this person last had it on their screen: its blocks, its place, its marks and every word in it, the
 * words someone else's delete just took away included (droppedWords).
 */
function pageSnapshot(i) {
  const page = pages[i];
  const texts = {};
  for (const el of sheetEls[i].querySelectorAll('[data-text]')) {
    const key = textKey(page, el.dataset.text);
    const words = droppedWords.get(key) ?? richFromNode(el);
    if (richLength(words)) texts[key] = words;
  }
  const saved = recordsDoc(doc);
  const marks = saved.pageMarks[page.slug];
  // Boards placed between its paragraphs went with the page, and every board inside them: they come back too.
  const spaces = {};
  const keep = (id) => {
    const space = saved.spaces[id];
    if (!space || spaces[id]) return;
    spaces[id] = space;
    for (const item of space.items) if (item.type === 'board' && item.space) keep(item.space);
  };
  for (const block of marks?.blocks ?? []) keep(block.space);
  return {
    at: i,
    page: { id: page.slug, title: page.title, meta: page.meta || '', blocks: JSON.parse(JSON.stringify(page.blocks)) },
    card: saved.cards[page.slug],
    marks: marks && { ...marks, blocks: marks.blocks.filter((block) => spaces[block.space]) },
    spaces,
    texts,
  };
}

/** Brings back a page someone else deleted, as this person had it, in one step that Undo takes back. */
function restorePage(kept) {
  if (viewOnly || pages.some((page) => page.slug === kept.page.id)) return;
  store.group(() => {
    editPages((next) => {
      next.pages.splice(Math.min(kept.at, next.pages.length), 0, kept.page);
      if (kept.card) next.cards[kept.page.id] = kept.card;
      if (kept.marks) next.pageMarks[kept.page.id] = kept.marks;
      for (const [id, space] of Object.entries(kept.spaces)) next.spaces[id] ||= space;
    });
    for (const [key, words] of Object.entries(kept.texts)) {
      const length = richLength(store.readRich(key));
      if (length) store.editText(key, { index: 0, remove: length, insert: '' });
      store.insertRich(key, 0, words);
    }
  });
  // This screen's own writing never comes back to it: the page is drawn again with its words.
  const i = pages.findIndex((page) => page.slug === kept.page.id);
  if (i >= 0) {
    fillSheet(i);
    setLabel(i);
  }
}



const spaceData = (id) => doc.spaces[id];
const findItem = (spaceId, itemId) => spaceData(spaceId).items.find((item) => item.id === itemId);

function runtime(id) {
  if (spaces.has(id)) return spaces.get(id);
  let world = rootWorld;
  // The board's own drawing layer, for what is being drawn, the marquee and other passing marks, over everything.
  let marks = rootWorld.querySelector(':scope > .marks:not(.item-mark)');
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
  if (id === activeId && zoomLevel.textContent !== `${Math.round(z * 100)}%`) {
    zoomLevel.textContent = `${Math.round(z * 100)}%`;
    zoomLevel.setAttribute('aria-label', `${zoomLevel.textContent}, actual size (Ctrl+0)`);
  }
  if (id === activeId && gridEverywhere) placeGuides();
  if (id === activeId && inCall) sendView();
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
    // The surface's name is in the header, so the board fits what is on it and nothing else.
    doc.cards.forEach((c) => rects.push({ x: c.x, y: c.y, w: W, h: layout.clipHeight + W * (BOARD.labelGap + BOARD.labelHeight) }));
  }
  // A board inside the board keeps the frame it was made with, so its picture and its first view show things
  // where they were put; the frame only grows to take in what goes past it.
  const frame = id !== ROOT && spaceData(id).frame;
  if (frame) rects.push(frame);
  if (!rects.length) return { x: 0, y: 0, w: W * BOARD.emptyBounds[0], h: W * BOARD.emptyBounds[1], empty: true };
  const minX = Math.min(...rects.map((r) => r.x));
  const minY = Math.min(...rects.map((r) => r.y));
  const maxX = Math.max(...rects.map((r) => r.x + r.w));
  const maxY = Math.max(...rects.map((r) => r.y + r.h));
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

function fitCamera(bounds, maxZoom = 0.6) {
  const [fitTop, right, fitBottom, left] = layout.L.fit;
  const short = Math.min(1, layout.vh / 800);
  let top = layout.kind === 'phone' ? fitTop : Math.max(64, fitTop * short);
  let bottom = layout.kind === 'phone' ? fitBottom : Math.max(88, fitBottom * short);
  // A phone, or a call's small frame, keeps the board between its header and its dock as they measure.
  if (layout.kind === 'phone' && toolbar.childElementCount) {
    const header = host.querySelector('.chrome').getBoundingClientRect().bottom;
    const dock = toolbar.getBoundingClientRect().top;
    if (header > 0 && dock > header) {
      top = header + BOARD.fitGapPx;
      bottom = layout.vh - dock + BOARD.fitGapPx;
    }
  }
  const z = clamp(Math.min((layout.vw - left - right) / bounds.w, (layout.vh - top - bottom) / bounds.h), BOARD.minZoom, maxZoom);
  return {
    z,
    x: left + (layout.vw - left - right - bounds.w * z) / 2 - bounds.x * z,
    y: top + (layout.vh - top - bottom - bounds.h * z) / 2 - bounds.y * z,
  };
}

function rootStartCamera() {
  return fitCamera(spaceBounds(ROOT), layout.kind === 'phone' ? BOARD.phoneFitMax : undefined);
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

/**
 * A connector's head: a solid dart whose tip is the end of the connector, its wings at the angle of the wordmark's
 * x and its back cut in. Solid, it reads as a head at any zoom; the line stops inside it (headInset), so nothing
 * of the line shows past the tip.
 */
function arrowHead(tip, ux, uy, length) {
  const back = Math.atan2(-uy, -ux);
  const w1 = { x: tip.x + Math.cos(back + MARK.xStrokeAngle) * length, y: tip.y + Math.sin(back + MARK.xStrokeAngle) * length };
  const w2 = { x: tip.x + Math.cos(back - MARK.xStrokeAngle) * length, y: tip.y + Math.sin(back - MARK.xStrokeAngle) * length };
  const notch = { x: tip.x - ux * length * 0.62, y: tip.y - uy * length * 0.62 };
  return `M${tip.x} ${tip.y}L${w1.x} ${w1.y}L${notch.x} ${notch.y}L${w2.x} ${w2.y}Z`;
}

const headInset = (length) => length * 0.5;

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
  const heads = link.heads || 'end';
  const style = link.style || 'straight';
  // Things close together still get a line between them: the gaps at the ends and the head shrink with the room.
  const room = (from, to) => Math.hypot(to.x - from.x, to.y - from.y);
  const gapFor = (span) => Math.min(layout.W * BOARD.linkGap, span * 0.14);
  const headFor = (span) => Math.min(layout.W * BOARD.arrowLength, Math.max(layout.W * BOARD.arrowLength * 0.5, span * 0.3));
  const inEnd = heads === 'end' || heads === 'both';
  const inStart = heads === 'both';
  let line;
  let p1;
  let p2;
  let endDir;
  let startDir;
  let mid;
  let head;

  if (style === 'straight') {
    p1 = r1 ? rectEdgeToward(r1, b) : a;
    p2 = r2 ? rectEdgeToward(r2, a) : b;
    const span = room(p1, p2) || 1;
    const ux = (p2.x - p1.x) / span;
    const uy = (p2.y - p1.y) / span;
    const gap = gapFor(span);
    if (r1) p1 = { x: p1.x + ux * gap, y: p1.y + uy * gap };
    if (r2) p2 = { x: p2.x - ux * gap, y: p2.y - uy * gap };
    head = headFor(room(p1, p2));
    const s1 = inStart ? { x: p1.x + ux * headInset(head), y: p1.y + uy * headInset(head) } : p1;
    const s2 = inEnd ? { x: p2.x - ux * headInset(head), y: p2.y - uy * headInset(head) } : p2;
    line = `M${s1.x} ${s1.y}L${s2.x} ${s2.y}`;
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
    // The way out along the side it leaves by: what the gaps and the head have to fit in.
    const span = Math.abs(horizontal ? p2.x - p1.x : p2.y - p1.y) || room(p1, p2);
    const gap = gapFor(span);
    if (r1) p1 = { x: p1.x + sx * gap, y: p1.y + sy * gap };
    if (r2) p2 = { x: p2.x - sx * gap, y: p2.y - sy * gap };
    head = headFor(Math.abs(horizontal ? p2.x - p1.x : p2.y - p1.y) || room(p1, p2));
    endDir = [sx, sy];
    startDir = [-sx, -sy];
    const s1 = inStart ? { x: p1.x + sx * headInset(head), y: p1.y + sy * headInset(head) } : p1;
    const s2 = inEnd ? { x: p2.x - sx * headInset(head), y: p2.y - sy * headInset(head) } : p2;
    if (style === 'curve') {
      const reach = Math.max(Math.abs(horizontal ? s2.x - s1.x : s2.y - s1.y) / 2, layout.W * 0.08);
      const c1 = { x: s1.x + sx * reach, y: s1.y + sy * reach };
      const c2 = { x: s2.x - sx * reach, y: s2.y - sy * reach };
      line = `M${s1.x} ${s1.y}C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${s2.x} ${s2.y}`;
      mid = { x: 0.125 * s1.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * s2.x, y: 0.125 * s1.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * s2.y };
    } else {
      const points = horizontal
        ? [s1, { x: (p1.x + p2.x) / 2, y: s1.y }, { x: (p1.x + p2.x) / 2, y: s2.y }, s2]
        : [s1, { x: s1.x, y: (p1.y + p2.y) / 2 }, { x: s2.x, y: (p1.y + p2.y) / 2 }, s2];
      line = roundedPath(points, layout.W * BOARD.elbowRadius);
      mid = { x: (points[1].x + points[2].x) / 2, y: (points[1].y + points[2].y) / 2 };
    }
  }
  let darts = inEnd ? arrowHead(p2, endDir[0], endDir[1], head) : '';
  if (inStart) darts += arrowHead(p1, startDir[0], startDir[1], head);
  return { line, head: darts, mid, p1, p2 };
}

/** Whether a point comes within reach of a line through the given points. */
function nearStroke(points, x, y, reach) {
  if (points.length === 1) return Math.hypot(points[0][0] - x, points[0][1] - y) <= reach;
  for (let k = 1; k < points.length; k += 1) {
    const [ax, ay] = points[k - 1];
    const [bx, by] = points[k];
    const dx = bx - ax;
    const dy = by - ay;
    const length = dx * dx + dy * dy;
    const t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
    if (Math.hypot(ax + t * dx - x, ay + t * dy - y) <= reach) return true;
  }
  return false;
}

/** Points along the way from one place to the next, so a quick swipe of the eraser misses nothing between. */
function sweep(from, to, step) {
  const n = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / step));
  return Array.from({ length: n }, (_, k) => [from[0] + ((to[0] - from[0]) * (k + 1)) / n, from[1] + ((to[1] - from[1]) * (k + 1)) / n]);
}

/** A strip of tape from one end to the other, its two ends torn into teeth. */
function tapePath([a, b], width) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const ux = (b[0] - a[0]) / length;
  const uy = (b[1] - a[1]) / length;
  const half = width / 2;
  const tooth = width / BOARD.tapeTeeth;
  const depth = tooth * 0.45;
  const at = ([x, y], across, along) => [x - uy * across + ux * along, y + ux * across + uy * along];
  const points = [at(a, half, 0), at(b, half, 0)];
  for (let k = 1; k <= BOARD.tapeTeeth; k += 1) points.push(at(b, half - k * tooth, k % 2 ? -depth : 0));
  points.push(at(a, -half, 0));
  for (let k = 1; k <= BOARD.tapeTeeth; k += 1) points.push(at(a, -half + k * tooth, k % 2 ? depth : 0));
  return `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`;
}

// The eraser takes whole lines, as a hand would lift off a strip of tape: whatever it passes over fades while
// the drag goes on, and goes when it ends, as one step to undo.
function eraseAlong(g, at) {
  const rt = runtime(activeId);
  const reach = BOARD.eraserPx / rt.camera.z;
  const tapeHalf = (layout.W * BOARD.tapeWidth) / 2;
  for (const [x, y] of sweep(g.last, [at.x, at.y], reach / 2)) {
    for (const item of spaceData(activeId).items) {
      if (item.type !== 'ink' || g.ids.has(item.id)) continue;
      if (!nearStroke(item.points, x, y, reach + (item.kind === 'tape' ? tapeHalf : 0))) continue;
      g.ids.add(item.id);
      rt.els.get(item.id)?.group?.classList.add('is-erasing');
    }
  }
  g.last = [at.x, at.y];
}

function erasePageAlong(i, g, at) {
  const sheet = sheetEls[i];
  for (const [x, y] of sweep(g.last, [at.x, at.y], BOARD.eraserPx / 2)) {
    for (const stroke of pageMarks(i).ink) {
      if (g.ids.has(stroke.id)) continue;
      const anchor = sheet.querySelector(`:scope > [data-block="${CSS.escape(String(stroke.block))}"]`);
      if (!anchor) continue;
      const half = stroke.kind === 'sticker' ? (layout.W * PAGE_MARKS.stickerSize) / 2 : 0;
      const points = stroke.points.map(([px, py]) => [anchor.offsetLeft + px + half, anchor.offsetTop + py + half]);
      if (!nearStroke(points, x, y, BOARD.eraserPx + half)) continue;
      g.ids.add(stroke.id);
      sheet.querySelector(`.page-ink[data-mark="${CSS.escape(stroke.id)}"]`)?.classList.add('is-erasing');
    }
  }
  g.last = [at.x, at.y];
}

const inkClass = (stroke, base) =>
  [base, stroke.kind === 'marker' && 'is-marker', stroke.kind === 'tape' && 'is-tape', stroke.kind === 'arrow' && 'is-arrow', stroke.size === 'thick' && 'is-thick'].filter(Boolean).join(' ');

/**
 * A mark on a page drawn into its group: a pen or highlighter line, a strip of tape, or an arrow with a solid head
 * (the line stopping inside it, as a connector's does). `points` are on the page.
 */
function drawPageMark(g, stroke, points) {
  if (stroke.kind === 'tape') {
    const d = tapePath(points, layout.W * BOARD.tapeWidth * 0.8);
    g.append(svgElement('path', { d, class: 'stroke' }), svgElement('path', { d, class: 'hit' }));
    return;
  }
  if (stroke.kind === 'arrow' && points.length >= 2) {
    const [a, b] = [points[0], points[points.length - 1]];
    const span = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [ux, uy] = [(b[0] - a[0]) / span, (b[1] - a[1]) / span];
    const head = Math.min(layout.W * 0.026, span * 0.35);
    const end = [b[0] - ux * headInset(head), b[1] - uy * headInset(head)];
    const line = `M${a[0]} ${a[1]}L${end[0]} ${end[1]}`;
    g.append(svgElement('path', { d: line, class: 'stroke' }), svgElement('path', { d: arrowHead({ x: b[0], y: b[1] }, ux, uy, head), class: 'head' }), svgElement('path', { d: `M${a[0]} ${a[1]}L${b[0]} ${b[1]}`, class: 'hit' }));
    return;
  }
  const d = inkPath(points);
  g.append(svgElement('path', { d, class: 'stroke' }), svgElement('path', { d, class: 'hit' }));
}
const strokePath = (stroke, points) => (stroke.kind === 'tape' ? tapePath(points, layout.W * BOARD.tapeWidth) : inkPath(points));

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
    parts.svg?.remove();
    parts.group?.remove();
    parts.label?.remove();
    rt.els.delete(itemId);
  }
  stackSpace(id);
}

/** Where a board's stack starts: page cards and their labels below it keep the stylesheet's own places. */
const STACK_FROM = 10;

/**
 * One stacking order for a board, from its items' drawing order: sections at the back, then the page cards (on the
 * surface's own board), then every other item, whatever its kind, so a shape can come in front of a sticky and an
 * image in front of a drawing. Nothing is moved in the page: an embedded board never reloads and words being
 * written keep their place; each item only takes its place in the stack. Front, back, undo and other people's
 * changes all come through here.
 */
function stackSpace(id) {
  const rt = spaces.get(id);
  const space = spaceData(id);
  if (!rt || !space) return;
  let z = STACK_FROM;
  const set = (node) => {
    if (node && node.style.zIndex !== String(z)) node.style.zIndex = String(z);
  };
  const place = (item) => {
    const p = rt.els.get(item.id);
    if (!p) return;
    z += 1;
    set(p.svg);
    set(p.el);
    if (item.type !== 'section') set(p.label);
  };
  for (const item of space.items) if (item.type === 'section') place(item);
  if (id === ROOT) {
    // The page cards, and one place above them for a card being dragged.
    z += 2;
    rt.world.style.setProperty('--card-z', String(z - 1));
  }
  for (const item of space.items) if (item.type !== 'section') place(item);
  // Frames' names last: whatever lies over a frame, its name stays in sight and in reach.
  for (const item of space.items) {
    if (item.type !== 'section') continue;
    z += 1;
    set(rt.els.get(item.id)?.label);
  }
}

/** Restacks a board once the current change is done, before anything is painted. */
const restacking = new Set();
function restackSoon(id) {
  if (restacking.has(id)) return;
  restacking.add(id);
  queueMicrotask(() => {
    restacking.delete(id);
    stackSpace(id);
  });
}

/** A shape's outline, a line or a drawing: its own small drawing layer, so it can stand anywhere in the stack. */
function markLayer(rt, p) {
  p.svg = svgElement('svg', { class: 'marks item-mark', width: '1', height: '1', 'aria-hidden': 'true' });
  p.svg.append(p.group);
  rt.world.append(p.svg);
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
    // The frame takes a press on its rim, never inside, where the board and what is on it stay in reach. Its name
    // stands apart, above everything on the board (stackSpace), so a frame can always be taken by its name.
    p.el = element('div', 'frame');
    p.el.append(element('div', 'frame-box'), ...['top', 'right', 'bottom', 'left'].map((side) => element('div', `frame-edge is-${side}`)));
    rt.world.insertBefore(p.el, rt.marks);
    p.label = element('div', 'frame-label');
    p.label.dataset.edit = 'label';
    rt.world.append(p.label);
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
    markLayer(rt, p);
    p.el = element('div', 'shape-text');
    p.el.append(element('div', 'shape-text-inner'));
    p.el.firstChild.dataset.edit = 'text';
    rt.world.append(p.el);
  } else if (item.type === 'sticker') {
    p.el = element('div', 'sticker');
    // A picture with its name (+1, Love it), for whoever cannot see it.
    p.el.setAttribute('role', 'img');
    // A sticker that arrives once the board is up (placed here, by someone else, or brought back) lands with a
    // short pop; those already there when the board opens are simply there.
    if (boardUp) {
      p.el.classList.add('is-placing');
      p.el.addEventListener('animationend', () => p.el.classList.remove('is-placing'), { once: true });
    }
    rt.world.append(p.el);
  } else if (item.type === 'embed') {
    // A FigJam board, live. It waits under a cover until double-clicked, so a drag over it moves the card and a
    // scroll over it moves the board; double-click, and the board inside takes the pointer until a press outside.
    p.el = element('div', 'embed');
    const head = element('div', 'embed-head');
    head.append(element('span', 'embed-kind', 'FigJam'), element('span', 'embed-title'));
    const frame = element('iframe', 'embed-frame');
    frame.loading = 'lazy';
    frame.allowFullscreen = true;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    const cover = element('div', 'embed-cover');
    cover.append(element('span', 'embed-hint', 'Double-click to work in it'));
    p.el.append(head, frame, cover);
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
    markLayer(rt, p);
    p.label = element('div', 'link-label');
    p.label.dataset.edit = 'label';
    rt.world.append(p.label);
  } else if (item.type === 'ink') {
    p.group = svgElement('g', { class: inkClass(item, 'ink') });
    p.group.append(svgElement('path', { class: 'stroke' }), svgElement('path', { class: 'hit' }));
    markLayer(rt, p);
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
  restackSoon(spaceId);
  return p;
}

function colourValue(key, onPage = false) {
  if (isOwnColour(key)) return key;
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
  if (pinnedItems.has(item.id) && !pinsFrame) {
    pinsFrame = requestAnimationFrame(() => {
      pinsFrame = 0;
      if (!destroyed) renderPins();
    });
  }
  const p = parts(spaceId, item);
  const selected = isSelected(spaceId, item.id);
  if (item.type === 'section') {
    p.el.style.transform = `translate(${item.x}px, ${item.y}px)`;
    p.el.style.width = `${item.w}px`;
    p.el.style.height = `${item.h}px`;
    p.label.style.transform = `translate(${item.x}px, ${item.y}px) translateY(-100%)`;
    setEditableText(p.label, item.label);
  } else if (item.type === 'text') {
    p.el.style.transform = `translate(${item.x}px, ${item.y}px)`;
    p.el.style.setProperty('--fs', String(item.fs || 1));
    setEditableText(p.el, item.text);
  } else if (item.type === 'sticky') {
    p.el.style.transform = `translate(${item.x}px, ${item.y}px)`;
    p.el.style.width = `${item.size}px`;
    p.el.style.height = `${item.size}px`;
    // An ink sticky takes light words, or they would vanish into it.
    p.el.classList.toggle('is-ink', item.color === 'ink');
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
      p.el.innerHTML = `<svg viewBox="0 0 48 48" aria-hidden="true">${sticker.art}</svg>`;
    }
  } else if (item.type === 'embed') {
    p.el.style.transform = `translate(${item.x}px, ${item.y}px)`;
    p.el.style.width = `${item.w}px`;
    p.el.style.height = `${item.h}px`;
    p.el.querySelector('.embed-title').textContent = item.title || 'FigJam board';
    const frame = p.el.querySelector('.embed-frame');
    const src = figJamEmbed(item.url || '') || 'about:blank';
    if (frame.getAttribute('src') !== src) frame.setAttribute('src', src);
    frame.title = item.title || 'FigJam board';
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
    const d = strokePath(item, item.points);
    for (const path of p.group.querySelectorAll('path')) path.setAttribute('d', d);
  }
  if (COLOURED.has(item.type)) setColour(item.type === 'shape' || item.type === 'ink' ? p.group : p.el, item.color);
  if (item.type === 'section') setColour(p.label, item.color);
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
  syncInsertButton();
  if (blockPick && (mode !== 'reading' || blockPick.i !== focus)) clearPick();
  zoomControl.hidden = mode === 'reading';
  const inBoard = activeId !== ROOT;
  const reading = mode === 'reading';
  // One way out, always in the same place: up a level from a page or a board inside the board (Esc and a phone's
  // Back do the same), and to every surface from the surface itself.
  const up = reading || inBoard;
  // Its name holds the word it shows (Board, Surfaces), so it can be asked for by what it says.
  const target = up ? backTarget() : '';
  const backLabel = up ? `Back to the board${target ? `, ${target}` : ''}` : 'All surfaces';
  backButton.querySelector('.back-label').textContent = up ? 'Board' : 'Surfaces';
  backButton.setAttribute('aria-label', backLabel);
  backButton.title = up ? `${backLabel} (Esc)` : backLabel;
  backButton.classList.toggle('is-home', !up);
  // The header names where you are: the surface (its owner renames it there), a board inside it, or a page.
  const unnamed = spaceData(ROOT).title === NEW_SURFACE_TITLE;
  showTitle();
  boardTitle.contentEditable = titleRenames && !up ? 'plaintext-only' : 'false';
  boardTitle.classList.toggle('is-untitled', unnamed && !up && document.activeElement !== boardTitle);
  emptyState.textContent = unnamed && canRename && !viewOnly && !inBoard ? 'An empty board. Name it at the top, then pick a tool below.' : 'An empty board. Pick a tool below and start.';
  const showOutline = reading && layout.outlineFits && outlineHeadings.length > 1;
  outline.style.opacity = reading ? '1' : '0';
  outline.style.visibility = showOutline ? '' : 'hidden';
  outline.style.pointerEvents = reading ? '' : 'none';
  emptyState.hidden = !(!reading && mode === 'board' && spaceData(activeId).items.length === 0 && (inBoard || !doc.cards.length));
  root.classList.toggle('is-reading-page', reading);
  if (!reading) root.classList.remove('is-header-away');
  if (menuFor !== reading) closePageMenu();
  menuFor = reading;
  nameTab();
  buildToolbar(currentTools());
  toolbar.style.opacity = '1';
  toolbar.style.visibility = '';
  toolTray.style.opacity = '';
  if (mode !== 'board') sendCursor(null);
  renderPeers();
}

function backTarget() {
  const frame = nav[nav.length - 1];
  if (!frame) return '';
  if (frame.type === 'page') return spaceData(ROOT).title;
  if (frame.reading) return titleOf(pages[frame.reading.page]).trim() || UNTITLED;
  return spaceData(frame.parent).title || 'Board';
}

function renderFocus(clip) {
  applyCamera(ROOT);
  if (focus < 0) return;
  const q = focusProgress(runtime(ROOT).camera.z);
  setOthers(1 - ramp(MOTION.othersFade, q), 1 - ramp(MOTION.labelFade, q));
  sheetEls[focus].style.height = `${clip === undefined ? lerp(layout.clipHeight, heights[focus], Math.pow(q, MOTION.clipUnrollPower)) : clip}px`;
  const chrome = ramp(MOTION.readingChromeIn, q);
  outline.style.opacity = String(chrome);
  outline.style.visibility = chrome > 0 && layout.outlineFits && outlineHeadings.length > 1 ? '' : 'hidden';
  toolbar.style.opacity = String(1 - ramp([0, 0.3], q) + ramp([0.9, 1], q));
  toolTray.style.opacity = toolbar.style.opacity;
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
  readingTop = null;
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
  setOthers(0, 0);
  setTool('select');
  updateChrome();
  renderPageMarks(i);
  window.scrollTo(0, restoreScroll);
  updateOutlineSpy();
  const title = sheetEls[i].querySelector(':scope > h1');
  if (!viewOnly && (!title.textContent.trim() || title.textContent === OLD_UNTITLED)) {
    // A page that has never been named opens with its title ready to be typed over.
    title.focus({ preventScroll: true });
    window.getSelection().selectAllChildren(title);
  } else {
    sheetEls[i].focus({ preventScroll: true });
  }
}

function leaveReading() {
  readingTop = null;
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
  cardEls[i].setAttribute('aria-label', `Open ${titleOf(pages[i]).trim() || 'the untitled page'}`);
  cardEls[i].removeAttribute('tabindex');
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
    mode = 'board';
    applyCamera(frame.parent);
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
        renderPeers();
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
    letGoOfSpeaker();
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

/** On a phone the tools scroll sideways: the edges fade where more tools wait, and the chosen one stays in view. */
function markToolbarEdges() {
  const more = toolbar.scrollWidth - toolbar.clientWidth;
  toolbar.classList.toggle('more-before', more > 8 && toolbar.scrollLeft > 8);
  toolbar.classList.toggle('more-after', more > 8 && toolbar.scrollLeft < more - 8);
}
toolbar.addEventListener('scroll', markToolbarEdges, { passive: true });

/** Zoom's width, for the bottom stack to stop short of it wherever the two share the line. */
function measureZoom() {
  const shown = zoomControl && !zoomControl.hidden && getComputedStyle(zoomControl).display !== 'none';
  setRootVar('--zoom-w', `${shown ? zoomControl.offsetWidth : 0}px`);
}

// Zoom settles its width late (its type loading, the page closing): the dock is fitted again when it does.
if (typeof ResizeObserver !== 'undefined' && zoomControl) {
  const zoomWatch = new ResizeObserver(() => {
    const before = root.style.getPropertyValue('--zoom-w');
    measureZoom();
    if (layout && root.style.getPropertyValue('--zoom-w') !== before) {
      toolbar.dataset.signature = '';
      buildToolbar(currentTools());
    }
  });
  zoomWatch.observe(zoomControl);
  cleanups.push(() => zoomWatch.disconnect());
}

/** The room a tool row has on the bottom line once zoom has its place at the right. */
const roomBesideZoom = () => layout.vw - 2 * layout.L.side - (zoomControl ? zoomControl.offsetWidth : 0) - BOARD.besideZoomPx;

/**
 * A tool row sits in the middle of the bottom line while that keeps it clear of zoom; a wider one (more tools, a
 * narrower window) moves to the left end, where it stops short of zoom.
 */
function placeBesideZoom() {
  const beside = Boolean(layout && !root.classList.contains('has-dock') && toolbar.offsetWidth > layout.vw - 2 * (layout.L.side + (zoomControl ? zoomControl.offsetWidth : 0) + BOARD.besideZoomPx));
  root.classList.toggle('dock-beside-zoom', beside);
}

function buildToolbar(set) {
  // A board's actions on a page go with its pick, and with the page.
  if (boardBlockActions) syncBoardBlockActions();
  measureZoom();
  requestAnimationFrame(() => {
    markToolbarEdges();
    placeBesideZoom();
    markHistory();
    const chosen = toolbar.querySelector('button[aria-pressed="true"]');
    if (chosen && toolbar.scrollWidth > toolbar.clientWidth) {
      const left = chosen.offsetLeft - toolbar.scrollLeft;
      if (left < 0 || left + chosen.offsetWidth > toolbar.clientWidth) toolbar.scrollTo({ left: chosen.offsetLeft - toolbar.clientWidth / 2 + chosen.offsetWidth / 2, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
    }
  });
  const target = swatchTarget();
  const trayHost = layout && layout.kind === 'phone' ? toolTray : toolbar;
  const signature = set.map((t) => t.tool).join(',') + `|${shapeKind}|${connectorStyle}|${tool}|${target ? target.colour : '-'}|${stickerKind}|${toolSizes[tool] || ''}|${vivid}|${layout ? layout.vw : 0}|${dockStrip}|${pageBar}`;
  if (toolbar.dataset.signature === signature) return;
  toolbar.dataset.signature = signature;
  toolbar.replaceChildren();
  toolTray.replaceChildren();
  toolbar.setAttribute('aria-label', set === PAGE_TOOLS ? 'Page tools' : 'Board tools');
  const first = set === PAGE_TOOLS ? PHONE_FIRST.page : set === SPACE_TOOLS || set === ROOT_TOOLS ? PHONE_FIRST.board : null;
  // A phone, or any window too short for two rows of controls (a phone held sideways), gets the compact dock; so
  // does a wide one whose bottom line has no room for every tool (the comments open beside the board, say).
  // A page's column stands at the side, where width is no matter; its class goes on first, so the row is measured
  // as the row it will be.
  const pageDesk = set === PAGE_TOOLS && Boolean(layout && layout.kind === 'desktop' && layout.vh >= BOARD.shortPx);
  root.classList.toggle('page-bar-side', pageDesk && pageBar === 'side');
  const cell = (parseFloat(getComputedStyle(root).getPropertyValue('--tool')) || 40) + (parseFloat(getComputedStyle(toolbar).columnGap) || 0);
  const crowded = Boolean(layout && layout.kind === 'desktop' && first && !(pageDesk && pageBar === 'side') && set.length * cell > dockRoom());
  const docked = Boolean(layout && (layout.kind === 'phone' || layout.kind === 'tablet' || layout.vh < BOARD.shortPx || crowded) && first);
  root.classList.toggle('has-dock', docked);
  const pageRow = pageDesk && !docked;
  const side = pageRow && pageBar === 'side';
  root.classList.toggle('page-bar-side', side);
  if (docked) {
    buildDock(set);
    return;
  }
  toolbar.classList.remove('is-strip');
  const rest = docked ? set.filter((entry) => !first.has(entry.tool)) : [];
  // Narrower than the dock with undo and redo (a call's frame on a small phone): they wait behind More.
  const historyInSheet = docked && layout.vw < BOARD.dockFullPx;
  const iconOf = (entry) => (entry.tool === 'shape' ? `shape-${shapeKind}` : entry.tool === 'connector' ? `connector-${connectorStyle}` : entry.tool);
  // The column holds the tools used most, and the one in use whatever it is.
  const shown = side ? set.filter((item) => PAGE_SIDE.has(item.tool) || (item.tool === tool && !item.action)) : set;
  for (const entry of docked ? set.filter((item) => first.has(item.tool)) : shown) {
    const button = element('button');
    button.type = 'button';
    button.dataset.tool = entry.tool;
    const key = set === PAGE_TOOLS && pageNeedsAlt(entry.key) ? `Alt+${entry.key.toUpperCase()}` : entry.key.toUpperCase();
    button.setAttribute('aria-label', `${entry.label} (${key})`);
    button.title = `${entry.label} (${key})`;
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[iconOf(entry)]}</svg>`;
    if (!entry.action) button.setAttribute('aria-pressed', String(entry.tool === tool));
    toolbar.append(button);
  }
  if (pageRow) {
    const toggle = element('button', 'bar-toggle');
    toggle.type = 'button';
    toggle.dataset.barToggle = '';
    const label = side ? 'All page tools along the bottom' : 'Page tools at the side';
    toggle.setAttribute('aria-label', label);
    toggle.title = label;
    toggle.setAttribute('aria-expanded', String(!side));
    toggle.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[side ? 'more' : 'to-side']}</svg>`;
    toolbar.append(toggle);
  }
  toolSheet.replaceChildren();
  if (rest.length || historyInSheet) {
    // More shows the tool in use when it is one of those behind it.
    const current = rest.find((entry) => entry.tool === tool && !entry.action);
    const more = element('button', 'more-tools');
    more.type = 'button';
    more.dataset.more = '';
    more.setAttribute('aria-haspopup', 'true');
    more.setAttribute('aria-expanded', String(!toolSheet.hidden));
    more.setAttribute('aria-label', current ? `More tools: ${SHEET_NAMES[current.tool]} in use` : 'More tools');
    more.title = more.getAttribute('aria-label');
    more.setAttribute('aria-pressed', String(Boolean(current)));
    more.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[current ? iconOf(current) : 'more']}</svg>`;
    toolbar.append(more);
    for (const entry of rest) {
      const button = element('button');
      button.type = 'button';
      button.dataset.tool = entry.tool;
      button.setAttribute('aria-label', entry.label);
      button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[iconOf(entry)]}</svg><span>${SHEET_NAMES[entry.tool] || entry.label}</span>`;
      if (!entry.action) button.setAttribute('aria-pressed', String(entry.tool === tool));
      toolSheet.append(button);
    }
    if (historyInSheet) {
      for (const [step, name] of [['undo', 'Undo'], ['redo', 'Redo']]) {
        const button = element('button');
        button.type = 'button';
        button.dataset.history = step;
        button.setAttribute('aria-label', name);
        button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[step]}</svg><span>${name}</span>`;
        toolSheet.append(button);
      }
    }
  } else closeToolSheet();
  if (docked && !historyInSheet) {
    toolbar.append(element('span', 'dock-rule'));
    for (const [step, label] of [['undo', 'Undo (Ctrl+Z)'], ['redo', 'Redo (Ctrl+Shift+Z)']]) {
      const button = element('button', 'dock-history');
      button.type = 'button';
      button.dataset.history = step;
      button.setAttribute('aria-label', label);
      button.title = label;
      button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[step]}</svg>`;
      toolbar.append(button);
    }
  }
  if (tool === 'sticker' && (set === SPACE_TOOLS || set === ROOT_TOOLS || set === PAGE_TOOLS)) {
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
      pick.innerHTML = `<svg viewBox="0 0 48 48" aria-hidden="true">${sticker.art}</svg>`;
      tray.append(pick);
    }
    trayHost.append(tray);
    if (trayHost === toolbar && layout && toolbar.offsetWidth > roomBesideZoom()) toolTray.append(tray);
  }
  if ((tool === 'pen' || tool === 'marker') && !docked) {
    const sizes = element('div', 'swatches ink-sizes');
    sizes.setAttribute('role', 'group');
    sizes.setAttribute('aria-label', 'Line');
    sizes.append(...inkSizeButtons());
    trayHost.append(sizes);
  }
  if (side) for (const group of toolbar.querySelectorAll(':scope > .swatches')) toolTray.append(group);
  toolTray.hidden = !toolTray.childElementCount;
  root.classList.toggle('has-tool-tray', !toolTray.hidden);
  if (!target) return;
  const swatches = element('div', 'swatches');
  swatches.setAttribute('role', 'group');
  swatches.setAttribute('aria-label', 'Colour');
  swatches.append(...colourButtons(target.colour, false));
  trayHost.append(swatches);
  // Tools and colours wider than the window: the colours move up into the tray, where all of them show. Beside
  // a page's column every choice for the tool in use stands in the tray, out to the right.
  if (trayHost === toolbar && layout && (side || toolbar.offsetWidth > roomBesideZoom())) {
    for (const group of toolbar.querySelectorAll(':scope > .swatches')) toolTray.append(group);
  }
  toolTray.hidden = !toolTray.childElementCount;
  root.classList.toggle('has-tool-tray', !toolTray.hidden);
}

// The colour wheel: hue around the ring, strength from the middle out, lightness on its own slider, or a hex
// value typed in. A colour goes on when the hand lets go (or Enter), as one step to undo.
let boardUp = false;
const wheelPanel = element('div', 'block-menu colour-wheel');
wheelPanel.setAttribute('role', 'dialog');
wheelPanel.setAttribute('aria-label', 'Colour wheel');
wheelPanel.hidden = true;
wheelPanel.innerHTML = `<div class="wheel-disc" role="slider" tabindex="0" aria-label="Hue and strength, arrows change them"><span class="wheel-knob"></span></div>
<label class="wheel-row"><span>Lightness</span><input type="range" class="wheel-light" min="15" max="85" step="1"></label>
<div class="wheel-row"><span class="wheel-chosen"></span><input class="wheel-hex" aria-label="Hex value" maxlength="7" spellcheck="false" autocomplete="off"></div>`;
host.append(wheelPanel);
const wheelDisc = wheelPanel.querySelector('.wheel-disc');
const wheelKnob = wheelPanel.querySelector('.wheel-knob');
const wheelLight = wheelPanel.querySelector('.wheel-light');
const wheelHex = wheelPanel.querySelector('.wheel-hex');
const wheelChosen = wheelPanel.querySelector('.wheel-chosen');
let wheelFor = null;
let wheelHsl = { h: 48, s: 92, l: 60 };

function hslToHex({ h, s, l }) {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const part = (n) => {
    const k = (n + h / 30) % 12;
    const v = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(v * 255).toString(16).padStart(2, '0');
  };
  return `#${part(0)}${part(8)}${part(4)}`;
}

function hexToHsl(hex) {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: Math.round((h * 60 + 360) % 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function drawWheel() {
  const hex = hslToHex(wheelHsl);
  const angle = (wheelHsl.h * Math.PI) / 180;
  const r = wheelHsl.s / 2;
  wheelKnob.style.left = `${50 + r * Math.cos(angle)}%`;
  wheelKnob.style.top = `${50 + r * Math.sin(angle)}%`;
  wheelKnob.style.background = hex;
  wheelDisc.setAttribute('aria-valuetext', `Hue ${wheelHsl.h}, strength ${wheelHsl.s}`);
  wheelLight.value = String(wheelHsl.l);
  wheelChosen.style.background = hex;
  if (document.activeElement !== wheelHex) wheelHex.value = hex.toUpperCase();
}

function openWheel(kind, button) {
  wheelFor = kind;
  const picked = kind === 'pick' ? selectedColourables() : [];
  const current = kind === 'pick' ? picked[0] && picked[0].color : toolColours[tool];
  if (isOwnColour(current)) wheelHsl = hexToHsl(current);
  drawWheel();
  wheelPanel.hidden = false;
  placeOver(wheelPanel, button.getBoundingClientRect());
  wheelDisc.focus({ preventScroll: true });
}

function closeWheel() {
  // Focus left in a hidden field would take the next letter typed, not the tool it names.
  if (wheelPanel.contains(document.activeElement)) document.activeElement.blur();
  wheelPanel.hidden = true;
  wheelFor = null;
}

function applyWheel(hex = hslToHex(wheelHsl)) {
  if (wheelFor === 'pick') {
    recolourSelection(hex);
    buildSelectionBar();
  } else if (wheelFor === 'tool' && toolColours[tool]) {
    toolColours[tool] = hex;
    toolbar.dataset.signature = '';
    buildToolbar(currentTools());
  }
  noteColour();
}

function wheelFromPoint(event) {
  const box = wheelDisc.getBoundingClientRect();
  const dx = event.clientX - (box.left + box.width / 2);
  const dy = event.clientY - (box.top + box.height / 2);
  wheelHsl = { ...wheelHsl, h: Math.round(((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360), s: Math.round(Math.min(1, Math.hypot(dx, dy) / (box.width / 2)) * 100) };
  drawWheel();
}

wheelDisc.addEventListener('pointerdown', (event) => {
  event.preventDefault();
  wheelDisc.setPointerCapture(event.pointerId);
  wheelFromPoint(event);
});
wheelDisc.addEventListener('pointermove', (event) => {
  if (wheelDisc.hasPointerCapture(event.pointerId)) wheelFromPoint(event);
});
wheelDisc.addEventListener('pointerup', (event) => {
  if (!wheelDisc.hasPointerCapture(event.pointerId)) return;
  wheelDisc.releasePointerCapture(event.pointerId);
  applyWheel();
});
wheelDisc.addEventListener('keydown', (event) => {
  const turns = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] }[event.key];
  if (turns) {
    event.preventDefault();
    wheelHsl = { ...wheelHsl, h: (wheelHsl.h + turns[0] + 360) % 360, s: Math.max(0, Math.min(100, wheelHsl.s + turns[1])) };
    drawWheel();
  } else if (event.key === 'Enter') {
    event.preventDefault();
    applyWheel();
  }
});
wheelLight.addEventListener('input', () => {
  wheelHsl = { ...wheelHsl, l: Number(wheelLight.value) };
  drawWheel();
});
wheelLight.addEventListener('change', applyWheel);
wheelHex.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  const typed = wheelHex.value.trim().replace(/^#?/, '#');
  if (!isOwnColour(typed)) return;
  // A typed value goes on exactly as typed; the wheel only shows where it sits.
  wheelHsl = hexToHsl(typed.toLowerCase());
  drawWheel();
  applyWheel(typed.toLowerCase());
  closeWheel();
});
wheelPanel.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  event.stopPropagation();
  closeWheel();
});
listen(
  document,
  'pointerdown',
  (event) => {
    if (!wheelPanel.hidden && !wheelPanel.contains(event.target) && !event.target.closest('[data-wheel]')) closeWheel();
  },
  true,
);
selectionBar.addEventListener('click', (event) => {
  const wheel = event.target.closest('[data-wheel]');
  if (wheel) openWheel('pick', wheel);
});

// Black and white shows everything as paper. A colour chosen there is kept, and shows once Colour is on; the
// look itself is never changed by a choice of colour (in a call it is everyone's look).
let colourNoted = false;
function noteColour() {
  if (vivid || colourNoted) return;
  colourNoted = true;
  say('Kept. Colours show when Colour is on, in the ⋯ menu.');
}

function currentTools() {
  if (viewOnly) return canComment && mode === 'board' ? COMMENT_TOOLS : [SPACE_TOOLS[0]];
  if (mode === 'reading') return PAGE_TOOLS;
  return activeId === ROOT ? ROOT_TOOLS : SPACE_TOOLS;
}

// ---- The phone's dock: one row, fitted to the room it has, that swaps what it holds ----------------
// Tools keep their places by priority as the row narrows: Select and More always; then, as room allows, the
// tools a finger uses most, undo and redo as a pair, and the rest. More swaps the row for the tools behind it,
// each with its name beside its mark; a second tap on the tool in use swaps it for that tool's colours or kinds.
// A choice, or the way back, brings the tools again. The row never grows a second row above it.
let dockStrip = null;
const DOCK_PRIORITY = {
  board: ['sticky', 'page', 'pen', 'history', 'shape', 'text'],
  page: ['insert', 'blocks', 'history'],
};
const OPTION_TOOLS = new Set(['sticky', 'pen', 'marker', 'tape', 'shape', 'section', 'connector', 'sticker']);

function dockRoom() {
  const stack = toolbar.parentElement;
  const width = stack && stack.clientWidth ? stack.clientWidth : layout.vw - 2 * frameInsets().edge;
  const box = getComputedStyle(toolbar);
  // The stack already stops short of zoom (--zoom-w, set as the tools are built).
  return width - parseFloat(box.paddingLeft) - parseFloat(box.paddingRight) - parseFloat(box.borderLeftWidth) - parseFloat(box.borderRightWidth);
}

/** Which tools stand in the row, which wait behind More, and whether undo and redo stand in it. */
function fitDock(set, room) {
  // Each tool costs its cell and the gap after it (the last has none); undo and redo cost two, and the rule
  // between them and the tools.
  const gap = parseFloat(getComputedStyle(toolbar).columnGap) || 0;
  const cell = (parseFloat(getComputedStyle(root).getPropertyValue('--tool')) || 40) + gap;
  const pair = 2 * cell + 9 + gap;
  const priority = mode === 'reading' ? DOCK_PRIORITY.page : DOCK_PRIORITY.board;
  const order = [...priority, ...set.map((entry) => entry.tool).filter((name) => !priority.includes(name) && name !== 'select')];
  const keep = new Set(['select']);
  let left = room + gap - 2 * cell;
  let history = false;
  for (const name of order) {
    if (name === 'history') {
      if (left >= pair) {
        history = true;
        left -= pair;
      }
    } else if (set.some((entry) => entry.tool === name) && left >= cell) {
      keep.add(name);
      left -= cell;
    }
  }
  let rest = set.filter((entry) => !keep.has(entry.tool));
  // Nothing behind More: its cell goes back to the row.
  if (!rest.length && history) left += cell;
  if (!rest.length && !history && left + cell >= pair) history = true;
  rest = set.filter((entry) => !keep.has(entry.tool));
  return { shown: set.filter((entry) => keep.has(entry.tool)), rest, history };
}

function dockButton(entry, withName = false) {
  const button = element('button', withName ? 'strip-tool' : '');
  button.type = 'button';
  button.dataset.tool = entry.tool;
  const key = entry.key.toUpperCase();
  const name = SHEET_NAMES[entry.tool] || entry.label;
  button.setAttribute('aria-label', withName ? name : `${entry.label} (${key})`);
  button.title = withName ? name : `${entry.label} (${key})`;
  const icon = entry.tool === 'shape' ? `shape-${shapeKind}` : entry.tool === 'connector' ? `connector-${connectorStyle}` : entry.tool;
  button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[icon]}</svg>${withName ? `<span>${name}</span>` : ''}`;
  if (!entry.action) button.setAttribute('aria-pressed', String(entry.tool === tool));
  return button;
}

function historyButtons(withName = false) {
  return [['undo', 'Undo', 'Undo (Ctrl+Z)'], ['redo', 'Redo', 'Redo (Ctrl+Shift+Z)']].map(([step, name, label]) => {
    const button = element('button', withName ? 'strip-tool' : 'dock-history');
    button.type = 'button';
    button.dataset.history = step;
    button.setAttribute('aria-label', withName ? name : label);
    button.title = label;
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[step]}</svg>${withName ? `<span>${name}</span>` : ''}`;
    return button;
  });
}

/** The chosen tool's options, for the row: its kinds, then its colours. */
/**
 * The colours for a row: the palette, then the target's own colour when it has one, then the wheel. In the tool
 * row a colour is chosen by its `data-colour`; in the pick bar by its action.
 */
function colourButtons(current, inBar) {
  const keys = isOwnColour(current) ? [...PALETTE, current] : PALETTE;
  const buttons = keys.map((key) => {
    const swatch = element('button', 'swatch');
    swatch.type = 'button';
    if (inBar) swatch.dataset.action = `colour:${key}`;
    else swatch.dataset.colour = key;
    swatch.style.setProperty('--c', colourValue(key));
    swatch.setAttribute('aria-label', colourName(key));
    swatch.title = colourName(key);
    swatch.setAttribute('aria-pressed', String(key === current));
    return swatch;
  });
  const wheel = element('button', 'swatch is-wheel');
  wheel.type = 'button';
  wheel.dataset.wheel = inBar ? 'pick' : 'tool';
  wheel.setAttribute('aria-label', 'Colour wheel, any colour');
  wheel.title = 'Colour wheel, any colour';
  buttons.push(wheel);
  return buttons;
}

/** Thin and thick, for the pen and the highlighter: the line itself is the picture. */
function inkSizeButtons() {
  return ['thin', 'thick'].map((size) => {
    const button = element('button', 'ink-size');
    button.type = 'button';
    button.dataset.inkSize = size;
    const label = size === 'thin' ? 'Thin line' : 'Thick line';
    button.setAttribute('aria-label', label);
    button.title = label;
    button.setAttribute('aria-pressed', String((toolSizes[tool] || 'thin') === size));
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ink-size-${size}" d="M5 12h14"/></svg>`;
    return button;
  });
}

function toolOptions() {
  const parts = [];
  if (tool === 'pen' || tool === 'marker') parts.push(...inkSizeButtons());
  if (tool === 'shape') {
    const names = { rect: 'Rectangle', rounded: 'Rounded rectangle', ellipse: 'Ellipse', diamond: 'Diamond', triangle: 'Triangle', slant: 'Slanted' };
    for (const kind of SHAPE_KINDS) {
      const button = barButton(`shape-kind:${kind}`, `shape-${kind}`, names[kind], kind === shapeKind);
      parts.push(button);
    }
  }
  if (tool === 'connector') {
    const names = { elbow: 'Elbow line', curve: 'Curved line', straight: 'Straight line' };
    for (const style of CONNECTOR_STYLES) parts.push(barButton(`connector-style:${style}`, `connector-${style}`, names[style], style === connectorStyle));
  }
  if (tool === 'sticker') {
    for (const [kind, sticker] of Object.entries(STICKERS)) {
      const pick = element('button', 'sticker-pick');
      pick.type = 'button';
      pick.dataset.sticker = kind;
      pick.setAttribute('aria-label', sticker.label);
      pick.title = sticker.label;
      pick.setAttribute('aria-pressed', String(kind === stickerKind));
      pick.innerHTML = `<svg viewBox="0 0 48 48" aria-hidden="true">${sticker.art}</svg>`;
      parts.push(pick);
    }
  }
  const target = swatchTarget();
  if (target) {
    if (parts.length) parts.push(element('span', 'dock-rule'));
    parts.push(...colourButtons(target.colour, false));
  }
  return parts;
}

function buildDock(set) {
  toolSheet.replaceChildren();
  closeToolSheet();
  toolTray.replaceChildren();
  toolTray.hidden = true;
  root.classList.remove('has-tool-tray');
  const back = () => {
    const button = element('button', 'strip-back');
    button.type = 'button';
    button.dataset.strip = 'back';
    button.setAttribute('aria-label', 'Back to the tools');
    button.title = 'Back to the tools';
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS['back-to']}</svg>`;
    return button;
  };
  if (dockStrip === 'options') {
    const options = toolOptions();
    if (options.length) {
      toolbar.classList.add('is-strip');
      toolbar.append(back(), ...options);
      return;
    }
    dockStrip = null;
  }
  const { shown, rest, history } = fitDock(set, dockRoom());
  if (dockStrip === 'more' && (rest.length || !history)) {
    toolbar.classList.add('is-strip');
    toolbar.append(back(), ...rest.map((entry) => dockButton(entry, true)), ...(history ? [] : historyButtons(true)));
    return;
  }
  dockStrip = null;
  toolbar.classList.remove('is-strip');
  for (const entry of shown) {
    const button = dockButton(entry);
    // The tool in use, when it has colours or kinds: a dot under it says a second tap shows them.
    if (entry.tool === tool && OPTION_TOOLS.has(tool)) {
      button.classList.add('has-options');
      button.setAttribute('aria-label', `${button.getAttribute('aria-label')}, tap again for its options`);
    }
    toolbar.append(button);
  }
  if (rest.length || !history) {
    const current = rest.find((entry) => entry.tool === tool && !entry.action);
    const more = element('button', 'more-tools');
    more.type = 'button';
    more.dataset.more = '';
    more.setAttribute('aria-label', current ? `More tools: ${SHEET_NAMES[current.tool]} in use` : 'More tools');
    more.title = more.getAttribute('aria-label');
    more.setAttribute('aria-pressed', String(Boolean(current)));
    const icon = current ? (current.tool === 'shape' ? `shape-${shapeKind}` : current.tool === 'connector' ? `connector-${connectorStyle}` : current.tool) : 'more';
    more.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[icon]}</svg>`;
    toolbar.append(more);
  }
  if (history) toolbar.append(element('span', 'dock-rule'), ...historyButtons());
}

function setTool(next) {
  if (viewOnly && next !== 'select' && !(canComment && next === 'comment')) return;
  const set = currentTools();
  const entry = set.find((t) => t.tool === next);
  if (!entry) return;
  if (entry.action) {
    if (next === 'board' && mode === 'reading') addBoardBlock();
    if (next === 'insert' && mode === 'reading') openInsertMenu(insertTarget(), toolbar.querySelector('[data-tool="insert"]').getBoundingClientRect(), 'tools');
    if (next === 'blocks' && mode === 'reading') pickBlocks(insertTarget(), { actions: true, box: toolbar.querySelector('[data-tool="blocks"]').getBoundingClientRect(), from: 'tools' });
    if (next === 'image' && mode === 'board') imagePicker.click();
    if (next === 'image' && mode === 'reading') askImageBlock(insertTarget());
    if (next === 'page' && mode === 'board' && activeId === ROOT) createPage();
    return;
  }
  if (next === tool && next === 'shape') shapeKind = SHAPE_KINDS[(SHAPE_KINDS.indexOf(shapeKind) + 1) % SHAPE_KINDS.length];
  if (next === tool && next === 'connector') connectorStyle = CONNECTOR_STYLES[(CONNECTOR_STYLES.indexOf(connectorStyle) + 1) % CONNECTOR_STYLES.length];
  tool = next;
  // Words can be written with Select; the pen, highlighter and stickies draw over them instead.
  if (mode === 'reading' && focus >= 0) setWritable(focus, next === 'select');
  for (const name of ['select', 'sticky', 'shape', 'connector', 'text', 'section', 'pen', 'marker', 'board', 'sticker', 'comment']) root.classList.remove(`tool-${name}`);
  root.classList.add(`tool-${next}`);
  buildToolbar(set);
  syncInsertButton();
}

function toolbarClick(event) {
  const docked = root.classList.contains('has-dock');
  // A choice in the row is made in one tap: the tools come back with it.
  const settle = () => {
    if (docked) dockStrip = null;
    buildToolbar(currentTools());
  };
  if (event.target.closest('[data-strip="back"]')) {
    settle();
    return;
  }
  const kind = event.target.closest('[data-action^="shape-kind:"], [data-action^="connector-style:"]');
  if (kind) {
    const [what, value] = kind.dataset.action.split(':');
    if (what === 'shape-kind') shapeKind = value;
    else connectorStyle = value;
    settle();
    return;
  }
  const pick = event.target.closest('.sticker-pick');
  if (pick) {
    stickerKind = pick.dataset.sticker;
    settle();
    return;
  }
  const size = event.target.closest('.ink-size');
  if (size) {
    toolSizes[tool] = size.dataset.inkSize;
    settle();
    return;
  }
  const wheel = event.target.closest('[data-wheel]');
  if (wheel) {
    openWheel('tool', wheel);
    return;
  }
  const swatch = event.target.closest('.swatch');
  if (swatch) {
    const target = swatchTarget();
    if (target) target.apply(swatch.dataset.colour);
    noteColour();
    settle();
    return;
  }
  if (event.target.closest('[data-bar-toggle]')) {
    pageBar = pageBar === 'side' ? 'full' : 'side';
    try {
      localStorage.setItem(PAGE_BAR_KEY, pageBar);
    } catch {
      // Without storage the choice lasts until the page is left.
    }
    buildToolbar(currentTools());
    toolbar.querySelector('[data-bar-toggle]')?.focus({ preventScroll: true });
    return;
  }
  if (event.target.closest('[data-more]')) {
    if (docked) {
      dockStrip = dockStrip === 'more' ? null : 'more';
      buildToolbar(currentTools());
    } else if (toolSheet.hidden) openToolSheet();
    else closeToolSheet();
    return;
  }
  const again = event.target.closest('button[data-tool]');
  if (docked && again && again.dataset.tool === tool && OPTION_TOOLS.has(tool) && !again.classList.contains('strip-tool')) {
    dockStrip = 'options';
    buildToolbar(currentTools());
    return;
  }
  const step = event.target.closest('[data-history]');
  if (step) {
    if (step.dataset.history === 'undo') undo();
    else redo();
    return;
  }
  const button = event.target.closest('button[data-tool]');
  if (!button) return;
  closeToolSheet();
  if (docked) dockStrip = null;
  setTool(button.dataset.tool);
  if (docked) buildToolbar(currentTools());
}

function openToolSheet() {
  toolSheet.hidden = false;
  toolbar.querySelector('[data-more]')?.setAttribute('aria-expanded', 'true');
}

function closeToolSheet() {
  if (toolSheet.hidden) return;
  toolSheet.hidden = true;
  toolbar.querySelector('[data-more]')?.setAttribute('aria-expanded', 'false');
}

toolbar.addEventListener('click', toolbarClick);
toolTray.addEventListener('click', toolbarClick);
toolTray.addEventListener('pointerdown', (event) => event.stopPropagation());
toolSheet.addEventListener('click', toolbarClick);
toolSheet.addEventListener('pointerdown', (event) => event.stopPropagation());
listen(viewport, 'pointerdown', closeToolSheet);
listen(window, 'keydown', (event) => {
  if (event.key === 'Escape' && dockStrip) {
    event.stopPropagation();
    dockStrip = null;
    buildToolbar(currentTools());
  } else if (event.key === 'Escape' && !toolSheet.hidden) {
    event.stopPropagation();
    closeToolSheet();
  }
}, true);

function loadMode() {
  try {
    return localStorage.getItem(MODE_KEY) === 'on';
  } catch {
    return false;
  }
}

function applyMode() {
  root.classList.toggle('is-vivid', vivid);
  const row = host.querySelector('.page-menu [data-action="colour"]');
  if (row) row.setAttribute('aria-checked', String(vivid));
  if (layout) buildToolbar(currentTools());
}

// In a MeetSphere call everyone sees the board in one look. The board keeps it (its root space's `look`):
// whoever opens the board in the call first sets it from their own choice, and from then on the Colour switch
// changes it for everyone in the call. Outside a call the look is each browser's own.
const inCall = root.classList.contains('in-call');

function sharedLook() {
  const look = doc && doc.spaces[ROOT] ? doc.spaces[ROOT].look : undefined;
  return look === 'colour' ? true : look === 'black-and-white' ? false : null;
}

function followSharedLook() {
  if (!inCall) return;
  const shared = sharedLook();
  if (shared === null || shared === vivid) return;
  vivid = shared;
  applyMode();
}

function chooseColour(on) {
  vivid = on;
  if (inCall && !viewOnly) {
    spaceData(ROOT).look = on ? 'colour' : 'black-and-white';
    commit();
  } else {
    try {
      localStorage.setItem(MODE_KEY, on ? 'on' : 'off');
    } catch {
      // Without storage the choice lasts until the page is left.
    }
  }
  applyMode();
}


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

function deleteSelection(word = 'Deleted') {
  if (!selection) return;
  const previous = selection;
  const count = previous.ids.length;
  say(count === 1 ? word : `${count} ${word.toLowerCase()}`, { label: 'Undo', run: () => undo() });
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

// On a phone, writing on something small on the board brings it close first, high on the screen where the
// keyboard will not cover it; the board goes back to where it was when the writing ends.
// A board still settling from a move gets this long to finish before the close-up gives up.
const CLOSE_UP_WAIT_MS = 1500;

function closeUpForWriting(spaceId, item) {
  if (!layout || layout.kind !== 'phone' || spaceId !== activeId || !['sticky', 'shape', 'text'].includes(item.type)) return () => {};
  let back = null;
  let over = false;
  const started = performance.now();
  const come = () => {
    if (over || activeId !== spaceId) return;
    if (mode !== 'board') {
      if (mode === 'travel' && performance.now() - started < CLOSE_UP_WAIT_MS) requestAnimationFrame(come);
      return;
    }
    const rt = runtime(spaceId);
    const r = itemRect(spaceId, item);
    const width = item.type === 'text' ? Math.max(r.w, layout.W * 0.5) : r.w;
    const z = clamp((layout.vw * BOARD.writeCloseUp) / width, BOARD.minZoom, BOARD.maxZoom);
    if (z <= rt.camera.z * 1.05) return;
    back = { ...rt.camera };
    animateCamera({ z, x: layout.vw / 2 - (r.x + width / 2) * z, y: BOARD.writeTopPx - r.y * z });
  };
  come();
  // Writing that ends while the close-up is still on its way goes back once it has arrived.
  const goBack = () => {
    if (!back || activeId !== spaceId) return;
    if (mode === 'board') animateCamera(back);
    else if (gliding) requestAnimationFrame(goBack);
  };
  return () => {
    over = true;
    goBack();
  };
}

function editItem(spaceId, item) {
  const p = runtime(spaceId).els.get(item.id);
  if (!p) return;
  clearSelection();
  const field = { section: 'label', text: 'text', sticky: 'text', shape: 'text', board: 'title', link: 'label' }[item.type];
  const node = item.type === 'section' ? p.label
    : item.type === 'sticky' || item.type === 'shape' ? p.el.firstChild
      : item.type === 'board' ? p.el.querySelector(':scope > .board-label')
        : item.type === 'link' ? p.label : p.el;
  if (!field || !node) return;
  const goBack = closeUpForWriting(spaceId, item);
  editText(node, (text) => {
    goBack();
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

// A right click, or a long press on a touch screen, picks a card or an item without opening it: the selection
// bar then offers what can be done with it.
listen(viewport, 'contextmenu', (event) => {
  if (mode !== 'board' || viewOnly) return;
  const cardEl = activeId === ROOT ? event.target.closest('.card') : null;
  const node = event.target.closest('[data-item]');
  const id = cardEl ? `card:${cardEl.dataset.index}` : node && node.dataset.space === activeId ? node.dataset.item : null;
  if (!id) return;
  event.preventDefault();
  if (touch) touch.pressed = true;
  if (!isSelected(activeId, id)) select(activeId, id);
});

viewport.addEventListener('dblclick', (event) => {
  if (mode !== 'board' || tool !== 'select' || viewOnly) return;
  const node = event.target.closest('[data-item]');
  if (!node || node.dataset.space !== activeId) return;
  const item = findItem(activeId, node.dataset.item);
  if (item && item.type === 'embed') goLive(node);
  else if (item && item.type !== 'ink') editItem(activeId, item);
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

// Guides: while something is moved, sized or drawn, a field of marks shows around the hand, in steps of the
// board that keep a steady size on screen, and a move settles onto them. Alt moves freely.
function guideStep(z) {
  const [fewest, most] = BOARD.guidePx;
  let step = layout.W * BOARD.guideStep * z;
  while (step < fewest) step *= 2;
  while (step > most) step /= 2;
  return step;
}

/** Lays the marks out for the board as it is now: their step for the zoom, their offset for where it has moved. */
function placeGuides() {
  const { x, y, z } = runtime(activeId).camera;
  const step = guideStep(z);
  const mark = getComputedStyle(guides).getPropertyValue('--guide-mark').trim();
  const key = `${step}|${mark}`;
  if (guides.dataset.key !== key) {
    const c = step / 2;
    const arm = BOARD.guideArmPx;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${step}" height="${step}"><path d="M${c - arm} ${c}h${arm * 2}M${c} ${c - arm}v${arm * 2}" stroke="${mark}" stroke-width="1.5" fill="none"/></svg>`;
    guides.style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
    guides.dataset.key = key;
  }
  guides.style.setProperty('--guide-step', `${step}px`);
  guides.style.setProperty('--guide-x', `${((x % step) + step) % step}px`);
  guides.style.setProperty('--guide-y', `${((y % step) + step) % step}px`);
}

function showGuides(event) {
  placeGuides();
  const box = viewport.getBoundingClientRect();
  guides.style.setProperty('--hand-x', `${event.clientX - box.left}px`);
  guides.style.setProperty('--hand-y', `${event.clientY - box.top}px`);
  guides.classList.add('is-on');
}

// The grid shows either around what is moved, sized or drawn (the board stays clean otherwise), or over the
// whole board, where a move also lines up with it when it comes close. Each browser keeps its own choice.
const GRID_KEY = 'xdocs-grid';
let gridEverywhere = (() => {
  try {
    return localStorage.getItem(GRID_KEY) === 'everywhere';
  } catch {
    return false;
  }
})();
const gridButton = zoomControl.querySelector('[data-zoom="grid"]');

function applyGrid() {
  guides.classList.toggle('is-everywhere', gridEverywhere);
  // The board's camera lays the marks out as soon as it is placed (applyCamera), so a grid chosen before the
  // board is drawn waits for it.
  if (gridEverywhere && layout && spaces.get(activeId)) placeGuides();
  if (gridButton) {
    const label = gridEverywhere ? 'Grid on the whole board (Shift+G)' : 'Grid only around what moves (Shift+G)';
    gridButton.setAttribute('aria-pressed', String(gridEverywhere));
    gridButton.setAttribute('aria-label', label);
    gridButton.title = label;
  }
}

function toggleGrid() {
  gridEverywhere = !gridEverywhere;
  try {
    localStorage.setItem(GRID_KEY, gridEverywhere ? 'everywhere' : 'around');
  } catch {
    // Without storage the choice lasts until the page is left.
  }
  applyGrid();
  say(gridEverywhere ? 'Grid on the whole board' : 'Grid only around what moves');
}

function hideGuides() {
  guides.classList.remove('is-on');
}

/**
 * A move snaps only when it comes close: back to where this drag started, once it has been away from there, or
 * into line with the things around it (their edges and centres, across and down). Anywhere else it goes exactly
 * where the hand puts it, so anything can be put back where it was, a small move stays small, and nothing jumps
 * to an invisible grid.
 */
function snapMove(g, wx, wy, free) {
  const entries = g.entries;
  const lead = entries.find((entry) => entry.origin && !Array.isArray(entry.origin));
  if (free || !lead) return [wx, wy];
  const z = runtime(activeId).camera.z;
  const pull = BOARD.snapPx / z;
  if (Math.hypot(wx, wy) > pull * 2) g.leftOrigin = true;
  const home = Boolean(g.leftOrigin);
  const size = lead.card !== undefined ? cardRect(lead.card) : itemRect(activeId, lead.item);
  const moving = new Set(entries.map((entry) => (entry.card !== undefined ? `card:${entry.card}` : entry.item.id)));
  const others = [];
  if (activeId === ROOT) doc.cards.forEach((_, i) => !moving.has(`card:${i}`) && others.push(cardRect(i)));
  for (const item of spaceData(activeId).items) if (!moving.has(item.id) && item.type !== 'link' && !item.points) others.push(itemRect(activeId, item));
  const align = (start, length, d, lines) => {
    if (home && Math.abs(d) <= pull) return 0;
    const mine = [start + d, start + d + length / 2, start + d + length];
    let best = null;
    for (const line of lines)
      for (const at of mine) {
        const gap = line - at;
        if (Math.abs(gap) <= pull && (best === null || Math.abs(gap) < Math.abs(best))) best = gap;
      }
    return best === null ? d : d + best;
  };
  const xs = others.flatMap((r) => [r.x, r.x + r.w / 2, r.x + r.w]);
  const ys = others.flatMap((r) => [r.y, r.y + r.h / 2, r.y + r.h]);
  if (gridEverywhere) {
    // The grid line nearest each edge, for the grid shown everywhere.
    const step = guideStep(z) / z;
    const near = (v) => Math.round(v / step) * step;
    xs.push(near(lead.origin.x + wx), near(lead.origin.x + wx + size.w));
    ys.push(near(lead.origin.y + wy), near(lead.origin.y + wy + size.h));
  }
  return [align(lead.origin.x, size.w, wx, xs), align(lead.origin.y, size.h, wy, ys)];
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

/** A new board: nothing on it yet, and the frame its empty view shows. */
function newSpace() {
  const id = newId('b');
  doc.spaces[id] = { id, title: '', items: [], frame: { x: 0, y: 0, w: layout.W * BOARD.emptyBounds[0], h: layout.W * BOARD.emptyBounds[1] } };
  return id;
}

function createBoardItem(x, y, w, h) {
  const space = newSpace();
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

// A finger draws when a drawing tool is chosen; with Select it moves what it lands on, the way a hand moves
// paper on a desk, and the bare board under it moves the board; two fingers pan and pinch. It takes the resize
// and connect handles too. A tap picks (a page or a board's picture opens), a tap on what is already picked
// writes in it, and a finger held still picks without opening anything.
let drawingPointer = null;
let fingerEditing = false;
const fingerDraws = (event) => event.pointerType === 'touch' && tool !== 'select' && (!viewOnly || (canComment && tool === 'comment'));
const fingerEdits = (event) => {
  if (event.pointerType !== 'touch' || tool !== 'select' || mode !== 'board' || viewOnly) return false;
  if (event.target.closest('.resize-handle, .connect-dot, .link-handle')) return true;
  if (activeId === ROOT && event.target.closest('.card')) return true;
  const node = event.target.closest('[data-item]');
  if (!node || node.dataset.space !== activeId) return false;
  const item = findItem(activeId, node.dataset.item);
  // A line is thin: one that is not picked lets the board move under the finger.
  return Boolean(item && (item.type !== 'link' || isSelected(activeId, item.id)));
};
const ownPointer = (event) => event.pointerType !== 'touch' || event.pointerId === drawingPointer;

function onPointerDown(event) {
  if (event.button !== 0 && event.button !== 1) return;
  // A page has its own rules for a finger: it scrolls the page, except on what sits on it (onPagePointerDown).
  if (mode === 'reading') {
    fingerEditing = false;
    onPagePointerDown(event);
    return;
  }
  const edits = fingerEdits(event);
  if (event.pointerType === 'touch' && !fingerDraws(event) && !edits) return;
  if (event.pointerType === 'touch') drawingPointer = event.pointerId;
  fingerEditing = edits;
  if (mode !== 'board') return;
  if (event.target.closest('.toolbar')) return;
  if (event.target.closest('[contenteditable="true"]')) return;
  if (isEditing()) document.activeElement.blur();
  const start = { x: event.clientX, y: event.clientY };
  const at = toWorld(activeId, start.x, start.y);
  if (tool === 'comment' && event.button === 0) {
    event.preventDefault();
    const k = CANON / layout.W;
    const spot = { kind: 'board', space: activeId, x: toThousandths(at.x * k), y: toThousandths(at.y * k) };
    // Left on a thing, the pin goes where the thing goes; on the bare board it stays put.
    const on = event.target.closest('[data-item]');
    const thing = on && on.dataset.space === activeId ? findItem(activeId, on.dataset.item) : null;
    const r = thing && thing.type !== 'link' ? itemRect(activeId, thing) : null;
    if (r && r.w > 0 && r.h > 0) {
      Object.assign(spot, { item: thing.id, fx: toThousandths(clamp((at.x - r.x) / r.w, 0, 1)), fy: toThousandths(clamp((at.y - r.y) / r.h, 0, 1)) });
    }
    startDraft(spot);
    setTool('select');
    return;
  }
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
  if (spaceHeld || event.button === 1 || tool === 'hand') {
    letGoOfSpeaker();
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
      const wasSelected = isSelected(activeId, id);
      // A finger picks once it is clear what it means: on lifting (a tap), on moving (a drag) or on holding.
      // Picking at once would swap the dock for actions under a tap that is about to open a page.
      const later = event.pointerType === 'touch' && !wasSelected;
      if (!wasSelected && !later) select(activeId, id);
      if (item && item.type === 'link') return;
      gesture = {
        type: 'group',
        start,
        entries: later ? [] : groupEntries(),
        pick: later ? id : null,
        wasSelected,
        card: cardEl ? Number(cardEl.dataset.index) : -1,
        item,
        onThumb: Boolean(event.target.closest('.thumb')),
        moved: false,
      };
      if (event.pointerType === 'touch') {
        const g = gesture;
        g.pressTimer = setTimeout(() => {
          if (gesture !== g || g.moved) return;
          pickNow(g);
          g.pressed = true;
          if (navigator.vibrate) navigator.vibrate(12);
        }, MOTION.pressMs);
      }
    } else {
      gesture = { type: 'marquee', start, from: at, additive: event.shiftKey, moved: false };
      if (!event.shiftKey) clearSelection();
    }
  } else if (tool === 'connector') {
    gesture = { type: 'connector', from: endAt(start.x, start.y), start, moved: false };
  } else if (tool === 'pen' || tool === 'marker' || tool === 'tape') {
    gesture = { type: 'ink', kind: tool, points: [[at.x, at.y]], start, moved: false };
  } else if (tool === 'eraser') {
    gesture = { type: 'erase', ids: new Set(), last: [at.x, at.y], start, moved: false };
    eraseAlong(gesture, at);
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

/** A finger's pick that waited for its meaning: made now, and the drag takes what it picked. */
function pickNow(g) {
  if (!g.pick) return;
  select(activeId, g.pick);
  g.entries = groupEntries();
  g.pick = null;
}

/** Everything a drag moved goes back where it was: a second finger came down to pinch instead. */
function undoGroupMove(g) {
  for (const entry of g.entries) {
    if (entry.card !== undefined) {
      cardEls[entry.card].classList.remove('is-dragging');
      doc.cards[entry.card] = { ...entry.origin };
      placeCard(entry.card);
    } else {
      moveItem(entry.item, entry.origin, 0, 0);
      renderItem(activeId, entry.item);
    }
  }
  rerenderLinks(activeId);
  renderHandle(activeId);
  hideGuides();
}

function onPointerMove(event) {
  if (mode === 'reading') {
    onPagePointerMove(event);
    return;
  }
  if (!gesture || !ownPointer(event)) return;
  const dx = event.clientX - gesture.start.x;
  const dy = event.clientY - gesture.start.y;
  const slop = event.pointerType === 'touch' ? MOTION.touchSlopPx : MOTION.dragThresholdPx;
  if (!gesture.moved && Math.hypot(dx, dy) < slop) return;
  if (!gesture.moved) capture(gesture);
  if (!gesture.moved && gesture.type === 'group') {
    clearTimeout(gesture.pressTimer);
    pickNow(gesture);
  }
  gesture.moved = true;
  const rt = runtime(activeId);
  let wx = dx / rt.camera.z;
  let wy = dy / rt.camera.z;
  const at = toWorld(activeId, event.clientX, event.clientY);
  if (gesture.type === 'resize' || gesture.type === 'draw') showGuides(event);

  if (gesture.type === 'pan' || gesture.type === 'view') {
    viewport.classList.add('is-panning');
    rt.camera = { ...rt.camera, x: gesture.origin.x + dx, y: gesture.origin.y + dy };
    applyCamera(activeId);
  } else if (gesture.type === 'group') {
    showGuides(event);
    [wx, wy] = snapMove(gesture, wx, wy, event.altKey);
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
    preview('preview-link', [svgElement('path', { d: g.line, class: 'line' }), svgElement('path', { d: g.head, class: 'head' })]);
  } else if (gesture.type === 'ink') {
    const last = gesture.points[gesture.points.length - 1];
    // Tape goes straight from where it was pressed to the pointer; pen and highlighter follow the hand.
    if (gesture.kind === 'tape') gesture.points = [gesture.points[0], [at.x, at.y]];
    else if (Math.hypot(at.x - last[0], at.y - last[1]) * rt.camera.z >= BOARD.inkMinStepPx) gesture.points.push([at.x, at.y]);
    const stroke = { kind: gesture.kind, size: toolSizes[gesture.kind] };
    preview('preview-ink', [svgElement('path', { d: strokePath(stroke, gesture.points), class: inkClass(stroke, 'stroke') })]);
  } else if (gesture.type === 'erase') {
    eraseAlong(gesture, at);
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
  const byFinger = event.pointerType === 'touch';
  setTimeout(() => (fingerEditing = false));
  if (mode === 'reading') {
    onPagePointerUp(event);
    return;
  }
  if (!gesture || !ownPointer(event)) return;
  const g = gesture;
  gesture = null;
  hideGuides();
  viewport.classList.remove('is-panning');
  const rt = runtime(activeId);
  const at = toWorld(activeId, event.clientX, event.clientY);
  const W = layout.W;
  const big = (w, h) => Math.min(w, h) * rt.camera.z >= BOARD.minDrawPx;

  if (g.type === 'view') {
    if (!g.moved && g.card >= 0) requestOpenPage(g.card);
    else if (!g.moved && g.board) requestOpenBoard(g.board);
  } else if (g.type === 'group') {
    clearTimeout(g.pressTimer);
    cardEls.forEach((card) => card.classList.remove('is-dragging'));
    if (g.moved) {
      commit();
      for (const entry of g.entries) if (entry.item && entry.item.type === 'board') refreshThumb(entry.item.space);
    } else if (g.pressed) {
      // Held: picked, and nothing opens.
    } else if (g.card >= 0) {
      requestOpenPage(g.card);
    } else if (g.item && g.item.type === 'board' && g.onThumb) {
      requestOpenBoard(g.item);
    } else if (g.pick) {
      select(activeId, g.pick);
    } else if (byFinger && g.wasSelected && g.item && g.item.type !== 'ink' && g.item.type !== 'image') {
      // A finger has no double-click: a tap on what is already picked writes in it.
      editItem(activeId, g.item);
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
    const size = toolSizes[g.kind] === 'thick' ? { size: 'thick' } : {};
    if (g.kind === 'tape') {
      const [a, b] = g.points;
      if (b && Math.hypot(b[0] - a[0], b[1] - a[1]) * rt.camera.z >= BOARD.tapeMinPx) addItem({ id: newId('k'), type: 'ink', kind: 'tape', points: [a, b].map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]), color: toolColours.tape });
    } else if (points.length >= 2) addItem({ id: newId('k'), type: 'ink', kind: g.kind, points, color: toolColours[g.kind], ...size });
  } else if (g.type === 'erase') {
    for (const id of g.ids) runtime(activeId).els.get(id)?.group?.classList.remove('is-erasing');
    if (g.ids.size) deleteItems(activeId, [...g.ids]);
  } else if (g.type === 'place') {
    let item;
    if (tool === 'sticker') {
      const size = W * BOARD.stickerSize;
      const tilt = Math.round((Math.random() * 2 - 1) * BOARD.stickerTilt);
      addItem({ id: newId('m'), type: 'sticker', kind: stickerKind, x: g.at.x - size / 2, y: g.at.y - size / 2, size, tilt });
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
    if (item.type === 'shape') select(activeId, item.id);
    else editItem(activeId, item);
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

// On a phone the pick's actions take the dock's place: one row, each mark with its name under it. Its styles
// and the rarer actions open in a sheet above that row only when asked for, so nothing covers the board.
const pickDocked = () => Boolean(layout && (layout.kind === 'phone' || layout.vh < BOARD.shortPx));
let pickSheet = null;
let pickSheetFor = '';

function rowButton(action, icon, label, extra) {
  const button = barButton(action, icon, label);
  button.classList.add('bar-action');
  button.insertAdjacentHTML('beforeend', `<span>${label}</span>`);
  if (extra) extra(button);
  return button;
}

function sheetToggle(name, icon, label, colour) {
  return rowButton(`sheet:${name}`, icon, label, (button) => {
    button.setAttribute('aria-expanded', String(pickSheet === name));
    if (colour) button.style.setProperty('--c', colour);
  });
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
  const docked = pickDocked();
  const ids = JSON.stringify(selection.ids);
  if (ids !== pickSheetFor) {
    pickSheetFor = ids;
    pickSheet = null;
  }
  const full = JSON.stringify([signature, docked, pickSheet]);
  if (selectionBar.dataset.signature === full && !selectionBar.hidden) {
    positionSelectionBar();
    return;
  }
  selectionBar.dataset.signature = full;
  selectionBar.replaceChildren();
  selectionBar.classList.toggle('is-docked', docked);
  root.classList.toggle('pick-docked', docked);
  // Each kind of style is a strip: a wide screen shows them all in its bar, a phone one at a time in its row.
  const strips = {};
  const names = { rect: 'Rectangle', rounded: 'Rounded rectangle', ellipse: 'Ellipse', diamond: 'Diamond', triangle: 'Triangle', slant: 'Slanted' };
  if (shapes.length) strips.shape = [barGroup(...SHAPE_KINDS.map((kind) => barButton(`shape:${kind}`, `shape-${kind}`, names[kind], same(shapes, 'shape', kind))))];
  if (links.length) {
    const styleNames = { elbow: 'Elbow line', curve: 'Curved line', straight: 'Straight line' };
    const headNames = { end: 'Arrow at the end', both: 'Arrows at both ends', none: 'No arrows' };
    strips.line = [
      barGroup(...CONNECTOR_STYLES.map((style) => barButton(`style:${style}`, `connector-${style}`, styleNames[style], links.every((it) => (it.style || 'straight') === style)))),
      barGroup(...HEAD_KINDS.map((heads) => barButton(`heads:${heads}`, `heads-${heads}`, headNames[heads], links.every((it) => (it.heads || 'end') === heads)))),
    ];
  }
  if (texts.length) {
    const sizeNames = { s: 'Small text', m: 'Medium text', l: 'Large text' };
    strips.size = [barGroup(...Object.entries(BOARD.textSizes).map(([key, value]) => barButton(`text:${key}`, `text-${key}`, sizeNames[key], texts.every((it) => (it.fs || 1) === value))))];
  }
  if (colourables.length) {
    const swatches = element('div', 'bar-group swatches');
    const shared = colourables.every((it) => it.color === colourables[0].color) ? colourables[0].color : null;
    swatches.append(...colourButtons(shared, true));
    strips.colour = [swatches];
  }
  const styles = Object.values(strips).flat();
  const alignNames = { left: 'Align left', centre: 'Align centres', right: 'Align right', top: 'Align tops', middle: 'Align middles', bottom: 'Align bottoms' };
  const align = movable >= 2 ? barGroup(...Object.keys(alignNames).map((dir) => barButton(`align:${dir}`, `align-${dir}`, alignNames[dir]))) : null;
  if (docked) {
    buildDockedPick({ items, cards, strips, align, colourables });
    return;
  }
  // Colour is one button showing the colour in use; its twelve colours and the wheel open just above the bar,
  // so the bar stays short and covers no more of the board than its actions need.
  if (strips.colour) {
    const shared = colourables.every((it) => it.color === colourables[0].color) ? colourables[0].color : null;
    const toggle = element('button', `swatch is-toggle${shared ? '' : ' is-mixed'}`);
    toggle.type = 'button';
    toggle.dataset.action = 'sheet:colour';
    toggle.setAttribute('aria-label', 'Colour');
    toggle.title = 'Colour';
    toggle.setAttribute('aria-expanded', String(pickSheet === 'colour'));
    if (shared) toggle.style.setProperty('--c', colourValue(shared));
    selectionBar.append(barGroup(toggle));
    if (pickSheet === 'colour') {
      const sheet = element('div', 'pick-colours');
      sheet.setAttribute('role', 'group');
      sheet.setAttribute('aria-label', 'Colours');
      sheet.append(...strips.colour[0].children);
      selectionBar.append(sheet);
    }
  }
  selectionBar.append(...styles.filter((part) => !strips.colour || !strips.colour.includes(part)));
  if (align) selectionBar.append(align);
  if (cards.length === 1 && !items.length && !viewOnly) selectionBar.append(barGroup(barButton('rename', 'rename', 'Rename (F2)')));
  if (cards.length && !items.length && !viewOnly) {
    selectionBar.append(barGroup(
      barButton('duplicate', 'duplicate', cards.length === 1 ? 'Duplicate page' : 'Duplicate pages'),
      barButton('remove', 'remove', cards.length === 1 ? 'Delete page' : 'Delete pages'),
    ));
  }
  if (items.length) {
    const writing = activeId === ROOT && items.some((it) => it.type === 'sticky') ? barButton('write-up', 'write-up', 'Write up as a page') : null;
    if (writing) {
      writing.classList.add('has-words');
      writing.insertAdjacentHTML('beforeend', '<span>Write up</span>');
    }
    selectionBar.append(barGroup(
      ...(writing ? [writing] : []),
      barButton('front', 'front', 'Bring to front'),
      barButton('back', 'back', 'Send to back'),
      barButton('duplicate', 'duplicate', 'Duplicate (Ctrl+D)'),
      barButton('remove', 'remove', 'Delete'),
    ));
  }
  selectionBar.hidden = false;
  closeToolSheet();
  positionSelectionBar();
  const colours = selectionBar.querySelector('.pick-colours');
  if (colours) colours.classList.toggle('opens-down', selectionBar.getBoundingClientRect().top < colours.offsetHeight + BOARD.besideZoomPx * 4);
  requestAnimationFrame(keepPickedInView);
}

/**
 * The phone's pick: one row in the dock's place, every button one line high. Done, then marks for what the pick
 * is for; Colour, Shape, Line, Size and More swap the row for their choices, with a mark to come back.
 */
// A narrow row keeps Done, Colour, Delete and More; what it has no room for waits behind More, in this order.
const PICK_DEMOTE_ORDER = ['write-up', 'duplicate', 'sheet:size', 'sheet:line', 'sheet:shape'];
let pickDemoted = [];
let pickDemotedFor = '';

function buildDockedPick(parts) {
  const { items, cards, strips, align, colourables } = parts;
  const fitKey = `${JSON.stringify(selection ? selection.ids : [])}|${layout ? layout.vw : 0}`;
  if (pickDemotedFor !== fitKey) {
    pickDemoted = [];
    pickDemotedFor = fitKey;
  }
  const row = element('div', 'bar-row');
  const more = [];
  if (items.length) {
    const front = rowButton('front', 'front', 'To front');
    const back = rowButton('back', 'back', 'To back');
    for (const button of [front, back]) button.classList.add('has-words');
    more.push(front, back);
    if (align) more.push(sheetToggle('align', 'align-left', 'Align'));
  } else if (align) more.push(...align.children);
  const choices = { ...strips, more, align: align ? [...align.children] : [] };
  const open = pickSheet && choices[pickSheet] && choices[pickSheet].length ? pickSheet : null;
  pickSheet = open;
  if (open) {
    row.classList.add('is-choosing');
    // Align sits inside More for things on the board: its way back is to More; every other way back is home.
    const via = open === 'align' && items.length ? 'more' : open;
    const leave = rowButton(via === open ? `sheet:${open}` : `sheet:${via}`, 'back-to', via === open ? 'Back to the actions' : 'Back to More');
    leave.classList.add('bar-leave');
    row.append(leave, ...choices[open]);
  } else {
    const done = rowButton('done', 'done', 'Done');
    done.classList.add('has-words', 'bar-done');
    row.append(done);
    if (items.length) {
      if (strips.colour) row.append(sheetToggle('colour', 'style', 'Colour', colourValue(colourables[0].color)));
      const placed = [];
      if (strips.shape) placed.push(sheetToggle('shape', 'shape-rounded', 'Shape'));
      if (strips.line) placed.push(sheetToggle('line', 'connector-curve', 'Line'));
      if (strips.size) placed.push(sheetToggle('size', 'text-m', 'Size'));
      if (activeId === ROOT && items.some((it) => it.type === 'sticky')) placed.push(rowButton('write-up', 'write-up', 'Write up'));
      placed.push(rowButton('duplicate', 'duplicate', 'Duplicate'));
      for (const button of placed) {
        if (pickDemoted.includes(button.dataset.action)) {
          button.classList.add('has-words');
          more.unshift(button);
        } else row.append(button);
      }
      row.append(rowButton('remove', 'remove', 'Delete'));
      if (more.length) row.append(sheetToggle('more', 'more', 'More'));
    } else if (cards.length && !viewOnly) {
      if (cards.length === 1) row.append(rowButton('open', 'open', 'Open'), rowButton('rename', 'rename', 'Rename'));
      row.append(rowButton('duplicate', 'duplicate', 'Duplicate'), rowButton('remove', 'remove', 'Delete'));
      if (align) row.append(sheetToggle('align', 'align-left', 'Align'));
    }
  }
  selectionBar.append(row);
  selectionBar.hidden = false;
  // Too wide for its row: the next action in line goes behind More, and the row is made again.
  if (!open && items.length && row.scrollWidth > row.clientWidth + 1) {
    const next = PICK_DEMOTE_ORDER.find((action) => !pickDemoted.includes(action) && row.querySelector(`[data-action="${action}"]`));
    if (next) {
      pickDemoted.push(next);
      selectionBar.replaceChildren();
      buildDockedPick(parts);
      return;
    }
  }
  closeToolSheet();
  positionSelectionBar();
  requestAnimationFrame(keepPickedInView);
}

// On a phone the picked thing's actions sit above the dock; if they would cover it, the board slides up
// until it clears them.
function keepPickedInView() {
  if (!layout || layout.kind !== 'phone' || mode !== 'board' || gesture || selectionBar.hidden) return;
  const rect = selectionRect();
  if (!rect) return;
  const c = runtime(activeId).camera;
  const bottom = (rect.y + rect.h) * c.z + c.y;
  const top = rect.y * c.z + c.y;
  const clear = selectionBar.getBoundingClientRect().top - BOARD.fitGapPx;
  const lift = bottom - clear;
  if (lift <= 0) return;
  // Never past the header: a tall pick keeps its top in view rather than its bottom.
  const room = Math.max(0, top - BOARD.writeTopPx);
  animateCamera({ ...c, y: c.y - Math.min(lift, room) });
}

function positionSelectionBar() {
  if (selectionBar.hidden) return;
  const rect = selectionRect();
  // On a phone the bar is docked: it stays while the board moves under it.
  if (pickDocked() && rect && (mode === 'board' || mode === 'travel')) {
    selectionBar.style.transform = '';
    return;
  }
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
  const { edge, band } = frameInsets();
  const x = clamp(left + (rect.w * c.z) / 2 - width / 2, edge, layout.vw - width - edge);
  // Above the pick, unless that covers something else on the board (a card, its name, another item) or the
  // header; then below it, if below is clear; above stays the rule when both are covered.
  const headerBottom = band + host.querySelector('.chrome').offsetHeight;
  const dockTop = toolbar.getBoundingClientRect().top || layout.vh;
  const above = top - height - BOARD.barGapPx;
  const below = bottom + BOARD.barGapPx;
  const others = pickedOthers(c);
  const covers = (y) => others.some((r) => r.left < x + width && r.right > x && r.top < y + height && r.bottom > y);
  const fitsAbove = above >= headerBottom + BOARD.fitGapPx;
  const fitsBelow = below + height <= dockTop - BOARD.fitGapPx;
  let y = above;
  if (!fitsAbove || (covers(above) && fitsBelow && !covers(below))) y = fitsBelow ? below : Math.max(headerBottom + BOARD.fitGapPx, above);
  selectionBar.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}

/** On screen, everything on the board that is not picked: the cards with their names, and the items. */
function pickedOthers(c) {
  const ids = new Set(selection ? selection.ids : []);
  const rects = [];
  const W = layout.W;
  if (activeId === ROOT) {
    doc.cards.forEach((_, i) => {
      if (ids.has(`card:${i}`)) return;
      const r = cardRect(i);
      rects.push({ x: r.x, y: r.y, w: r.w, h: r.h + W * (BOARD.labelGap + BOARD.labelHeight) });
    });
  }
  for (const item of spaceData(activeId).items) if (!ids.has(item.id) && item.type !== 'link') rects.push(itemRect(activeId, item));
  return rects.map((r) => ({ left: r.x * c.z + c.x, right: (r.x + r.w) * c.z + c.x, top: r.y * c.z + c.y, bottom: (r.y + r.h) * c.z + c.y }));
}

function reorder(toFront) {
  const items = selectedItems();
  if (!items.length) return;
  const space = spaceData(activeId);
  const chosen = new Set(items.map((it) => it.id));
  const picked = space.items.filter((it) => chosen.has(it.id));
  const rest = space.items.filter((it) => !chosen.has(it.id));
  space.items = toFront ? [...rest, ...picked] : [...picked, ...rest];
  stackSpace(activeId);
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

// A tap that picked something can end over the bar that just appeared: only a press that began on the bar
// counts (a key's click has no press, and counts too).
let barPressed = false;
selectionBar.addEventListener('pointerdown', (event) => {
  event.stopPropagation();
  barPressed = true;
});
listen(window, 'pointerdown', (event) => {
  if (!selectionBar.contains(event.target)) barPressed = false;
}, true);
selectionBar.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (!button || (!barPressed && event.detail !== 0)) return;
  barPressed = false;
  const [action, value] = button.dataset.action.split(':');
  if (action === 'done') {
    clearSelection();
    return;
  }
  if (action === 'open') {
    const [i] = selectedCards();
    if (i !== undefined) requestOpenPage(i);
    return;
  }
  if (action === 'sheet') {
    pickSheet = pickSheet === value ? null : value;
    buildSelectionBar();
    return;
  }
  // On a phone's one row a choice is made in one tap: the row goes back to the actions with it.
  if (pickDocked() && ['colour', 'shape', 'style', 'heads', 'text', 'align'].includes(action)) pickSheet = null;
  if (action === 'shape') applyToSelected('shape', (it) => { it.shape = value; });
  else if (action === 'style') applyToSelected('link', (it) => { it.style = value; });
  else if (action === 'heads') applyToSelected('link', (it) => { it.heads = value; });
  else if (action === 'text') applyToSelected('text', (it) => { it.fs = BOARD.textSizes[value]; });
  else if (action === 'colour') {
    recolourSelection(value);
    noteColour();
    buildSelectionBar();
  } else if (action === 'align') alignSelection(value);
  else if (action === 'front') reorder(true);
  else if (action === 'back') reorder(false);
  else if (action === 'duplicate') {
    const cards = selectedCards();
    if (cards.length && !selectedItems().length) [...cards].sort((a, b) => b - a).forEach((k) => duplicatePage(k));
    else duplicate();
  } else if (action === 'remove') removeSelection();
  else if (action === 'rename') renameCard(selectedCards()[0]);
  else if (action === 'write-up') writeUp();
});

/** Names a page from the board: its label under the card turns into a field. Enter keeps it, Esc lets it be. */
function renameCard(i) {
  if (viewOnly || !pages[i]) return;
  const label = labelEls[i];
  const t = label.firstChild;
  const before = titleOf(pages[i]).trim();
  let cancelled = false;
  t.textContent = before;
  t.classList.remove('is-untitled');
  label.classList.add('is-renaming');
  label.removeAttribute('aria-hidden');
  t.contentEditable = 'plaintext-only';
  t.setAttribute('role', 'textbox');
  t.setAttribute('aria-label', 'Page name');
  t.dataset.placeholder = UNTITLED;
  t.focus();
  window.getSelection().selectAllChildren(t);
  const onKey = (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      t.blur();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      cancelled = true;
      t.blur();
    }
  };
  const onBlur = () => {
    t.removeEventListener('keydown', onKey);
    t.removeEventListener('blur', onBlur);
    t.removeAttribute('contenteditable');
    t.removeAttribute('role');
    t.removeAttribute('aria-label');
    delete t.dataset.placeholder;
    label.classList.remove('is-renaming');
    label.setAttribute('aria-hidden', 'true');
    const name = t.textContent.replace(/\s+/g, ' ').trim();
    if (!cancelled && name !== before && pages[i]) {
      const key = textKey(pages[i], 'title');
      const change = textChange(store.readText(key), name);
      store.group(() => {
        if (change) store.editText(key, change);
        pages[i].title = name;
        commit();
      });
      fillSheet(i);
    }
    setLabel(i);
  };
  t.addEventListener('keydown', onKey);
  t.addEventListener('blur', onBlur);
}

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

/** The kind letter an id starts with (newId), so a copy's id is as long as its original's, never longer. */
function prefixOf(id) {
  return /^[a-z]/.test(id) ? id[0] : 'i';
}

/** A board and the boards inside it, copied with new ids into `into` (this screen's document unless said). */
function cloneSpaceFrom(clip, oldId, spaceMap, into = doc.spaces) {
  if (spaceMap.has(oldId)) return spaceMap.get(oldId);
  const source = clip.spaces[oldId];
  const id = newId('b');
  spaceMap.set(oldId, id);
  const itemMap = new Map();
  const items = source.items.map((it) => {
    const copy = JSON.parse(JSON.stringify(it));
    copy.id = newId(prefixOf(copy.id));
    itemMap.set(it.id, copy.id);
    if (copy.type === 'board') copy.space = cloneSpaceFrom(clip, copy.space, spaceMap, into);
    return copy;
  });
  for (const copy of items) {
    if (copy.type !== 'link') continue;
    for (const key of ['from', 'to']) if (copy[key].item !== undefined) copy[key].item = itemMap.get(copy[key].item);
  }
  into[id] = { id, title: source.title, items, ...(source.frame ? { frame: { ...source.frame } } : {}) };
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

/** Delete from the bar or the keys. Pages ask first, as a page holds so much; Undo brings them back too. */
async function removeSelection() {
  const cards = mode === 'board' ? selectedCards() : [];
  if (cards.length && !viewOnly) {
    const one = cards.length === 1;
    const name = one ? `“${titleOf(pages[cards[0]]).trim() || UNTITLED}”` : `${cards.length} pages`;
    const undo = preciseKeys() ? 'Undo (Ctrl+Z)' : 'Undo';
    const yes = await confirmAction({
      title: `Delete ${name}?`,
      body: `${one ? 'It goes' : 'They go'} for everyone on this surface. ${undo} brings ${one ? 'it' : 'them'} back.`,
      confirm: one ? 'Delete page' : 'Delete pages',
    });
    if (!yes) return;
  }
  deleteSelection();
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

// Undo or redo pressed while the view glides across the board waits for it to land, rather than being lost.
let gliding = false;
let stepAfterGlide = null;

function animateCamera(target) {
  if (mode !== 'board') return;
  const rt = runtime(activeId);
  const from = { ...rt.camera };
  mode = 'travel';
  gliding = true;
  animate(MOTION.settleMinMs + 120, MOTION.settle, (p) => {
    rt.camera = cameraBetween(from, target, p);
    applyCamera(activeId);
  }, () => {
    rt.camera = { ...target };
    mode = 'board';
    applyCamera(activeId);
    gliding = false;
    const step = stepAfterGlide;
    stepAfterGlide = null;
    if (step === 'undo') undo();
    else if (step === 'redo') redo();
  });
}

function zoomAround(z) {
  letGoOfSpeaker();
  const rt = runtime(activeId);
  const cx = layout.vw / 2;
  const cy = layout.vh / 2;
  const next = clamp(z, BOARD.minZoom, BOARD.maxZoom);
  const k = next / rt.camera.z;
  animateCamera({ x: cx - (cx - rt.camera.x) * k, y: cy - (cy - rt.camera.y) * k, z: next });
}

function fitView() {
  letGoOfSpeaker();
  animateCamera(activeId === ROOT ? fitCamera(spaceBounds(ROOT)) : boardCamera(activeId));
}

// Undo and redo show whether there is a step to take: dimmed, they still answer, and do nothing.
let canStep = { undo: false, redo: false };
function markHistory() {
  for (const button of host.querySelectorAll('[data-history]')) button.setAttribute('aria-disabled', String(!canStep[button.dataset.history]));
}
cleanups.push(
  store.onHistory((can) => {
    canStep = can;
    markHistory();
  }),
);

function undo() {
  if (gliding) stepAfterGlide = 'undo';
  if (mode === 'travel' || mode === 'zoom' || viewOnly) return;
  commit();
  store.undo();
}

function redo() {
  if (gliding) stepAfterGlide = 'redo';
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

/** What was picked and is still there: someone else's change, or an undo, never drops a pick it did not take away. */
function stillPicked(previous) {
  if (!previous) return null;
  if (previous.page !== undefined) {
    if (!pages[previous.page]) return null;
    const marks = pageMarks(previous.page);
    const there = new Set([...marks.ink, ...marks.stickies, ...marks.blocks].map((mark) => mark.id));
    const ids = previous.ids.filter((id) => there.has(id));
    return ids.length ? { page: previous.page, ids } : null;
  }
  const space = doc.spaces[previous.space];
  if (!space) return null;
  const there = new Set(space.items.map((item) => item.id));
  const ids = previous.ids.filter((id) => (id.startsWith('card:') ? Boolean(cardEls[Number(id.slice(5))]) : there.has(id)));
  return ids.length ? { space: previous.space, ids } : null;
}

function restore(next) {
  const previous = selection;
  doc = next;
  selection = stillPicked(previous);
  showTitle();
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
  cardEls.forEach((card, i) => card.classList.toggle('is-selected', isSelected(ROOT, `card:${i}`)));
  followSharedLook();
  updateChrome();
}

const imagePicker = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', multiple: true, hidden: true });
host.append(imagePicker);
imagePicker.addEventListener('change', () => {
  const files = [...imagePicker.files];
  imagePicker.value = '';
  imagePicker.blur();
  const forPage = imagePickFor;
  imagePickFor = null;
  if (forPage && mode === 'reading') insertImageBlocks(files, forPage.slug, forPage.after);
  else placeImages(files, { x: layout.vw / 2, y: layout.vh / 2 });
});
imagePicker.addEventListener('cancel', () => {
  imagePickFor = null;
});

// An image between a page's paragraphs: shrunk and kept with the surface as a board's images are, then put after
// the block it was asked for, as one step that undo takes back.
let imagePickFor = null;
function askImageBlock(afterId) {
  if (viewOnly || mode !== 'reading' || focus < 0) return;
  imagePickFor = { slug: pages[focus].slug, after: afterId };
  imagePicker.click();
}

async function insertImageBlocks(files, slug, afterId) {
  const images = files.filter((file) => file.type.startsWith('image/'));
  if (!images.length || viewOnly) return;
  const made = [];
  let refused = 0;
  for (const file of images) {
    try {
      const { blob, canvas, w, h } = await readImage(file);
      const src = uploadImage ? await uploadImage(blob) : canvas.toDataURL('image/webp', BOARD.imageQuality);
      if (!src) {
        refused += 1;
        continue;
      }
      made.push({ id: newId('b'), kind: 'image', src, w, h });
    } catch {
      // A file that is not a readable image is skipped.
    }
  }
  if (refused) say(refused === 1 ? "That image couldn't be uploaded. Try again in a moment." : `${refused} images couldn't be uploaded. Try again in a moment.`);
  const i = pageIndexOf(slug);
  if (!made.length || i < 0) return;
  const page = pages[i];
  store.group(() => {
    const at = afterId && afterId !== 'title' && afterId !== 'meta' ? blockIndex(page, afterId) : -1;
    page.blocks.splice(at + 1, 0, ...made);
    // A picture is never the page's last block: there is always a line after it to go on writing in.
    if (page.blocks[page.blocks.length - 1] === made[made.length - 1]) page.blocks.push({ id: newId('b'), kind: 'p' });
    commit();
  });
  fillSheet(i);
  say(made.length === 1 ? 'Image added' : `${made.length} images added`);
}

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
      canvas.toBlob(
        (blob) => (blob ? resolve({ blob, canvas, w: canvas.width, h: canvas.height }) : reject(new Error('unreadable image'))),
        'image/webp',
        BOARD.imageQuality,
      );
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
  let refused = 0;
  for (const [k, file] of images.entries()) {
    try {
      const { blob, canvas, w, h } = await readImage(file);
      // Images live with the surface on the server, so the shared board carries only their address. Only
      // without a server at all do they stay inside the board: one the server turned down is not placed,
      // since everyone would download it inside the board, every time.
      const src = uploadImage ? await uploadImage(blob) : canvas.toDataURL('image/webp', BOARD.imageQuality);
      if (!src) {
        refused += 1;
        continue;
      }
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
  if (refused) say(refused === 1 ? "That image couldn't be uploaded. Try again in a moment." : `${refused} images couldn't be uploaded. Try again in a moment.`);
  if (!placed.length) return;
  select(activeId, placed);
  commit();
  updateChrome();
}

viewport.addEventListener('dragover', (event) => {
  if ((mode === 'board' || mode === 'reading') && [...event.dataTransfer.types].includes('Files')) event.preventDefault();
});
viewport.addEventListener('drop', (event) => {
  if ((mode !== 'board' && mode !== 'reading') || viewOnly) return;
  event.preventDefault();
  if (mode === 'reading' && focus >= 0) {
    // On a page, after the paragraph it is dropped on.
    const anchor = blockAnchor(focus, sheetPoint(focus, event).y);
    insertImageBlocks([...event.dataTransfer.files], pages[focus].slug, anchor && anchor.dataset.block);
    return;
  }
  placeImages([...event.dataTransfer.files], { x: event.clientX, y: event.clientY });
});

let pastePending = false;
listen(window, 'paste', (event) => {
  if (mode !== 'board' || isEditing() || viewOnly) return;
  const files = [...(event.clipboardData?.files || [])].filter((file) => file.type.startsWith('image/'));
  event.preventDefault();
  pastePending = false;
  const text = (event.clipboardData?.getData('text/plain') || '').trim();
  if (files.length) placeImages(files, pointerAt || { x: layout.vw / 2, y: layout.vh / 2 });
  else if (figJamLink(text)) placeFigJamEmbed(text, null, pointerAt || undefined);
  else paste();
});

if (historyControl) {
  historyControl.addEventListener('click', (event) => {
    const button = event.target.closest('[data-history]');
    if (!button) return;
    if (button.dataset.history === 'undo') undo();
    else redo();
  });
}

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
  if (action === 'grid') toggleGrid();
});

function searchableText(item) {
  return [item.text, item.label, item.title].filter(Boolean).join(' ');
}

// ---- FigJam ----------------------------------------------------------------------------------------
// A FigJam board shows on the board live, from its link (pasted, or from the ⋯ menu), or comes across as xDocs'
// own stickies, shapes, text, sections, lines and tape (with a Figma token on the server).

/** FigJam's default sticky, in its own units: the size an xDocs sticky stands for when a board comes across. */
const FIGJAM_STICKY = 240;

/**
 * Where something new this size goes near a point: there, when that covers nothing already on the board; else just
 * to the right of everything on it, level with the point. The pick that follows brings it into view.
 */
function clearSpot(x, y, w, h) {
  const rects = spaceData(activeId).items.filter((it) => it.type !== 'link').map((it) => itemRect(activeId, it));
  if (activeId === ROOT) doc.cards.forEach((_, i) => rects.push(cardRect(i)));
  const covers = rects.some((r) => r.x < x + w && x < r.x + r.w && r.y < y + h && y < r.y + r.h);
  if (!covers) return { x, y };
  return { x: Math.max(...rects.map((r) => r.x + r.w)) + layout.W * BOARD.clearGap, y };
}

function placeFigJamEmbed(url, title, screenPoint = { x: layout.vw / 2, y: layout.vh / 2 }) {
  const w = layout.W * BOARD.embedWidth;
  const h = w * BOARD.embedAspect;
  const at = toWorld(activeId, screenPoint.x, screenPoint.y);
  const spot = clearSpot(at.x - w / 2, at.y - h / 2, w, h);
  const item = addItem({ id: newId('j'), type: 'embed', url, title: title || figJamLink(url)?.name || 'FigJam board', x: spot.x, y: spot.y, w, h });
  select(activeId, item.id);
  if (spot.x !== at.x - w / 2) flyTo({ x: spot.x, y: spot.y, w, h });
  return item;
}

function goLive(el) {
  for (const live of host.querySelectorAll('.embed.is-live')) if (live !== el) live.classList.remove('is-live');
  el.classList.add('is-live');
}
listen(
  document,
  'pointerdown',
  (event) => {
    for (const live of host.querySelectorAll('.embed.is-live')) if (!live.contains(event.target)) live.classList.remove('is-live');
  },
  true,
);

/** A board's things from FigJam, placed in the middle of the view at xDocs' scale, as one step to undo. */
function placeFigJam(items) {
  const things = items.filter((it) => it.kind !== 'link');
  if (!things.length) return 0;
  const left = Math.min(...things.map((t) => t.x));
  const top = Math.min(...things.map((t) => t.y));
  const right = Math.max(...things.map((t) => t.x + t.w));
  const bottom = Math.max(...things.map((t) => t.y + t.h));
  const scale = (layout.W * BOARD.stickySize) / FIGJAM_STICKY;
  const centre = toWorld(activeId, layout.vw / 2, layout.vh / 2);
  const spot = clearSpot(centre.x - ((right - left) * scale) / 2, centre.y - ((bottom - top) * scale) / 2, (right - left) * scale, (bottom - top) * scale);
  const ox = spot.x;
  const oy = spot.y;
  const at = (t) => ({ x: ox + (t.x - left) * scale, y: oy + (t.y - top) * scale, w: t.w * scale, h: t.h * scale });
  const ids = new Map();
  const made = [];
  // Sections first, so they sit under what is in them.
  for (const t of [...things.filter((it) => it.kind === 'section'), ...things.filter((it) => it.kind !== 'section')]) {
    const r = at(t);
    let item = null;
    if (t.kind === 'sticky') item = { id: newId('s'), type: 'sticky', x: r.x, y: r.y, size: Math.max(r.w, r.h), text: t.text, color: t.colour || 'lemon' };
    else if (t.kind === 'shape') item = { id: newId('r'), type: 'shape', shape: t.shape, x: r.x, y: r.y, w: r.w, h: r.h, text: t.text, color: t.colour || 'sky' };
    else if (t.kind === 'text') item = { id: newId('t'), type: 'text', x: r.x, y: r.y, text: t.text };
    else if (t.kind === 'section') item = { id: newId('f'), type: 'section', x: r.x, y: r.y, w: r.w, h: r.h, label: t.title, color: t.colour || 'mint' };
    else if (t.kind === 'tape') {
      const across = r.w >= r.h;
      const points = across ? [[r.x, r.y + r.h / 2], [r.x + r.w, r.y + r.h / 2]] : [[r.x + r.w / 2, r.y], [r.x + r.w / 2, r.y + r.h]];
      item = { id: newId('k'), type: 'ink', kind: 'tape', points, color: t.colour || 'lemon' };
    }
    if (!item) continue;
    ids.set(t.id, item.id);
    made.push(item);
  }
  for (const link of items.filter((it) => it.kind === 'link')) {
    if (ids.has(link.from) && ids.has(link.to)) made.push({ id: newId('l'), type: 'link', style: link.style, from: { item: ids.get(link.from) }, to: { item: ids.get(link.to) }, label: link.text });
  }
  spaceData(activeId).items.push(...made);
  renderSpace(activeId);
  commit();
  select(activeId, made.filter((it) => it.type !== 'link').map((it) => it.id));
  updateChrome();
  flyTo({ x: ox, y: oy, w: (right - left) * scale, h: (bottom - top) * scale });
  return made.length;
}

const FIGJAM_SAYS = {
  'no-token': 'Copying a FigJam board needs a Figma token on the server. Show it live instead, from ⋯.',
  'not-shared': "That board isn't open to the Figma account this server reads with.",
  'not-a-board': "That isn't a FigJam board's link.",
  busy: 'Figma is busy. Try again in a minute.',
};

async function askFigJam(copy) {
  const url = await askText({
    title: copy ? 'Copy a FigJam board here' : 'Show a FigJam board',
    body: copy ? 'Its stickies, shapes, text, sections, lines and tape come across as this board’s own, in one step.' : 'It shows live on this board; double-click it to work in it.',
    label: 'FigJam board link',
    placeholder: 'https://www.figma.com/board/…',
    confirm: copy ? 'Copy it here' : 'Show it',
  });
  if (!url) return;
  if (!figJamLink(url)) {
    say(FIGJAM_SAYS['not-a-board']);
    return;
  }
  if (!copy) {
    placeFigJamEmbed(url);
    return;
  }
  say('Reading the board from FigJam…');
  const answer = readFigJam ? await readFigJam(url).catch(() => ({ ok: false, error: 'unreachable' })) : { ok: false, error: 'no-token' };
  if (!answer.ok) {
    say(FIGJAM_SAYS[answer.error] || "FigJam couldn't be reached. Try again in a moment.");
    return;
  }
  const count = placeFigJam(answer.items || []);
  say(count ? `${count} ${count === 1 ? 'thing' : 'things'} from “${answer.name || 'FigJam'}”${answer.more ? ', the first 400' : ''}` : 'That board has nothing to copy yet.');
}

function searchMatches(query) {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return [];
  const found = [];
  if (activeId === ROOT) {
    pages.forEach((page, i) => {
      const words = `${titleOf(page)} ${metaOf(page)} ${page.blocks.map((b) => blockTextKeys(page, b).map((key) => wordsOf(key)).join(' ')).join(' ')}`;
      if (words.toLocaleLowerCase().includes(needle)) found.push({ label: titleOf(page).trim() || UNTITLED, kind: 'Page', rect: cardRect(i) });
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

// Inside a call the board is a frame of the call's page, and a press that is not on a field leaves the keys with
// the call: every shortcut would go there. A press anywhere on the surface brings the keys to it.
listen(
  host,
  'pointerdown',
  () => {
    if (!document.hasFocus()) window.focus();
  },
  true,
);
viewport.addEventListener('pointerdown', onPointerDown);
// Other people: their pointers on the board you are looking at, and their names in a row.
const peerLayer = element('div', 'peers');
const hereRow = element('div', 'here');
hereRow.setAttribute('aria-label', 'Also here');
host.append(peerLayer, hereRow);
const peerEls = new Map();
let peers = [];
/** The board is what is on screen, still or being zoomed by hand: other people's pointers and comment pins show. */
function onBoardView() {
  return mode === 'board' || (mode === 'zoom' && Boolean(zoomGesture) && zoomGesture.kind === 'free');
}
const PEER_ARROW = 'M2 2 L2 17 L6.6 12.8 L9.6 19.4 L12.4 18.1 L9.5 11.7 L15.6 11.4 Z';

function renderPeers() {
  // People can be here before this screen has measured itself; they are drawn once it has.
  if (!layout || !doc) return;
  const { x, y, z } = runtime(activeId).camera;
  const scale = (layout.W / CANON) * z;
  const shown = new Set();
  for (const peer of onBoardView() ? peers : []) {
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
    el.dataset.call = peer.call ?? '';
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
  renderPins();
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

// ---- Following the speaker, in a call ------------------------------------------------------------
// In a call each screen shares what of the board it has in view. Follow the speaker eases this view to the
// speaker's, as the call names them (held through pauses, so the board and the call's big frame change speaker
// together); without a view from them the board stays where it is. A pan or zoom of one's own lets go, with a note.
let followSpeaker = false;
let callSpeaker = null;
let followTarget = null;
let followFrame = 0;

function sendView() {
  if (!layout || mode !== 'board') return;
  const { x, y, z } = runtime(activeId).camera;
  const k = CANON / layout.W;
  const r = (v) => Math.round(v * 10) / 10;
  store.setView({ space: activeId, x: r((-x / z) * k), y: r((-y / z) * k), w: r((layout.vw / z) * k), h: r((layout.vh / z) * k) });
}

function followNow() {
  if (!followSpeaker || mode !== 'board' || !layout) return;
  const peer = callSpeaker ? peers.find((entry) => entry.call === callSpeaker) : null;
  const view = peer && peer.view;
  if (!view) return;
  if (view.space !== activeId) {
    // Into a board inside this one, where the speaker went; back out is theirs to show.
    if (activeId === ROOT && doc.spaces[view.space]) openLocation({ space: view.space });
    return;
  }
  const k = layout.W / CANON;
  followTarget = fitCamera({ x: view.x * k, y: view.y * k, w: view.w * k, h: view.h * k }, BOARD.maxZoom);
  if (!followFrame) followFrame = requestAnimationFrame(stepFollow);
}

function stepFollow() {
  followFrame = 0;
  if (!followSpeaker || !followTarget || mode !== 'board') return;
  const rt = runtime(activeId);
  const c = rt.camera;
  const t = followTarget;
  const ease = MOTION.followEase;
  const next = { x: c.x + (t.x - c.x) * ease, y: c.y + (t.y - c.y) * ease, z: c.z + (t.z - c.z) * ease };
  const settled = Math.abs(t.x - next.x) < 0.5 && Math.abs(t.y - next.y) < 0.5 && Math.abs(t.z - next.z) < 0.0005;
  rt.camera = settled ? { ...t } : next;
  applyCamera(activeId);
  if (!settled) followFrame = requestAnimationFrame(stepFollow);
}

function chooseFollow(on) {
  followSpeaker = on;
  followTarget = null;
  if (on) {
    say(callSpeaker ? 'Following the speaker' : 'Following whoever speaks next');
    followNow();
  }
}

function letGoOfSpeaker() {
  if (!followSpeaker) return;
  chooseFollow(false);
  say('Stopped following the speaker');
}

// A note at the foot of the board, for the page around it to say something (a fresh copy, say).
host.say = (message) => say(message);

host.setCallSpeaker = (identity) => {
  callSpeaker = typeof identity === 'string' && identity ? identity : null;
  followNow();
};

const unsubscribePeers = store.onPeers((next) => {
  peers = next;
  renderPeers();
  renderHere();
  followNow();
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

const boardTitle = host.querySelector('.place');
let menuFor = null;

/** The header's name for where you are, unless someone is typing a new one into it. */
function showTitle() {
  if (document.activeElement === boardTitle) return;
  const reading = mode === 'reading' && focus >= 0 && pages[focus];
  // A board can go from under you (an undo that takes back its making): the header names it until you are out.
  const inner = activeId !== ROOT && doc && doc.spaces[activeId];
  boardTitle.textContent = reading ? titleOf(pages[focus]).trim() || UNTITLED : activeId !== ROOT ? (inner && inner.title) || 'Board' : spaceData(ROOT).title;
}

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
    showTitle();
    return;
  }
  const name = await onRename(typed);
  if (!name) {
    showTitle();
    return;
  }
  spaceData(ROOT).title = name;
  showTitle();
  commit();
  updateChrome();
});

// Only the surface's owner renames it, in the header, by typing over its name.
let titleRenames = false;

listen(window, 'pointermove', onPointerMove);
listen(window, 'pointerup', onPointerUp);
// The browser or the system took the pointer away (an edge swipe, a notification): a move half made goes back
// to where it began, as it does when a second finger lands, so no screen shows something nobody saved.
viewport.addEventListener('pointercancel', (event) => {
  if (gesture && gesture.type === 'group') {
    clearTimeout(gesture.pressTimer);
    if (gesture.moved) undoGroupMove(gesture);
  }
  if (event.pointerType === 'touch' && event.pointerId === drawingPointer) drawingPointer = null;
  if (gesture && gesture.type === 'board-drag') clearBoardDrag();
  gesture = null;
  hideGuides();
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

// ---- Writing on pages -------------------------------------------------------------------------
// Every title and text block is its own editable element marked `data-text`. The stored words are the
// truth: typing is read back as one edit, written to the store with the styles it should carry, and the
// element is drawn again from the store whenever the two disagree (never in the middle of composing).

const writable = (el) => Boolean(el && el.dataset && el.dataset.text !== undefined && sheetEls.some((sheet) => sheet.contains(el)));
const writableFrom = (node) => {
  const el = node && node.nodeType === Node.ELEMENT_NODE ? node : node && node.parentElement;
  const found = el && el.closest('[data-text]');
  return writable(found) ? found : null;
};
const textElementOf = (i, id) => sheetEls[i].querySelector(`[data-text="${CSS.escape(id)}"]`);
const blockIndex = (page, id) => page.blocks.findIndex((block) => block.id === id);

/** The page, block and store key behind an editable element. */
function locate(el) {
  const i = sheetEls.findIndex((sheet) => sheet.contains(el));
  if (i < 0) return null;
  const page = pages[i];
  const id = el.dataset.text;
  const blockEl = el.closest('[data-block]');
  const block = isHead(id) ? null : page.blocks.find((b) => b.id === (blockEl && blockEl.dataset.block)) || null;
  return { i, page, id, key: textKey(page, id), block, el };
}

function setWritable(i, on) {
  for (const el of sheetEls[i].querySelectorAll('[data-text]')) {
    if (on && !viewOnly) {
      el.contentEditable = 'plaintext-only';
      el.spellcheck = el.tagName !== 'CODE';
      el.dataset.placeholder = el.dataset.hint || '';
    } else {
      el.removeAttribute('contenteditable');
      delete el.dataset.placeholder;
    }
  }
}

function focusText(i, id, start, end = start) {
  const el = textElementOf(i, id);
  if (!el) return;
  el.focus({ preventScroll: true });
  selectIn(el, start, end);
  const box = el.getBoundingClientRect();
  if (box.bottom > window.innerHeight - 96 || box.top < 72) el.scrollIntoView({ block: 'nearest', behavior: reduceMotion.matches ? 'auto' : 'smooth' });
}

/** Draws stored words into an element if it shows something else, keeping the selection. */
function settle(el, key, changes = null) {
  const rich = store.readRich(key);
  if (showsRich(el, rich)) return;
  const range = document.activeElement === el ? offsetsIn(el) : null;
  renderRich(el, rich);
  if (!range) return;
  const length = richLength(rich);
  const move = (at) => Math.min(length, changes ? shiftCaret(at, changes) : at);
  selectIn(el, move(range.start), move(range.end));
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
  const lonely = sheetEls[i].querySelector('.is-lonely');
  if (lonely && lonely.textContent) lonely.classList.remove('is-lonely');
  renderPageMarks(i);
  if (mode === 'reading' && focus === i) buildOutline(i);
}

const ALL_STYLES_OFF = { bold: null, italic: null, underline: null, strike: null, code: null, link: null, highlight: null };
let composing = false;
// Styles chosen with nothing selected wait for the next thing typed at that spot.
let pending = null;

/** Replaces the selection in a text with plain words carrying the styles around them. */
function insertPlain(at, range, text) {
  const rich = store.readRich(at.key);
  store.editText(at.key, { index: range.start, remove: range.end - range.start, insert: text }, at.block && at.block.kind === 'code' ? {} : attrsForTyping(rich, range.start));
  settle(at.el, at.key);
  selectIn(at.el, range.start + text.length);
  afterWriting(at.i);
}

/** Changes a block's kind (and level, depth or tick), cutting `cut` characters off its start first. */
function turnInto(at, shape, { cut = 0 } = {}) {
  if (!at.block || viewOnly) return;
  const { i, page, block } = at;
  const range = offsetsIn(at.el) || { start: cut, end: cut };
  let focusId = block.id;
  let caret = Math.max(0, range.start - cut);
  store.group(() => {
    if (cut) store.editText(at.key, { index: 0, remove: cut, insert: '' });
    const at0 = blockIndex(page, block.id);
    if (shape.kind === 'divider') {
      const next = { id: newId('b'), kind: 'p' };
      if (!store.readText(at.key)) {
        for (const key of Object.keys(block)) if (key !== 'id') delete block[key];
        block.kind = 'divider';
        page.blocks.splice(at0 + 1, 0, next);
        focusId = next.id;
        caret = 0;
      } else page.blocks.splice(at0 + 1, 0, { id: newId('b'), kind: 'divider' });
    } else {
      block.kind = shape.kind;
      if (shape.kind === 'h') block.level = shape.level || 1;
      else delete block.level;
      if (!LIST_KINDS.has(shape.kind)) delete block.indent;
      if (shape.kind === 'todo') block.done = Boolean(shape.done);
      else delete block.done;
      // Code is words as typed: no styles inside it.
      if (shape.kind === 'code') store.formatText(at.key, 0, store.readText(at.key).length, ALL_STYLES_OFF);
    }
    commit();
  });
  fillSheet(i);
  focusText(i, focusId, caret);
}

function setIndent(at, indent) {
  if (!at.block || viewOnly) return;
  const range = offsetsIn(at.el);
  at.block.indent = clamp(indent, 0, MAX_INDENT);
  if (!at.block.indent) delete at.block.indent;
  commit();
  fillSheet(at.i);
  if (range) focusText(at.i, at.block.id, range.start, range.end);
}

/** The kind a new block takes after Enter in this one. */
function nextShape(block) {
  if (LIST_KINDS.has(block.kind)) return { kind: block.kind, ...(block.indent ? { indent: block.indent } : {}) };
  return { kind: 'p' };
}

function splitBlock(at, range) {
  const { i, page, block } = at;
  const rich = store.readRich(at.key);
  const length = richLength(rich);
  const index = blockIndex(page, block.id);
  const fresh = { id: newId('b'), ...nextShape(block) };
  // Enter at the very start of a block with words in it opens an empty line above and stays put.
  if (range.start === 0 && range.end === 0 && length) {
    store.group(() => {
      page.blocks.splice(index, 0, LIST_KINDS.has(block.kind) ? fresh : { id: fresh.id, kind: 'p' });
      commit();
    });
    fillSheet(i);
    focusText(i, block.id, 0);
    return;
  }
  const tail = sliceRich(rich, range.end);
  store.group(() => {
    if (range.start < length) store.editText(at.key, { index: range.start, remove: length - range.start, insert: '' });
    if (tail.length) store.insertRich(textKey(page, fresh.id), 0, tail);
    page.blocks.splice(index + 1, 0, fresh);
    commit();
  });
  fillSheet(i);
  focusText(i, fresh.id, 0);
}

function onEnter(at, range, { shift = false, mod = false } = {}) {
  const { i, page, block } = at;
  if (isHead(at.id)) {
    // Enter in the title or the line under it goes on to the first text block, making one if the page has none.
    // The line under the title is reached by a click or an arrow, so a title and Enter still start the page.
    const first = page.blocks.find((b) => TEXT_KINDS.has(b.kind));
    if (!first) {
      page.blocks.unshift({ id: newId('b'), kind: 'p' });
      commit();
      fillSheet(i);
    }
    focusText(i, (first || page.blocks[0]).id, 0);
    return;
  }
  if (!block) return;
  if (isCell(at)) {
    if (shift) insertPlain(at, range, '\n');
    else moveCell(at, 1, 0, { grow: true });
    return;
  }
  const text = store.readText(at.key);
  if (block.kind === 'code' && !shift) {
    // In code Enter is a new line; Enter on an empty last line, or Ctrl+Enter, leaves the block.
    if (!mod && !(range.start === text.length && range.end === text.length && text.endsWith('\n'))) {
      insertPlain(at, range, '\n');
      return;
    }
    let fresh = null;
    store.group(() => {
      if (text.endsWith('\n') && !mod) store.editText(at.key, { index: text.length - 1, remove: 1, insert: '' });
      fresh = { id: newId('b'), kind: 'p' };
      page.blocks.splice(blockIndex(page, block.id) + 1, 0, fresh);
      commit();
    });
    fillSheet(i);
    focusText(i, fresh.id, 0);
    return;
  }
  if (block.kind === 'todo' && mod) {
    toggleDone(i, block);
    return;
  }
  if (shift) {
    insertPlain(at, range, '\n');
    return;
  }
  if (LIST_KINDS.has(block.kind) && !text) {
    // An empty item ends the list: one step out first, then a paragraph.
    if (indentOf(block) > 0) setIndent(at, indentOf(block) - 1);
    else turnInto(at, { kind: 'p' });
    return;
  }
  splitBlock(at, range);
}

/** Removes a block with no words (a divider) from the page, as one step. */
function dropBlock(i, block) {
  const page = pages[i];
  store.group(() => {
    page.blocks.splice(blockIndex(page, block.id), 1);
    commit();
  });
}

function joinInto(i, target, source) {
  const page = pages[i];
  const targetKey = textKey(page, target.id);
  const sourceKey = textKey(page, source.id);
  const joinAt = store.readText(targetKey).length;
  store.group(() => {
    const rich = store.readRich(sourceKey);
    if (rich.length) store.insertRich(targetKey, joinAt, target.kind === 'code' ? rich.map(([text]) => [text]) : rich);
    if (rich.length) store.editText(sourceKey, { index: 0, remove: richLength(rich), insert: '' });
    page.blocks.splice(blockIndex(page, source.id), 1);
    // Marks on the block that went move to the one it joined.
    const marks = pageMarks(i);
    for (const mark of [...marks.ink, ...marks.stickies]) if (String(mark.block) === source.id) mark.block = target.id;
    for (const board of marks.blocks) if (String(board.after) === source.id) board.after = target.id;
    commit();
  });
  fillSheet(i);
  focusText(i, target.id, joinAt);
}

function onBackspaceAtStart(at) {
  const { i, page, block } = at;
  if (!block) return false;
  if (isCell(at)) return true;
  if (LIST_KINDS.has(block.kind) && indentOf(block) > 0) {
    setIndent(at, indentOf(block) - 1);
    return true;
  }
  if (block.kind !== 'p') {
    // The start of any other block turns it back into a paragraph, words kept.
    turnInto(at, { kind: 'p' });
    return true;
  }
  const index = blockIndex(page, block.id);
  const previous = page.blocks[index - 1];
  if (previous && previous.kind === 'divider') {
    dropBlock(i, previous);
    fillSheet(i);
    focusText(i, block.id, 0);
    return true;
  }
  const target = page.blocks.slice(0, index).reverse().find((b) => TEXT_KINDS.has(b.kind));
  if (!target) {
    if (!store.readText(at.key)) focusText(i, 'title', titleOf(page).length);
    return Boolean(!store.readText(at.key));
  }
  joinInto(i, target, block);
  return true;
}

function onDeleteAtEnd(at) {
  const { i, page, block } = at;
  if (!block) return false;
  const index = blockIndex(page, block.id);
  const next = page.blocks[index + 1];
  if (!next) return false;
  if (next.kind === 'divider') {
    dropBlock(i, next);
    fillSheet(i);
    focusText(i, block.id, store.readText(at.key).length);
    return true;
  }
  if (!TEXT_KINDS.has(next.kind)) return false;
  joinInto(i, block, next);
  return true;
}

function toggleDone(i, block) {
  if (viewOnly) return;
  block.done = !block.done;
  commit();
  const item = sheetEls[i].querySelector(`:scope > [data-block="${CSS.escape(block.id)}"]`);
  if (!item) return;
  item.classList.toggle('is-done', block.done);
  item.querySelector('.check').setAttribute('aria-checked', String(block.done));
}

/** Arrow keys walk out of one text and into the next, as if the page were one long text. */
function moveAcross(at, key) {
  const all = [...sheetEls[at.i].querySelectorAll('[data-text]')];
  const index = all.indexOf(at.el);
  const target = all[key === 'ArrowUp' || key === 'ArrowLeft' ? index - 1 : index + 1];
  if (!target) return false;
  const caret = caretRect();
  target.focus({ preventScroll: true });
  if (key === 'ArrowLeft') selectIn(target, target.textContent.length);
  else if (key === 'ArrowRight') selectIn(target, 0);
  else {
    const box = target.getBoundingClientRect();
    const lineHalf = Math.min(box.height / 2, 12);
    const y = key === 'ArrowUp' ? box.bottom - lineHalf : box.top + lineHalf;
    selectIn(target, offsetAtPoint(target, caret ? caret.left : box.left, y));
  }
  const box = target.getBoundingClientRect();
  if (box.bottom > window.innerHeight - 96 || box.top < 72) target.scrollIntoView({ block: 'nearest' });
  return true;
}

// ---- Inline styles ----

function selectionIn(at) {
  return offsetsIn(at.el) || { start: 0, end: 0, collapsed: true };
}

const stylesAllowed = (at) => !isHead(at.id) && Boolean(at.block) && at.block.kind !== 'code';

function toggleStyle(at, style, value = true) {
  if (!stylesAllowed(at)) return;
  const range = selectionIn(at);
  const rich = store.readRich(at.key);
  if (range.start === range.end) {
    // Nothing selected: the style waits for what is typed next.
    const attrs = pending && pending.key === at.key && pending.at === range.start ? pending.attrs : attrsForTyping(rich, range.start);
    pending = { key: at.key, at: range.start, attrs: { ...attrs, [style]: attrs[style] ? null : value } };
    return;
  }
  const on = style === 'highlight' ? rangeValue(rich, range.start, range.end, style) !== value : !rangeHas(rich, range.start, range.end, style);
  store.formatText(at.key, range.start, range.end - range.start, { [style]: on ? value : null });
  settle(at.el, at.key);
  selectIn(at.el, range.start, range.end);
  renderFormatBar();
}

/** The run of one link around an offset, for editing it with the caret anywhere inside. */
function linkRun(rich, offset) {
  const length = richLength(rich);
  const hrefAt = (k) => (k >= 0 && k < length ? rangeValue(rich, k, k + 1, 'link') : null);
  const href = hrefAt(offset) || hrefAt(offset - 1);
  if (!href) return null;
  let start = offset;
  let end = offset;
  while (start > 0 && hrefAt(start - 1) === href) start -= 1;
  while (end < length && hrefAt(end) === href) end += 1;
  return { start, end, href };
}

// ---- Floating controls: the format bar, the link editor and the block menu ----

const BLOCK_CHOICES = [
  { id: 'p', group: 'Text', label: 'Text', about: 'Plain writing', hint: '', glyph: 'Aa', shape: { kind: 'p' }, words: 'text paragraph plain' },
  { id: 'h1', group: 'Text', label: 'Heading 1', about: 'A big section title', hint: '#', glyph: 'H1', shape: { kind: 'h', level: 1 }, words: 'heading title h1 big' },
  { id: 'h2', group: 'Text', label: 'Heading 2', about: 'A section title', hint: '##', glyph: 'H2', shape: { kind: 'h', level: 2 }, words: 'heading subtitle h2' },
  { id: 'h3', group: 'Text', label: 'Heading 3', about: 'A small section title', hint: '###', glyph: 'H3', shape: { kind: 'h', level: 3 }, words: 'heading small h3' },
  { id: 'bullet', group: 'Lists', label: 'Bulleted list', about: 'Points in any order', hint: '-', glyph: '', shape: { kind: 'bullet' }, words: 'bullet list unordered ul' },
  { id: 'number', group: 'Lists', label: 'Numbered list', about: 'Steps in order', hint: '1.', glyph: '1.', shape: { kind: 'number' }, words: 'numbered list ordered ol' },
  { id: 'todo', group: 'Lists', label: 'To-do list', about: 'Tasks to tick off', hint: '[]', glyph: '', shape: { kind: 'todo' }, words: 'todo to-do task check checkbox' },
  { id: 'quote', group: 'Blocks', label: 'Quote', about: 'Words worth quoting', hint: '>', glyph: '“', shape: { kind: 'quote' }, words: 'quote blockquote citation' },
  { id: 'code', group: 'Blocks', label: 'Code', about: 'Kept exactly as typed', hint: '```', glyph: '{}', shape: { kind: 'code' }, words: 'code snippet pre' },
  { id: 'callout', group: 'Blocks', label: 'Callout', about: 'A note that stands out', hint: '', glyph: '', shape: { kind: 'callout' }, words: 'callout note aside info' },
  { id: 'table', group: 'Insert', label: 'Table', about: 'Rows and columns', hint: '', glyph: '', shape: { kind: 'table' }, words: 'table grid rows columns spreadsheet', insert: true },
  { id: 'divider', group: 'Insert', label: 'Divider', about: 'A line between parts', hint: '---', glyph: '', shape: { kind: 'divider' }, words: 'divider line rule hr separator', insert: true },
  { id: 'image', group: 'Insert', label: 'Image', about: 'A picture from your files', hint: '', glyph: '', shape: { kind: 'image' }, words: 'image picture photo screenshot upload img', insert: true },
  { id: 'board', group: 'Insert', label: 'Board', about: 'Draw and pin things here', hint: '', glyph: '', shape: { kind: 'board' }, words: 'board canvas sketch whiteboard drawing', insert: true },
];
const BLOCK_GROUPS = ['Text', 'Lists', 'Blocks', 'Insert'];

const formatBar = element('div', 'format-bar');
formatBar.setAttribute('role', 'toolbar');
formatBar.setAttribute('aria-label', 'Text style');
formatBar.hidden = true;
// The format bar or a menu over a page: on a touch screen the page tools step aside (they run after every menu exists).
const markFormatting = () => root.classList.toggle('is-formatting', !formatBar.hidden || !blockMenu.hidden || !tableMenu.hidden || !blockActions.hidden);
new MutationObserver(markFormatting).observe(formatBar, { attributes: true, attributeFilter: ['hidden'] });
const blockMenu = element('div', 'block-menu block-chooser');
new MutationObserver(markFormatting).observe(blockMenu, { attributes: true, attributeFilter: ['hidden'] });
blockMenu.hidden = true;
const chooserList = element('div', 'chooser-list');
chooserList.setAttribute('role', 'listbox');
chooserList.id = 'block-chooser-list';
const chooserBackdrop = element('div', 'chooser-backdrop');
chooserBackdrop.hidden = true;
const linkEditor = element('form', 'link-editor');
linkEditor.hidden = true;
linkEditor.innerHTML =
  '<input type="text" name="href" inputmode="url" autocomplete="off" spellcheck="false" placeholder="Paste or type a link" aria-label="Link address">' +
  '<button type="submit">Apply</button><button type="button" data-link="open">Open</button><button type="button" data-link="remove">Remove</button>';
const linkInput = linkEditor.querySelector('input');
host.append(formatBar, chooserBackdrop, blockMenu, linkEditor);

const STYLE_BUTTONS = [
  { style: 'bold', label: 'Bold', keys: 'Ctrl+B', glyph: '<b>B</b>' },
  { style: 'italic', label: 'Italic', keys: 'Ctrl+I', glyph: '<i>I</i>' },
  { style: 'underline', label: 'Underline', keys: 'Ctrl+U', glyph: '<u>U</u>' },
  { style: 'strike', label: 'Strikethrough', keys: 'Ctrl+Shift+X', glyph: '<s>S</s>' },
  { style: 'code', label: 'Inline code', keys: 'Ctrl+E', glyph: '<span class="mono">{}</span>' },
];
const HIGHLIGHTS = ['lemon', 'mint', 'sky', 'lilac', 'coral', 'tangerine'];
const COMMENT_GLYPH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 5.5h15v10h-8.5l-4.5 4v-4h-2z"/></svg>';
const LINK_GLYPH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.2 13.8a3.6 3.6 0 0 0 5.1 0l3.3-3.3a3.6 3.6 0 0 0-5.1-5.1l-1.3 1.3"/><path d="M13.8 10.2a3.6 3.6 0 0 0-5.1 0l-3.3 3.3a3.6 3.6 0 0 0 5.1 5.1l1.3-1.3"/></svg>';

let barFor = null;
let highlightOpen = false;
function buildFormatBar() {
  const block = barFor && barFor.block;
  const current = block ? BLOCK_CHOICES.find((choice) => choice.shape.kind === block.kind && (block.kind !== 'h' || choice.shape.level === levelOf(block))) : null;
  const writes = !viewOnly && stylesAllowed(barFor);
  const comment = canComment ? `<button type="button" data-bar="comment" aria-label="Comment" title="Comment">${COMMENT_GLYPH}<span>Comment</span></button>` : '';
  if (!writes) {
    formatBar.innerHTML = comment;
    return;
  }
  const turn =
    block && block.kind !== 'table'
      ? `<button type="button" class="turn" data-bar="turn" aria-haspopup="listbox" title="Turn into">${current ? current.label : 'Text'}<span class="caret" aria-hidden="true"></span></button><span class="rule" aria-hidden="true"></span>`
      : '';
  formatBar.innerHTML =
    turn +
    STYLE_BUTTONS.map((b) => `<button type="button" data-style="${b.style}" aria-pressed="false" aria-label="${b.label} (${b.keys})" title="${b.label} (${b.keys})">${b.glyph}</button>`).join('') +
    `<button type="button" data-bar="link" aria-pressed="false" aria-label="Link (Ctrl+K)" title="Link (Ctrl+K)">${LINK_GLYPH}</button>` +
    '<button type="button" data-bar="highlight" aria-label="Highlight (Ctrl+Shift+H)" title="Highlight (Ctrl+Shift+H)" aria-haspopup="true"><span class="swatch"></span></button>' +
    (highlightOpen
      ? `<span class="swatches">${HIGHLIGHTS.map((c) => `<button type="button" data-highlight="${c}" style="--c: var(--${c})" aria-label="Highlight ${c}" title="${c}"></button>`).join('')}<button type="button" data-highlight="none" aria-label="No highlight" title="No highlight"></button></span>`
      : '') +
    (comment ? `<span class="rule" aria-hidden="true"></span>${comment}` : '');
}

/** Shows the format bar over a selection of words, or hides it. */
function renderFormatBar() {
  const selected = document.getSelection();
  const el = writableFrom(selected && selected.anchorNode);
  const at = el && mode === 'reading' && (!viewOnly || canComment) ? locate(el) : null;
  const range = at ? offsetsIn(el) : null;
  const usable = at && ((!viewOnly && stylesAllowed(at)) || canComment);
  if (!at || !range || range.start === range.end || !usable || !blockMenu.hidden || !linkEditor.hidden || cardFor) {
    formatBar.hidden = true;
    barFor = null;
    highlightOpen = false;
    return;
  }
  const same = barFor && barFor.key === at.key && barFor.block === at.block && barFor.kind === (at.block && at.block.kind);
  barFor = { ...at, kind: at.block && at.block.kind };
  if (!same || !formatBar.childElementCount) buildFormatBar();
  const rich = store.readRich(at.key);
  for (const button of formatBar.querySelectorAll('[data-style]')) {
    button.setAttribute('aria-pressed', String(rangeHas(rich, range.start, range.end, button.dataset.style)));
  }
  const linkButton = formatBar.querySelector('[data-bar="link"]');
  if (linkButton) linkButton.setAttribute('aria-pressed', String(Boolean(rangeValue(rich, range.start, range.end, 'link'))));
  const lit = rangeValue(rich, range.start, range.end, 'highlight');
  const swatch = formatBar.querySelector('.swatch');
  if (swatch) swatch.style.setProperty('--c', lit ? `var(--${lit})` : 'transparent');
  formatBar.hidden = false;
  placeOver(formatBar, caretRect());
}

/** Places a floating control just above a box on screen (below it on touch screens, clear of the system menu). */
// The page's edge and the band's inset as the stylesheet resolves them (globals.css), read from the header that
// is laid out with them: floating menus and sheets keep to the same lines as everything else.
function frameInsets() {
  const style = getComputedStyle(host.querySelector('.chrome'));
  return { edge: parseFloat(style.paddingLeft) || 16, band: parseFloat(style.paddingTop) || 12 };
}

function placeOver(panel, box, below = false) {
  if (!box) return;
  const { edge } = frameInsets();
  const gap = 10;
  const w = panel.offsetWidth;
  const h = panel.offsetHeight;
  // What is visible: a phone keyboard shrinks the visual viewport but not the window a fixed panel is placed in.
  const view = window.visualViewport;
  const viewTop = view ? view.offsetTop : 0;
  const viewBottom = viewTop + (view ? view.height : window.innerHeight);
  const roomBelow = viewBottom - box.bottom - gap - 8;
  const under = (below || matchMedia('(pointer: coarse)').matches || box.top - h - gap < viewTop + 64) && (roomBelow >= h || box.top - viewTop < h + gap);
  const top = under ? box.bottom + gap : box.top - h - gap;
  const left = clamp(box.left + box.width / 2 - w / 2, edge, window.innerWidth - w - edge);
  panel.style.transform = `translate(${Math.round(left)}px, ${Math.round(clamp(top, viewTop + 8, Math.max(viewTop + 8, viewBottom - h - 8)))}px)`;
}

formatBar.addEventListener('pointerdown', (event) => event.preventDefault());
formatBar.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button || !barFor) return;
  const at = locate(barFor.el);
  if (!at) return;
  if (button.dataset.style) toggleStyle(at, button.dataset.style);
  else if (button.dataset.bar === 'comment') {
    const range = selectionIn(at);
    const box = caretRect();
    startDraft(textAnchor(at.page.slug, at.key, at.el.textContent, range.start, range.end), box);
  } else if (button.dataset.bar === 'link') openLinkEditor(at);
  else if (button.dataset.bar === 'highlight') {
    highlightOpen = !highlightOpen;
    buildFormatBar();
    renderFormatBar();
  } else if (button.dataset.highlight) {
    const range = selectionIn(at);
    store.formatText(at.key, range.start, range.end - range.start, { highlight: button.dataset.highlight === 'none' ? null : button.dataset.highlight });
    settle(at.el, at.key);
    selectIn(at.el, range.start, range.end);
    highlightOpen = false;
    buildFormatBar();
    renderFormatBar();
  } else if (button.dataset.bar === 'turn') {
    openBlockMenu(at, { turn: true });
  }
});

let linkFor = null;
function openLinkEditor(at) {
  const rich = store.readRich(at.key);
  const range = selectionIn(at);
  const run = range.start === range.end ? linkRun(rich, range.start) : null;
  const current = run ? run.href : rangeValue(rich, range.start, range.end, 'link');
  linkFor = { key: at.key, el: at.el, i: at.i, start: run ? run.start : range.start, end: run ? run.end : range.end };
  linkInput.value = current || '';
  linkInput.setCustomValidity('');
  linkEditor.querySelector('[data-link="open"]').hidden = !current;
  linkEditor.querySelector('[data-link="remove"]').hidden = !current;
  const box = caretRect();
  formatBar.hidden = true;
  linkEditor.hidden = false;
  placeOver(linkEditor, box);
  linkInput.focus();
  linkInput.select();
}

function closeLinkEditor({ refocus = true } = {}) {
  if (linkEditor.hidden) return;
  linkEditor.hidden = true;
  const target = linkFor;
  linkFor = null;
  if (refocus && target && target.el.isConnected) {
    target.el.focus({ preventScroll: true });
    selectIn(target.el, target.start, target.end);
  }
}

linkEditor.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!linkFor) return;
  const typed = linkInput.value.trim();
  const href = safeHref(typed);
  const { key, el, start, end, i } = linkFor;
  if (!href) {
    if (!typed) {
      closeLinkEditor();
      return;
    }
    linkInput.setCustomValidity('That address cannot be opened');
    linkInput.reportValidity();
    return;
  }
  if (start === end) {
    // A link with nothing selected writes its own address as the words.
    store.insertRich(key, start, [[typed, { ...attrsForTyping(store.readRich(key), start), link: href }]]);
    linkFor.end = start + typed.length;
  } else store.formatText(key, start, end - start, { link: href });
  settle(el, key);
  afterWriting(i);
  closeLinkEditor();
});
linkEditor.addEventListener('click', (event) => {
  const action = event.target.closest('[data-link]');
  if (!action || !linkFor) return;
  if (action.dataset.link === 'open') {
    const href = safeHref(linkInput.value);
    if (href) window.open(href, '_blank', 'noopener,noreferrer');
    return;
  }
  const { key, el, start, end } = linkFor;
  store.formatText(key, start, end - start, { link: null });
  settle(el, key);
  closeLinkEditor();
});
linkEditor.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    closeLinkEditor();
    return;
  }
  linkInput.setCustomValidity('');
});
linkInput.addEventListener('blur', () => {
  setTimeout(() => {
    if (!linkEditor.contains(document.activeElement)) closeLinkEditor({ refocus: false });
  }, 0);
});

// The block menu: opened by typing / (it filters as you type on), or from the format bar to turn a block into another.
let menu = null;
function menuChoices() {
  if (!menu) return [];
  const query = menu.query.trim().toLowerCase();
  const choices = BLOCK_CHOICES.filter((choice) => !(menu.turn && choice.insert));
  if (!query) return choices;
  return choices.filter((choice) => choice.label.toLowerCase().includes(query) || choice.words.includes(query));
}

/** The choice a block already is, for the turn-into menu. */
function choiceIdOf(block) {
  if (!block) return null;
  if (block.kind === 'h') return `h${levelOf(block)}`;
  return BLOCK_CHOICES.some((choice) => choice.id === block.kind) ? block.kind : null;
}

const CHECK_MARK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const SEARCH_MARK = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l4.5 4.5"/></svg>';
const CLOSE_MARK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const preciseKeys = () => matchMedia('(hover: hover) and (pointer: fine)').matches;

function choiceOption(choice, k) {
  const option = element('button', 'choice');
  option.type = 'button';
  option.id = `block-choice-${choice.id}`;
  option.setAttribute('role', 'option');
  option.setAttribute('aria-selected', String(k === menu.index));
  const current = menu.mode === 'turn' && choice.id === menu.current;
  option.setAttribute('aria-label', current ? `${choice.label}, what it is now` : choice.label);
  option.setAttribute('aria-description', choice.about);
  option.dataset.choice = choice.id;
  if (current) option.classList.add('is-current');
  const glyph = element('span', `glyph is-${choice.id}`, choice.glyph);
  glyph.setAttribute('aria-hidden', 'true');
  const words = element('span', 'words');
  words.append(element('span', 'name', choice.label), element('span', 'about', choice.about));
  option.append(glyph, words);
  if (current) {
    const mark = element('span', 'current-mark');
    mark.innerHTML = CHECK_MARK;
    option.append(mark);
  } else if (choice.hint) option.append(element('kbd', '', choice.hint));
  return option;
}

/** The highlighted choice: marked in the list, and named to a screen reader from the words being written in. */
function markChoice() {
  if (!menu) return;
  const chosen = menuChoices()[menu.index];
  for (const el of chooserList.querySelectorAll('[data-choice]')) el.setAttribute('aria-selected', String(Boolean(chosen) && el.dataset.choice === chosen.id));
  if (menu.el) {
    if (chosen) menu.el.setAttribute('aria-activedescendant', `block-choice-${chosen.id}`);
    else menu.el.removeAttribute('aria-activedescendant');
  }
}

/** The list's ends fade where more choices wait above or below. */
function markChooserEdges() {
  const more = chooserList.scrollHeight - chooserList.clientHeight;
  blockMenu.classList.toggle('more-above', more > 4 && chooserList.scrollTop > 4);
  blockMenu.classList.toggle('more-below', more > 4 && chooserList.scrollTop < more - 4);
}
chooserList.addEventListener('scroll', markChooserEdges, { passive: true });

function renderBlockMenu() {
  if (!menu) return;
  const choices = menuChoices();
  const query = menu.query.trim();
  if (!choices.length) {
    const empty = element('p', 'empty');
    empty.append(element('span', 'empty-title', `Nothing matches “${query}”`), element('span', 'empty-hint', menu.mode === 'slash' ? 'Keep typing, or a space goes on writing' : 'Try another word'));
    chooserList.replaceChildren(empty);
  } else {
    menu.index = clamp(menu.index, 0, choices.length - 1);
    if (query) {
      chooserList.replaceChildren(...choices.map((choice, k) => choiceOption(choice, k)));
    } else {
      // Nothing typed yet: the choices in their groups, each under its name.
      chooserList.replaceChildren(
        ...BLOCK_GROUPS.map((name) => {
          const members = choices.filter((choice) => choice.group === name);
          if (!members.length) return null;
          const group = element('div', 'choice-group');
          group.setAttribute('role', 'group');
          group.setAttribute('aria-label', name);
          const label = element('p', 'group-label', name);
          label.setAttribute('aria-hidden', 'true');
          group.append(label, ...members.map((choice) => choiceOption(choice, choices.indexOf(choice))));
          return group;
        }).filter(Boolean),
      );
    }
  }
  const phone = layout.kind === 'phone';
  const parts = [];
  if (phone) {
    // A phone's sheet says what it is for and has its own way to close.
    const head = element('div', 'chooser-head');
    const title = element('h2', 'chooser-title', menu.mode === 'turn' ? 'Turn into' : 'Insert a block');
    const close = element('button', 'chooser-close');
    close.type = 'button';
    close.dataset.chooser = 'close';
    close.setAttribute('aria-label', 'Close');
    close.innerHTML = CLOSE_MARK;
    head.append(element('span', 'chooser-grip'), title, close);
    parts.push(head);
  } else if (menu.mode === 'insert') {
    // Opened from a + or the page tools: typing filters here, as it does after a /.
    const filter = element('div', 'chooser-filter');
    filter.setAttribute('aria-hidden', 'true');
    const icon = element('span', 'filter-icon');
    icon.innerHTML = SEARCH_MARK;
    filter.append(icon, element('span', query ? 'filter-query' : 'filter-hint', query || 'Type to filter'));
    parts.push(filter);
  }
  parts.push(chooserList);
  if (!phone && preciseKeys() && choices.length) {
    const keys = element('p', 'chooser-keys');
    keys.setAttribute('aria-hidden', 'true');
    keys.innerHTML = '<span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> choose</span><span><kbd>Esc</kbd> close</span>';
    parts.push(keys);
  }
  blockMenu.replaceChildren(...parts);
  blockMenu.hidden = false;
  chooserBackdrop.hidden = !(phone && menu.mode !== 'slash');
  placeBlockMenu();
  const selected = chooserList.querySelector('[aria-selected="true"]');
  if (selected) selected.scrollIntoView({ block: 'nearest' });
  markChoice();
  markChooserEdges();
}

/** Beside the words on a larger screen; on a phone a sheet along the bottom of what is visible, above the keyboard. */
function placeBlockMenu() {
  if (!menu || blockMenu.hidden) return;
  const phone = layout.kind === 'phone';
  blockMenu.classList.toggle('is-sheet', phone);
  if (!phone) {
    const box = menu.box;
    // Fit the room on the side that has more of it, so the line it was opened for stays in view.
    const view = window.visualViewport;
    const viewTop = view ? view.offsetTop : 0;
    const viewBottom = viewTop + (view ? view.height : window.innerHeight);
    const below = viewBottom - box.bottom - 18;
    const above = box.top - viewTop - 18;
    blockMenu.style.maxHeight = `${Math.round(Math.max(180, Math.min(470, Math.max(below, above))))}px`;
    const w = blockMenu.offsetWidth;
    if (menu.from === 'tools' && layout.kind === 'desktop') {
      // Beside the upright page tools.
      placeOver(blockMenu, { left: box.right + 12, right: box.right + 12 + w, width: w, top: box.top - 8, bottom: box.top - 8, height: 0 }, true);
    } else if (menu.from === 'plus') {
      // From the + itself, along the page's edge.
      placeOver(blockMenu, { left: box.left - 4, right: box.left - 4 + w, width: w, top: box.top, bottom: box.bottom, height: box.height }, true);
    } else placeOver(blockMenu, box, menu.from !== 'tools');
    return;
  }
  const view = window.visualViewport;
  const top = view ? view.offsetTop : 0;
  const height = view ? view.height : window.innerHeight;
  blockMenu.style.maxHeight = `${Math.round(Math.min(height * 0.62, height - 72))}px`;
  const { edge, band } = frameInsets();
  blockMenu.style.transform = `translate(${edge}px, ${Math.round(top + height - blockMenu.offsetHeight - band)}px)`;
}
if (window.visualViewport) {
  listen(window.visualViewport, 'resize', placeBlockMenu);
  listen(window.visualViewport, 'scroll', placeBlockMenu);
}

function openBlockMenu(at, { turn = false, slashAt = -1 } = {}) {
  formatBar.hidden = true;
  const current = turn ? choiceIdOf(at.block) : null;
  menu = { mode: turn ? 'turn' : 'slash', current, key: at.key, el: at.el, i: at.i, turn, slashAt, query: '', index: 0, box: caretRect() || at.el.getBoundingClientRect() };
  // Turning a block into another starts on what it is now.
  if (current) menu.index = Math.max(0, menuChoices().findIndex((choice) => choice.id === current));
  chooserList.setAttribute('aria-label', turn ? 'Turn into' : 'Insert a block');
  at.el.setAttribute('aria-controls', chooserList.id);
  renderBlockMenu();
  syncInsertButton();
}

/** The block a + or the page tools' Insert works on: the one being written in, else the one mid-view. */
function insertTarget() {
  if (focus < 0) return null;
  const writing = writableFrom(document.getSelection() && document.getSelection().anchorNode);
  const blockEl = writing && sheetEls[focus].contains(writing) ? writing.closest('[data-block]') : null;
  if (blockEl) return blockEl.dataset.block;
  const anchor = blockAnchor(focus, window.scrollY + window.innerHeight * 0.45 - layout.pageTop);
  return anchor ? anchor.dataset.block : null;
}

/** Where the + shows: beside the block under the pointer, or the one being written in. Never on a phone's narrow margin. */
function insertButtonTarget() {
  if (mode !== 'reading' || focus < 0 || viewOnly || tool !== 'select' || layout.kind === 'phone') return null;
  const sheet = sheetEls[focus];
  const block = (el) => (el && el.parentElement === sheet && el.dataset.block && el.dataset.block !== 'meta' ? el : null);
  if (menu && menu.mode === 'insert') return sheet.querySelector(`:scope > [data-block="${CSS.escape(menu.after)}"]`);
  if (hoverBlock && hoverBlock.isConnected && block(hoverBlock)) return hoverBlock;
  const writing = writableFrom(document.getSelection() && document.getSelection().anchorNode);
  return block(writing && sheet.contains(writing) ? writing.closest('[data-block]') : null);
}

function syncInsertButton() {
  if (!insertButton) {
    if (mode !== 'reading') return;
    insertButton = element('button', 'block-add');
    insertButton.type = 'button';
    insertButton.setAttribute('aria-label', 'Add a block below');
    insertButton.title = 'Add a block below';
    insertButton.setAttribute('aria-haspopup', 'listbox');
    insertButton.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS.insert}</svg>`;
    // The caret stays where it was: pressing the + must not take focus from the words.
    insertButton.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    insertButton.addEventListener('click', (event) => {
      event.stopPropagation();
      if (menu && menu.mode === 'insert') {
        closeBlockMenu();
        return;
      }
      openInsertMenu(insertButton.dataset.target, insertButton.getBoundingClientRect());
    });
  }
  if (!blockGrip) {
    blockGrip = element('button', 'block-grip');
    blockGrip.type = 'button';
    blockGrip.setAttribute('aria-label', 'Select this block');
    blockGrip.title = 'Select this block (Shift for more)';
    blockGrip.setAttribute('aria-haspopup', 'menu');
    blockGrip.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS.blocks}</svg>`;
    blockGrip.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    blockGrip.addEventListener('click', (event) => {
      event.stopPropagation();
      pickBlocks(blockGrip.dataset.target, { extend: event.shiftKey, actions: true, box: blockGrip.getBoundingClientRect() });
    });
  }
  const target = insertButtonTarget();
  if (!target) {
    insertButton.hidden = true;
    blockGrip.hidden = true;
    return;
  }
  const sheet = sheetEls[focus];
  if (insertButton.parentElement !== sheet) sheet.append(insertButton);
  if (blockGrip.parentElement !== sheet) sheet.append(blockGrip);
  const line = Math.min(target.offsetHeight, parseFloat(getComputedStyle(target).lineHeight) || 28);
  const padLeft = parseFloat(getComputedStyle(sheet).paddingLeft) || 0;
  // Its own attribute: data-block marks a page's blocks, and the + is not one.
  insertButton.dataset.target = target.dataset.block;
  insertButton.style.top = `${Math.round(target.offsetTop + line / 2 - 14)}px`;
  insertButton.style.left = `${Math.round(padLeft - 66)}px`;
  insertButton.setAttribute('aria-expanded', String(Boolean(menu && menu.mode === 'insert')));
  insertButton.hidden = false;
  // The title has no handle: it is not a block to move or delete.
  const pickable = target.dataset.block !== 'title';
  blockGrip.dataset.target = target.dataset.block;
  blockGrip.style.top = insertButton.style.top;
  blockGrip.style.left = `${Math.round(padLeft - 36)}px`;
  blockGrip.setAttribute('aria-expanded', String(!blockActions.hidden));
  blockGrip.hidden = !pickable;
}

let hoverFrame = 0;
listen(host, 'pointermove', (event) => {
  if (mode !== 'reading' || focus < 0 || event.pointerType !== 'mouse') return;
  const { clientX: x, clientY: y } = event;
  cancelAnimationFrame(hoverFrame);
  hoverFrame = requestAnimationFrame(() => {
    const sheet = sheetEls[focus];
    if (!sheet) return;
    const r = sheet.getBoundingClientRect();
    let next = null;
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
      const inSheet = y - r.top;
      for (const el of contentBlocks(focus)) if (el.offsetTop <= inSheet + 6) next = el;
    }
    if (next !== hoverBlock) {
      hoverBlock = next;
      syncInsertButton();
    }
  });
});

/** The open page's blocks that can be picked, in order: not the title or the line under it. */
function pickableIds(i) {
  return contentBlocks(i)
    .map((el) => el.dataset.block)
    .filter((id) => id !== 'title' && id !== 'meta');
}

/** Picks a block (Shift: everything from the first picked to it). Words lose their caret while blocks are picked. */
function pickBlocks(id, { extend = false, actions = false, box = null, from = 'grip' } = {}) {
  if (mode !== 'reading' || focus < 0 || viewOnly || !id) return;
  const ids = pickableIds(focus);
  if (!ids.includes(id)) {
    if (id === 'title' && ids.length) id = ids[0];
    else return;
  }
  let picked = [id];
  const anchor = extend && blockPick && blockPick.i === focus ? blockPick.anchor : id;
  if (extend && blockPick && blockPick.i === focus) {
    const a = ids.indexOf(anchor);
    const b = ids.indexOf(id);
    if (a >= 0 && b >= 0) picked = ids.slice(Math.min(a, b), Math.max(a, b) + 1);
  }
  const active = document.activeElement;
  if (active && sheetEls[focus].contains(active)) active.blur();
  const range = document.getSelection();
  if (range) range.removeAllRanges();
  closeBlockMenu();
  blockPick = { i: focus, ids: picked, anchor };
  markPicked();
  if (actions) openBlockActions(box || blockEl(focus, picked[picked.length - 1]).getBoundingClientRect(), from);
  else closeBlockActions();
}

function blockEl(i, id) {
  return sheetEls[i].querySelector(`:scope > [data-block="${CSS.escape(id)}"]`);
}

function markPicked() {
  if (focus < 0 || !sheetEls[focus]) return;
  const ids = new Set(blockPick && blockPick.i === focus ? blockPick.ids : []);
  for (const el of contentBlocks(focus)) el.classList.toggle('is-picked', ids.has(el.dataset.block));
  root.classList.toggle('has-picked-blocks', ids.size > 0);
}

function clearPick() {
  if (!blockPick) return;
  blockPick = null;
  markPicked();
  closeBlockActions();
}

/** What is anchored to blocks that go (ink, notes, boards after them) stays on the page, with the block before. */
function reanchorMarks(i, gone, to) {
  const marks = pageMarks(i);
  for (const mark of [...marks.ink, ...marks.stickies]) if (gone.has(String(mark.block))) mark.block = to;
  for (const board of marks.blocks) if (gone.has(String(board.after))) board.after = to;
}

function deleteBlocks(i, ids) {
  if (viewOnly || !ids.length) return;
  const page = pages[i];
  const gone = new Set(ids);
  const first = page.blocks.findIndex((b) => gone.has(b.id));
  if (first < 0) return;
  let focusId = null;
  store.group(() => {
    for (const block of page.blocks) if (gone.has(block.id)) for (const key of blockTextKeys(page, block)) store.dropText(key);
    const before = page.blocks.slice(0, first).filter((b) => !gone.has(b.id)).pop();
    for (let k = page.blocks.length - 1; k >= 0; k -= 1) if (gone.has(page.blocks[k].id)) page.blocks.splice(k, 1);
    // A page never ends up with nothing to write in.
    if (!page.blocks.some((b) => TEXT_KINDS.has(b.kind))) page.blocks.splice(Math.min(first, page.blocks.length), 0, { id: newId('b'), kind: 'p' });
    reanchorMarks(i, gone, before ? before.id : page.blocks[0].id);
    const near = page.blocks[Math.min(first, page.blocks.length - 1)];
    focusId = near && TEXT_KINDS.has(near.kind) ? near.id : null;
    commit();
  });
  blockPick = null;
  closeBlockActions();
  fillSheet(i);
  say(ids.length === 1 ? 'Block deleted' : `${ids.length} blocks deleted`);
  // With a keyboard the caret carries on in the block that follows; on a touch screen that would raise the
  // on-screen keyboard nobody asked for, over the page and its Undo.
  if (focusId && preciseKeys()) focusText(i, focusId, 0);
}

/** A block's copy on the same page: new ids for it and its rows and columns, the same words and styles. */
function cloneBlock(page, block) {
  const copy = JSON.parse(JSON.stringify(block));
  copy.id = newId(block.kind === 'table' ? 't' : 'b');
  if (copy.kind === 'table') {
    copy.rows = (copy.rows || []).map((row) => ({ ...row, id: newId('r') }));
    copy.cols = (copy.cols || []).map((col) => ({ ...col, id: newId('c') }));
    block.rows.forEach((row, r) =>
      block.cols.forEach((col, c) => {
        const rich = richOf(textKey(page, cellKey(block.id, row.id, col.id)));
        if (rich.length) store.insertRich(textKey(page, cellKey(copy.id, copy.rows[r].id, copy.cols[c].id)), 0, rich);
      }),
    );
  } else if (TEXT_KINDS.has(block.kind)) {
    const rich = richOf(textKey(page, block.id));
    if (rich.length) store.insertRich(textKey(page, copy.id), 0, rich);
  }
  return copy;
}

function duplicateBlocks(i, ids) {
  if (viewOnly || !ids.length) return;
  const page = pages[i];
  const picked = page.blocks.filter((b) => ids.includes(b.id));
  if (!picked.length) return;
  const last = Math.max(...picked.map((b) => blockIndex(page, b.id)));
  let copies = [];
  store.group(() => {
    copies = picked.map((block) => cloneBlock(page, block));
    page.blocks.splice(last + 1, 0, ...copies);
    commit();
  });
  fillSheet(i);
  blockPick = { i, ids: copies.map((c) => c.id), anchor: copies[0].id };
  markPicked();
  syncBlockActions();
  say(copies.length === 1 ? 'Block copied below' : `${copies.length} blocks copied below`);
}

function moveBlocks(i, ids, dir) {
  if (viewOnly || !ids.length) return;
  const page = pages[i];
  const at = page.blocks.map((b, k) => (ids.includes(b.id) ? k : -1)).filter((k) => k >= 0);
  if (!at.length) return;
  const first = at[0];
  const last = at[at.length - 1];
  if ((dir < 0 && first === 0) || (dir > 0 && last === page.blocks.length - 1)) return;
  store.group(() => {
    const moving = page.blocks.filter((b) => ids.includes(b.id));
    const rest = page.blocks.filter((b) => !ids.includes(b.id));
    const neighbour = dir < 0 ? page.blocks[first - 1] : page.blocks[last + 1];
    const index = rest.indexOf(neighbour) + (dir < 0 ? 0 : 1);
    rest.splice(index, 0, ...moving);
    page.blocks.splice(0, page.blocks.length, ...rest);
    commit();
  });
  fillSheet(i);
  markPicked();
  syncBlockActions();
  const el = blockEl(i, ids[dir < 0 ? 0 : ids.length - 1]);
  if (el) el.scrollIntoView({ block: 'nearest', behavior: reduceMotion.matches ? 'auto' : 'smooth' });
}

// The block actions: for the picked blocks, from their handle, the page tools, or a phone's sheet.
const blockActions = element('div', 'block-menu block-actions');
blockActions.setAttribute('role', 'menu');
blockActions.setAttribute('aria-label', 'Block');
blockActions.hidden = true;
new MutationObserver(markFormatting).observe(blockActions, { attributes: true, attributeFilter: ['hidden'] });
host.append(blockActions);
let actionsBox = null;
let actionsFrom = 'grip';

function openBlockActions(box, from = 'grip') {
  actionsBox = box;
  actionsFrom = from;
  syncBlockActions();
}

function syncBlockActions() {
  if (!blockPick || !actionsBox || blockPick.i !== focus) {
    closeBlockActions();
    return;
  }
  const page = pages[blockPick.i];
  const ids = pickableIds(blockPick.i);
  const firstAt = ids.indexOf(blockPick.ids[0]);
  const lastAt = ids.indexOf(blockPick.ids[blockPick.ids.length - 1]);
  const one = blockPick.ids.length === 1;
  const only = one ? page.blocks.find((b) => b.id === blockPick.ids[0]) : null;
  const keys = preciseKeys();
  const phone = layout.kind === 'phone';
  const rows = [
    ['turn', 'Turn into', '', !(only && TEXT_KINDS.has(only.kind))],
    ['duplicate', 'Duplicate', 'Ctrl+D', false],
    ['up', 'Move up', 'Alt+↑', firstAt <= 0],
    ['down', 'Move down', 'Alt+↓', lastAt < 0 || lastAt >= ids.length - 1],
    ['delete', 'Delete', 'Del', false],
  ];
  const parts = [];
  const count = one ? '1 block' : `${blockPick.ids.length} blocks`;
  if (phone) {
    const head = element('div', 'chooser-head');
    const close = element('button', 'chooser-close');
    close.type = 'button';
    close.dataset.action = 'close';
    close.setAttribute('aria-label', 'Close');
    close.innerHTML = CLOSE_MARK;
    head.append(element('span', 'chooser-grip'), element('h2', 'chooser-title', count), close);
    parts.push(head);
  } else parts.push(element('p', 'actions-head', count));
  const list = element('div', 'actions-list');
  for (const [action, label, hint, off] of rows) {
    if (action === 'turn' && off) continue;
    const item = element('button', `choice${action === 'delete' ? ' is-danger' : ''}`);
    item.type = 'button';
    item.setAttribute('role', 'menuitem');
    item.dataset.action = action;
    if (off) item.disabled = true;
    item.append(element('span', 'name', label));
    if (keys && hint) item.append(element('kbd', '', hint));
    list.append(item);
  }
  parts.push(list);
  blockActions.replaceChildren(...parts);
  blockActions.classList.toggle('is-sheet', phone);
  blockActions.hidden = false;
  chooserBackdrop.hidden = !phone;
  if (phone) {
    const view = window.visualViewport;
    const top = view ? view.offsetTop : 0;
    const height = view ? view.height : window.innerHeight;
    const { edge, band } = frameInsets();
    blockActions.style.transform = `translate(${edge}px, ${Math.round(top + height - blockActions.offsetHeight - band)}px)`;
  } else {
    const w = blockActions.offsetWidth;
    // With room beside the page, the menu stands in its margin next to the picked block, leaving the
    // page free: the other blocks and their handles stay in reach for Shift.
    const sheetBox = sheetEls[blockPick.i].getBoundingClientRect();
    const first = blockEl(blockPick.i, blockPick.ids[0]);
    if (first && actionsFrom !== 'tools' && window.innerWidth - sheetBox.right >= w + 32) {
      const top = first.getBoundingClientRect().top;
      placeOver(blockActions, { left: sheetBox.right + 16, right: sheetBox.right + 16 + w, width: w, top: top - 6, bottom: top - 6, height: 0 }, true);
      if (blockGrip) blockGrip.setAttribute('aria-expanded', 'true');
      return;
    }
    const box = actionsFrom === 'tools' && layout.kind === 'desktop'
      ? { left: actionsBox.right + 12, right: actionsBox.right + 12 + w, width: w, top: actionsBox.top - 8, bottom: actionsBox.top - 8, height: 0 }
      : { left: actionsBox.left - 4, right: actionsBox.left - 4 + w, width: w, top: actionsBox.top, bottom: actionsBox.bottom, height: actionsBox.height };
    placeOver(blockActions, box, true);
  }
  if (blockGrip) blockGrip.setAttribute('aria-expanded', 'true');
}

function closeBlockActions() {
  if (blockActions.hidden) return;
  blockActions.hidden = true;
  if (!menu) chooserBackdrop.hidden = true;
  if (blockGrip) blockGrip.setAttribute('aria-expanded', 'false');
}

blockActions.addEventListener('pointerdown', (event) => event.preventDefault());
blockActions.addEventListener('click', (event) => {
  const item = event.target.closest('[data-action]');
  if (!item || item.disabled || !blockPick) return;
  const { i, ids } = blockPick;
  const action = item.dataset.action;
  if (action === 'close') clearPick();
  else if (action === 'delete') deleteBlocks(i, ids);
  else if (action === 'duplicate') duplicateBlocks(i, ids);
  else if (action === 'up') moveBlocks(i, ids, -1);
  else if (action === 'down') moveBlocks(i, ids, 1);
  else if (action === 'turn') {
    const el = textElementOf(i, ids[0]);
    const at = el && locate(el);
    clearPick();
    if (at) openBlockMenu(at, { turn: true });
  }
});

// A press anywhere else lets the picked blocks go; the backdrop on a phone does the same.
listen(
  document,
  'pointerdown',
  (event) => {
    if (!blockPick) return;
    if (event.target.closest('.block-grip, .block-actions, .toolbar, dialog')) return;
    // Shift on another block's words stretches the pick to it.
    const other = event.shiftKey && mode === 'reading' && focus >= 0 ? event.target.closest('.sheet > [data-block]') : null;
    if (other && sheetEls[focus].contains(other) && other.dataset.block !== 'title' && other.dataset.block !== 'meta') {
      event.preventDefault();
      event.stopPropagation();
      pickBlocks(other.dataset.block, { extend: true, actions: !blockActions.hidden, box: actionsBox });
      return;
    }
    clearPick();
  },
  true,
);
chooserBackdrop.addEventListener('pointerdown', () => clearPick());

/** Keys while blocks are picked and no words are being written in. */
function pickKey(event) {
  if (!blockPick || mode !== 'reading' || blockPick.i !== focus) return false;
  const { i, ids } = blockPick;
  const mod = event.ctrlKey || event.metaKey;
  const all = pickableIds(i);
  if (event.key === 'Delete' || event.key === 'Backspace') deleteBlocks(i, ids);
  else if (mod && event.key.toLowerCase() === 'd') duplicateBlocks(i, ids);
  else if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) moveBlocks(i, ids, event.key === 'ArrowUp' ? -1 : 1);
  else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    // Arrows walk the pick from block to block; with Shift they stretch it.
    const edge = event.key === 'ArrowUp' ? ids[0] : ids[ids.length - 1];
    const next = all[clamp(all.indexOf(edge) + (event.key === 'ArrowUp' ? -1 : 1), 0, all.length - 1)];
    pickBlocks(next, { extend: event.shiftKey, actions: !blockActions.hidden, box: actionsBox });
  } else if (event.key === 'Enter') {
    const last = ids[ids.length - 1];
    clearPick();
    if (textElementOf(i, last)) focusText(i, last, wordsOf(textKey(pages[i], last)).length);
  } else if (event.key === 'Escape') clearPick();
  else if (event.key.length === 1 && !mod && !event.altKey) replaceBlocks(i, ids, event.key);
  else return false;
  event.preventDefault();
  event.stopPropagation();
  return true;
}

/**
 * Typing over picked blocks: they go, and a paragraph with what was typed stands where they began, as one step that
 * undo takes back. What was drawn on them stays with the paragraph before.
 */
function replaceBlocks(i, ids, text) {
  if (viewOnly || !ids.length) return;
  const page = pages[i];
  const gone = new Set(ids);
  const first = page.blocks.findIndex((b) => gone.has(b.id));
  if (first < 0) return;
  const id = newId('b');
  store.group(() => {
    for (const block of page.blocks) if (gone.has(block.id)) for (const key of blockTextKeys(page, block)) store.dropText(key);
    const before = page.blocks.slice(0, first).filter((b) => !gone.has(b.id)).pop();
    for (let k = page.blocks.length - 1; k >= 0; k -= 1) if (gone.has(page.blocks[k].id)) page.blocks.splice(k, 1);
    page.blocks.splice(first, 0, { id, kind: 'p' });
    reanchorMarks(i, gone, before ? before.id : id);
    commit();
    store.editText(textKey(page, id), { index: 0, remove: 0, insert: text });
  });
  blockPick = null;
  closeBlockActions();
  fillSheet(i);
  focusText(i, id, text.length);
}

const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Picked blocks copy and cut as they read: Markdown for anything, and plain paragraphs for apps that take HTML.
function copyPicked(event) {
  if (!blockPick || mode !== 'reading' || blockPick.i !== focus || isEditing() || !event.clipboardData) return false;
  const page = pages[blockPick.i];
  const picked = page.blocks.filter((block) => blockPick.ids.includes(block.id));
  if (!picked.length) return false;
  const richOfBlock = (id) => richOf(textKey(page, id));
  event.clipboardData.setData('text/plain', blocksToMarkdown(picked, richOfBlock));
  const html = picked
    .flatMap((block) => blockTextKeys(page, block).map((key) => `<p>${escapeHtml(wordsOf(key))}</p>`))
    .join('');
  if (html) event.clipboardData.setData('text/html', html);
  event.preventDefault();
  return true;
}
listen(document, 'copy', (event) => {
  if (copyPicked(event)) say(blockPick.ids.length === 1 ? 'Block copied' : `${blockPick.ids.length} blocks copied`);
});
listen(document, 'cut', (event) => {
  if (viewOnly || !copyPicked(event)) return;
  deleteBlocks(blockPick.i, blockPick.ids);
});

// A drag that starts in a paragraph's words and goes on into another block picks the blocks it passes over, as a
// whole: words cannot be chosen across two of them, so the blocks themselves are.
let textSweep = null;
listen(window, 'pointermove', (event) => {
  if (!textSweep || !(event.buttons & 1) || mode !== 'reading' || focus !== textSweep.i) return;
  const under = document.elementFromPoint(event.clientX, event.clientY)?.closest('.sheet > [data-block]');
  if (!under || !sheetEls[focus].contains(under) || isHead(under.dataset.block)) return;
  if (!textSweep.picking && under.dataset.block === textSweep.from) return;
  if (!textSweep.picking) {
    textSweep.picking = true;
    root.classList.add('is-sweeping');
    pickBlocks(textSweep.from);
  }
  pickBlocks(under.dataset.block, { extend: true });
  document.getSelection()?.removeAllRanges();
}, { passive: true });
listen(window, 'pointerup', () => {
  if (!textSweep) return;
  textSweep = null;
  root.classList.remove('is-sweeping');
});
listen(document, 'selectstart', (event) => {
  if (textSweep && textSweep.picking) event.preventDefault();
});

/** The menu opened from the + beside a block, or from the page tools: what is chosen goes in after that block. */
function openInsertMenu(afterId, box, from = 'plus') {
  if (mode !== 'reading' || focus < 0 || viewOnly || !afterId) return;
  formatBar.hidden = true;
  menu = { mode: 'insert', from, key: null, el: null, i: focus, after: afterId, turn: false, slashAt: -1, query: '', index: 0, box };
  chooserList.setAttribute('aria-label', 'Insert a block');
  renderBlockMenu();
  syncInsertButton();
}

function closeBlockMenu() {
  if (menu && menu.el) {
    menu.el.removeAttribute('aria-activedescendant');
    menu.el.removeAttribute('aria-controls');
  }
  menu = null;
  blockMenu.hidden = true;
  chooserBackdrop.hidden = true;
  syncInsertButton();
}

/** A choice from the insert menu: an empty line takes it as it is; otherwise the new block goes after. One undo step. */
function insertChoice(i, afterId, choice) {
  if (viewOnly || mode !== 'reading' || i !== focus) return;
  const page = pages[i];
  const shape = choice.shape;
  if (shape.kind === 'board') {
    addBoardBlock(afterId === 'title' ? null : afterId);
    return;
  }
  if (shape.kind === 'image') {
    askImageBlock(afterId);
    return;
  }
  const target = page.blocks.find((b) => b.id === afterId) || null;
  const reuse = Boolean(target && target.kind === 'p' && !store.readText(textKey(page, target.id)));
  let focusId = null;
  store.group(() => {
    let index = target ? blockIndex(page, target.id) : -1;
    if (!reuse) page.blocks.splice(index + 1, 0, { id: newId('b'), kind: 'p' });
    index = reuse ? index : index + 1;
    const block = page.blocks[index];
    focusId = block.id;
    if (shape.kind === 'divider') {
      block.kind = 'divider';
      const next = { id: newId('b'), kind: 'p' };
      page.blocks.splice(index + 1, 0, next);
      focusId = next.id;
    } else if (shape.kind !== 'table') {
      block.kind = shape.kind;
      if (shape.kind === 'h') block.level = shape.level || 1;
    }
    commit();
    fillSheet(i);
    if (shape.kind === 'table') {
      const el = textElementOf(i, block.id);
      const at = el && locate(el);
      if (at) insertTable(at);
      focusId = null;
    }
  });
  if (focusId) focusText(i, focusId, 0);
}

function chooseBlock(choice) {
  if (!menu || !choice) return;
  if (menu.mode === 'insert') {
    const { i, after } = menu;
    closeBlockMenu();
    insertChoice(i, after, choice);
    return;
  }
  const { el, turn, slashAt } = menu;
  const at = locate(el);
  closeBlockMenu();
  if (!at || !at.block) return;
  el.focus({ preventScroll: true });
  if (!turn && slashAt >= 0) {
    // The typed `/` and its filter go; the block takes the choice.
    const range = selectionIn(at);
    store.editText(at.key, { index: slashAt, remove: Math.max(1, range.start - slashAt), insert: '' });
    settle(el, at.key);
    selectIn(el, slashAt);
  }
  if (choice.shape.kind === 'board') {
    addBoardBlock(at.block.id);
    return;
  }
  if (choice.shape.kind === 'image') {
    askImageBlock(at.block.id);
    return;
  }
  if (choice.shape.kind === 'table') {
    insertTable(locate(el) || at);
    return;
  }
  turnInto(locate(el) || at, choice.shape);
}

/** Keeps the slash menu in step with what is typed after the `/`. */
function updateMenu(at) {
  if (!menu || menu.turn) return;
  if (menu.mode === 'insert') {
    closeBlockMenu();
    return;
  }
  if (at.el !== menu.el) {
    closeBlockMenu();
    return;
  }
  const range = offsetsIn(at.el);
  const text = at.el.textContent;
  if (!range || range.start <= menu.slashAt || text[menu.slashAt] !== '/') {
    closeBlockMenu();
    return;
  }
  menu.query = text.slice(menu.slashAt + 1, range.start);
  // A space after words that match nothing means this `/` was just a slash.
  if (menu.query.length > 24 || (/\s/.test(menu.query) && !menuChoices().length)) {
    closeBlockMenu();
    return;
  }
  renderBlockMenu();
}

blockMenu.addEventListener('pointerdown', (event) => event.preventDefault());
// The highlight follows the mouse, so Enter and a click agree on what is chosen.
blockMenu.addEventListener('pointermove', (event) => {
  if (!menu || event.pointerType !== 'mouse') return;
  const option = event.target.closest('[data-choice]');
  if (!option) return;
  const k = menuChoices().findIndex((choice) => choice.id === option.dataset.choice);
  if (k >= 0 && k !== menu.index) {
    menu.index = k;
    markChoice();
  }
});
chooserBackdrop.addEventListener('pointerdown', (event) => {
  event.preventDefault();
  closeBlockMenu();
});
listen(
  document,
  'pointerdown',
  (event) => {
    if (!menu || menu.mode !== 'insert') return;
    if (blockMenu.contains(event.target) || event.target.closest('.block-add, .toolbar')) return;
    closeBlockMenu();
  },
  true,
);
blockMenu.addEventListener('click', (event) => {
  if (event.target.closest('[data-chooser="close"]')) {
    closeBlockMenu();
    return;
  }
  const option = event.target.closest('[data-choice]');
  if (option) chooseBlock(BLOCK_CHOICES.find((choice) => choice.id === option.dataset.choice));
});

/** Markdown at the start of a paragraph turns it into that block as soon as its space is typed. */
const BLOCK_SHORTCUTS = [
  [/^#\s$/, { kind: 'h', level: 1 }],
  [/^##\s$/, { kind: 'h', level: 2 }],
  [/^###\s$/, { kind: 'h', level: 3 }],
  [/^[-*+]\s$/, { kind: 'bullet' }],
  [/^1[.)]\s$/, { kind: 'number' }],
  [/^\[\s?\]\s$/, { kind: 'todo' }],
  [/^\[x\]\s$/i, { kind: 'todo', done: true }],
  [/^>\s$/, { kind: 'quote' }],
  [/^```$/, { kind: 'code' }],
  [/^---$/, { kind: 'divider' }],
];

function blockShortcut(at, change) {
  if (!at.block || at.block.kind !== 'p' || change.remove || change.insert.length !== 1) return false;
  const caret = change.index + 1;
  const head = at.el.textContent.slice(0, caret);
  const rule = BLOCK_SHORTCUTS.find(([pattern]) => pattern.test(head));
  if (!rule) return false;
  turnInto(at, rule[1], { cut: caret });
  return true;
}

/** `**bold**`, `*italic*`, `_italic_`, `~~strike~~` and `` `code` `` take their style when the closing mark is typed. */
const INLINE_SHORTCUTS = [
  [/\*\*(?=\S)([^*]+?)(?<=\S)\*\*$/, 'bold', 2],
  [/(?<![*\w])\*(?=[^\s*])([^*]+?)(?<=\S)\*$/, 'italic', 1],
  [/(?<![_\w])_(?=[^\s_])([^_]+?)(?<=\S)_$/, 'italic', 1],
  [/~~(?=\S)([^~]+?)(?<=\S)~~$/, 'strike', 2],
  [/`([^`]+)`$/, 'code', 1],
];

function inlineShortcut(at, change) {
  if (!stylesAllowed(at) || change.remove || change.insert.length !== 1 || !'*_~`'.includes(change.insert)) return false;
  const caret = change.index + 1;
  const head = at.el.textContent.slice(0, caret);
  for (const [pattern, style, marks] of INLINE_SHORTCUTS) {
    const match = head.match(pattern);
    if (!match) continue;
    const start = match.index;
    const inner = match[1].length;
    store.group(() => {
      store.editText(at.key, { index: caret - marks, remove: marks, insert: '' });
      store.editText(at.key, { index: start, remove: marks, insert: '' });
      store.formatText(at.key, start, inner, { [style]: true });
    });
    settle(at.el, at.key);
    selectIn(at.el, start + inner);
    // What is typed next is plain again.
    const attrs = attrsForTyping(store.readRich(at.key), start + inner);
    delete attrs[style];
    pending = { key: at.key, at: start + inner, attrs };
    afterWriting(at.i);
    return true;
  }
  return false;
}

listen(host, 'compositionstart', () => {
  composing = true;
});
listen(host, 'compositionend', (event) => {
  composing = false;
  const el = writableFrom(event.target);
  // Words that arrived while composing wait until now to be drawn.
  if (el) {
    setTimeout(() => {
      const at = el.isConnected && !composing ? locate(el) : null;
      if (at) settle(el, at.key);
    }, 0);
  }
});

listen(host, 'input', (event) => {
  const el = writableFrom(event.target);
  if (!el || viewOnly) return;
  const at = locate(el);
  if (!at) return;
  const before = store.readRich(at.key);
  const text = el.textContent;
  const change = textChange(richText(before), text);
  if (change) {
    const attrs = pending && pending.key === at.key && pending.at === change.index ? pending.attrs : attrsForTyping(before, change.index);
    pending = null;
    store.editText(at.key, change, at.block && at.block.kind === 'code' ? {} : attrs);
  }
  if (at.id === 'title') {
    at.page.title = text;
    setLabel(at.i);
  }
  if (at.id === 'meta') {
    at.page.meta = text;
    setLabel(at.i);
  }
  if (composing || event.isComposing) return;
  if (change && blockShortcut(at, change)) return;
  if (change && inlineShortcut(at, change)) return;
  settle(el, at.key);
  if (change && !menu && change.insert === '/' && !change.remove && at.block && at.block.kind !== 'code' && !isCell(at) && (change.index === 0 || /\s/.test(text[change.index - 1]))) {
    openBlockMenu(at, { slashAt: change.index });
  } else updateMenu(at);
  afterWriting(at.i);
});

listen(host, 'focusout', (event) => {
  // A page's title in the records follows its shared text, for lists and search elsewhere.
  if (event.target.dataset && isHead(event.target.dataset.text) && sheetEls.some((sheet) => sheet.contains(event.target))) commit();
  if (menu && event.target === menu.el) {
    setTimeout(() => {
      if (menu && document.activeElement !== menu.el) closeBlockMenu();
    }, 0);
  }
});

listen(document, 'selectionchange', () => {
  if (pending) {
    const selected = document.getSelection();
    const el = writableFrom(selected && selected.anchorNode);
    const range = el ? offsetsIn(el) : null;
    if (!el || !range || locate(el).key !== pending.key || range.start !== pending.at) pending = null;
  }
  if (!composing) renderFormatBar();
  syncInsertButton();
});

/** Keys on the block menu while it is open. */
function menuKey(event) {
  if (!menu) return false;
  const choices = menuChoices();
  const mod = event.ctrlKey || event.metaKey || event.altKey;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    if (!choices.length) return false;
    menu.index = (menu.index + (event.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length;
    renderBlockMenu();
  } else if ((event.key === 'Home' || event.key === 'End') && choices.length && menu.mode !== 'slash') {
    menu.index = event.key === 'Home' ? 0 : choices.length - 1;
    renderBlockMenu();
  } else if ((event.key === 'Enter' || event.key === 'Tab') && choices.length) {
    chooseBlock(choices[menu.index]);
  } else if (event.key === 'Escape') {
    closeBlockMenu();
  } else if (menu.mode === 'insert' && !mod && (event.key === 'Backspace' || event.key.length === 1)) {
    // Opened from a + or the page tools, the menu has no words of its own: what is typed filters it.
    menu.query = event.key === 'Backspace' ? menu.query.slice(0, -1) : (menu.query + event.key).slice(0, 24);
    menu.index = 0;
    renderBlockMenu();
  } else return false;
  event.preventDefault();
  event.stopPropagation();
  return true;
}

const BLOCK_KEYS = { Digit0: { kind: 'p' }, Digit1: { kind: 'h', level: 1 }, Digit2: { kind: 'h', level: 2 }, Digit3: { kind: 'h', level: 3 } };
const LIST_KEYS = { Digit7: { kind: 'number' }, Digit8: { kind: 'bullet' }, Digit9: { kind: 'todo' } };
const STYLE_KEYS = { b: 'bold', i: 'italic', u: 'underline', e: 'code' };

listen(
  host,
  'keydown',
  (event) => {
    const el = writableFrom(event.target);
    if (!el || viewOnly || event.isComposing || composing) return;
    const at = locate(el);
    if (!at) return;
    if (menuKey(event)) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key;
    const lower = key.toLowerCase();
    const range = selectionIn(at);
    const handled = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (mod && !event.altKey && (lower === 'z' || lower === 'y')) {
      // Undo while writing goes through the shared history, like every other edit.
      handled();
      if (lower === 'y' || event.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && !event.altKey && !event.shiftKey && STYLE_KEYS[lower]) {
      handled();
      toggleStyle(at, STYLE_KEYS[lower]);
      return;
    }
    if (mod && event.shiftKey && !event.altKey && (lower === 'x' || lower === 's')) {
      handled();
      toggleStyle(at, 'strike');
      return;
    }
    if (mod && event.shiftKey && !event.altKey && lower === 'h') {
      handled();
      toggleStyle(at, 'highlight', toolColours.marker || 'lemon');
      return;
    }
    if (mod && !event.shiftKey && !event.altKey && lower === 'k') {
      handled();
      if (stylesAllowed(at)) openLinkEditor(at);
      return;
    }
    if (isCell(at)) {
      if (tableKey(event, at, range)) handled();
      return;
    }
    if (mod && event.altKey && BLOCK_KEYS[event.code] && at.block) {
      handled();
      turnInto(at, BLOCK_KEYS[event.code]);
      return;
    }
    if (mod && event.shiftKey && LIST_KEYS[event.code] && at.block) {
      handled();
      turnInto(at, LIST_KEYS[event.code]);
      return;
    }
    if (key === 'Enter') {
      handled();
      onEnter(at, range, { shift: event.shiftKey, mod });
      return;
    }
    if (key === 'Backspace' && !mod && range.start === 0 && range.end === 0 && !isHead(at.id)) {
      if (onBackspaceAtStart(at)) handled();
      return;
    }
    if (key === 'Delete' && !mod && range.start === range.end && range.end === el.textContent.length && !isHead(at.id)) {
      if (onDeleteAtEnd(at)) handled();
      return;
    }
    if (key === 'Tab' && !mod && !event.altKey) {
      handled();
      if (!at.block) return;
      if (LIST_KINDS.has(at.block.kind)) {
        const index = blockIndex(at.page, at.block.id);
        const previous = at.page.blocks[index - 1];
        const deepest = previous && LIST_KINDS.has(previous.kind) ? indentOf(previous) + 1 : 0;
        setIndent(at, event.shiftKey ? indentOf(at.block) - 1 : Math.min(deepest, indentOf(at.block) + 1));
      } else if (at.block.kind === 'code') {
        const text = store.readText(at.key);
        const lineStart = text.lastIndexOf('\n', range.start - 1) + 1;
        if (!event.shiftKey) insertPlain(at, range, '  ');
        else if (text.startsWith('  ', lineStart)) {
          store.editText(at.key, { index: lineStart, remove: 2, insert: '' });
          settle(el, at.key);
          selectIn(el, Math.max(lineStart, range.start - 2));
        }
      }
      return;
    }
    // Shift with an arrow, the words already chosen to the block's end (or start): the choice goes on as blocks.
    if (event.shiftKey && !mod && !event.altKey && at.block && !isCell(at) && (key === 'ArrowDown' || key === 'ArrowUp')) {
      const down = key === 'ArrowDown';
      const length = el.textContent.length;
      const all = pickableIds(at.i);
      const next = all[all.indexOf(at.block.id) + (down ? 1 : -1)];
      if (next && (down ? range.end === length : range.start === 0)) {
        handled();
        pickBlocks(at.block.id);
        pickBlocks(next, { extend: true });
        return;
      }
    }
    if (!mod && !event.altKey && !event.shiftKey && range.start === range.end) {
      const edge =
        (key === 'ArrowUp' && caretOnEdgeLine(el, 'first')) ||
        (key === 'ArrowDown' && caretOnEdgeLine(el, 'last')) ||
        (key === 'ArrowLeft' && range.start === 0) ||
        (key === 'ArrowRight' && range.end === el.textContent.length);
      if (edge && moveAcross(at, key)) handled();
    }
  },
  true,
);

// Phone keyboards often send Enter and Backspace only as input events, without a key.
listen(
  host,
  'beforeinput',
  (event) => {
    const el = writableFrom(event.target);
    if (!el || viewOnly) return;
    const at = locate(el);
    if (!at) return;
    const type = event.inputType;
    if (type === 'historyUndo' || type === 'historyRedo') {
      event.preventDefault();
      if (type === 'historyUndo') undo();
      else redo();
    } else if (type === 'formatBold' || type === 'formatItalic' || type === 'formatUnderline') {
      event.preventDefault();
      toggleStyle(at, { formatBold: 'bold', formatItalic: 'italic', formatUnderline: 'underline' }[type]);
    } else if ((type === 'insertParagraph' || type === 'insertLineBreak') && !composing) {
      event.preventDefault();
      if (menu) chooseBlock(menuChoices()[menu.index]);
      else onEnter(at, selectionIn(at), { shift: type === 'insertLineBreak' });
    } else if (type === 'deleteContentBackward' && !isHead(at.id)) {
      const range = selectionIn(at);
      if (range.start === 0 && range.end === 0 && onBackspaceAtStart(at)) event.preventDefault();
    }
  },
  true,
);

// Pasting: markup keeps the styles and blocks a page knows, plain text reads markdown, and a lone address
// over selected words makes them a link.
listen(
  host,
  'paste',
  (event) => {
    const el = writableFrom(event.target);
    if (!el || viewOnly || !event.clipboardData) return;
    const at = locate(el);
    if (!at) return;
    // A picture pasted while writing goes in after the block being written in.
    const pictures = [...event.clipboardData.files].filter((file) => file.type.startsWith('image/'));
    if (pictures.length && !isCell(at)) {
      event.preventDefault();
      insertImageBlocks(pictures, at.page.slug, isHead(at.id) ? null : at.id);
      return;
    }
    const html = event.clipboardData.getData('text/html');
    const plain = event.clipboardData.getData('text/plain');
    if (!html && !plain) return;
    event.preventDefault();
    const range = selectionIn(at);
    const lone = plain.trim();
    if (isHead(at.id) || (at.block && at.block.kind === 'code')) {
      insertPlain(at, range, isHead(at.id) ? plain.replace(/\s*\n\s*/g, ' ') : plain.replace(/\r\n?/g, '\n'));
      return;
    }
    if (!/\s/.test(lone) && /^https?:\/\//i.test(lone) && safeHref(lone)) {
      if (range.start !== range.end) store.formatText(at.key, range.start, range.end - range.start, { link: safeHref(lone) });
      else store.insertRich(at.key, range.start, [[lone, { link: safeHref(lone) }]]);
      settle(el, at.key);
      selectIn(el, range.start === range.end ? range.start + lone.length : range.end);
      afterWriting(at.i);
      return;
    }
    const blocks = (html ? blocksFromHtml(html) : blocksFromText(plain)).filter((block) => TEXT_KINDS.has(block.kind) || block.kind === 'divider' || block.kind === 'table');
    if (!blocks.length) return;
    if (isCell(at)) {
      // A cell holds words only: pasted blocks become its lines.
      const lines = blocks.flatMap((block) => (block.kind === 'table' ? block.rows.map((row) => row.map((cell) => richText(cell)).join('\t')) : block.rich ? [richText(block.rich)] : []));
      if (blocks.length === 1 && blocks[0].rich) {
        store.editText(at.key, { index: range.start, remove: range.end - range.start, insert: '' });
        store.insertRich(at.key, range.start, blocks[0].rich);
        settle(el, at.key);
        selectIn(el, range.start + richLength(blocks[0].rich));
        afterWriting(at.i);
      } else insertPlain(at, range, lines.join('\n'));
      return;
    }
    pasteBlocks(at, range, blocks);
  },
  true,
);

function pasteBlocks(at, range, blocks) {
  const { i, page, block } = at;
  if (!block) return;
  const rich = store.readRich(at.key);
  const length = richLength(rich);
  const tail = sliceRich(rich, range.end);
  const [first, ...rest] = blocks;
  let focusId = block.id;
  let caret = range.start;
  store.group(() => {
    const whole = first.kind === 'divider' || first.kind === 'table';
    const cutTo = rest.length || whole ? length : range.end;
    if (cutTo > range.start) store.editText(at.key, { index: range.start, remove: cutTo - range.start, insert: '' });
    // The first piece joins the words at the caret; an empty paragraph also takes its kind.
    if (!whole) {
      if (!length && block.kind === 'p' && first.kind !== 'p') {
        block.kind = first.kind;
        if (first.level) block.level = first.level;
        if (first.indent) block.indent = first.indent;
        if (first.kind === 'todo') block.done = Boolean(first.done);
      }
      store.insertRich(at.key, range.start, first.rich);
      caret = range.start + richLength(first.rich);
    }
    let index = blockIndex(page, block.id);
    for (const piece of first.kind === 'divider' || first.kind === 'table' ? blocks : rest) {
      if (piece.kind === 'table') {
        const table = newTable(piece.rows.length, Math.max(1, ...piece.rows.map((row) => row.length)));
        index += 1;
        page.blocks.splice(index, 0, table);
        piece.rows.forEach((cells, r) =>
          cells.forEach((rich, c) => {
            if (rich && rich.length) store.insertRich(textKey(page, cellKey(table.id, table.rows[r].id, table.cols[c].id)), 0, rich);
          }),
        );
        continue;
      }
      const id = newId('b');
      const next = { id, kind: piece.kind };
      if (piece.level) next.level = piece.level;
      if (piece.indent) next.indent = piece.indent;
      if (piece.kind === 'todo') next.done = Boolean(piece.done);
      index += 1;
      page.blocks.splice(index, 0, next);
      if (piece.rich && piece.rich.length) store.insertRich(textKey(page, id), 0, piece.rich);
      if (piece.kind !== 'divider') {
        focusId = id;
        caret = richLength(piece.rich || []);
      }
    }
    if ((rest.length || whole) && tail.length) {
      // The words that were after the caret follow the last pasted piece.
      const last = page.blocks[index];
      if (!TEXT_KINDS.has(last.kind)) {
        const id = newId('b');
        page.blocks.splice(index + 1, 0, { id, kind: 'p' });
        store.insertRich(textKey(page, id), 0, tail);
        focusId = id;
        caret = 0;
      } else store.insertRich(textKey(page, last.id), richLength(store.readRich(textKey(page, last.id))), tail);
    }
    commit();
  });
  fillSheet(i);
  focusText(i, focusId, caret);
}

listen(
  host,
  'click',
  (event) => {
    if (mode !== 'reading') return;
    const check = event.target.closest('.sheet .li.is-todo > .check');
    if (check) {
      const i = sheetEls.findIndex((sheet) => sheet.contains(check));
      const block = i >= 0 && pages[i].blocks.find((b) => b.id === check.parentElement.dataset.block);
      if (block) toggleDone(i, block);
      return;
    }
    // Links on a page open in a new tab: straight away for viewers, with Ctrl or Cmd held while writing.
    const link = event.target.closest('.sheet a[href]');
    if (link && mode === 'reading') {
      event.preventDefault();
      if (viewOnly || event.ctrlKey || event.metaKey) window.open(link.href, '_blank', 'noopener,noreferrer');
    }
  },
  true,
);

listen(
  host,
  'pointerdown',
  (event) => {
    if (mode === 'reading' && event.target.closest('.sheet .check')) event.preventDefault();
  },
  true,
);

listen(
  window,
  'scroll',
  () => {
    if (menu) closeBlockMenu();
    if (!linkEditor.hidden) closeLinkEditor({ refocus: false });
    if (!formatBar.hidden) renderFormatBar();
  },
  { passive: true },
);

// ---- Tables on pages ----------------------------------------------------------------------------
// A table block keeps its rows and columns in order (each its own record) and one shared text per cell,
// keyed `block:row:column`. Column widths are weights, so the table always fills the page's measure.

const TABLE_DEFAULT = { rows: 3, cols: 3 };
const cellKey = (blockId, rowId, colId) => `${blockId}:${rowId}:${colId}`;
const isCell = (at) => Boolean(at && at.block && at.block.kind === 'table' && at.id.includes(':'));
const cellPlace = (at) => {
  const [, rowId, colId] = at.id.split(':');
  const r = (at.block.rows || []).findIndex((row) => row.id === rowId);
  const c = (at.block.cols || []).findIndex((col) => col.id === colId);
  return { r, c, rowId, colId };
};
const tableCellKeys = (page, block) =>
  (block.rows || []).flatMap((row) => (block.cols || []).map((col) => textKey(page, cellKey(block.id, row.id, col.id))));

/** Every shared text a block owns: its words, or each of its cells. */
function blockTextKeys(page, block) {
  if (block.kind === 'table') return tableCellKeys(page, block);
  return TEXT_KINDS.has(block.kind) ? [textKey(page, block.id)] : [];
}

function newTable(rows = TABLE_DEFAULT.rows, cols = TABLE_DEFAULT.cols) {
  return {
    id: newId('t'),
    kind: 'table',
    header: true,
    rows: Array.from({ length: rows }, () => ({ id: newId('r') })),
    cols: Array.from({ length: cols }, () => ({ id: newId('c'), w: 1 })),
  };
}

const TABLE_ICONS = {
  row: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6v12M6 12h12"/></svg>',
  more: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h.01M12 12h.01M18 12h.01"/></svg>',
};

function tableElement(page, block) {
  const wrap = element('div', 'table-block');
  const scroll = element('div', 'table-scroll');
  const inner = element('div', 'table-inner');
  const cols = block.cols || [];
  const rows = block.rows || [];
  const weights = cols.map((col) => Math.max(0.05, Number(col.w) || 1));
  const total = weights.reduce((sum, w) => sum + w, 0) || 1;
  inner.style.setProperty('--cols', String(Math.max(1, cols.length)));
  const table = element('table');
  const group = element('colgroup');
  weights.forEach((w) => {
    const col = element('col');
    col.style.width = `${(w / total) * 100}%`;
    group.append(col);
  });
  const body = element('tbody');
  rows.forEach((row, r) => {
    const tr = element('tr');
    tr.dataset.row = row.id;
    for (const col of cols) {
      const cell = element(r === 0 && block.header !== false ? 'th' : 'td');
      cell.dataset.col = col.id;
      cell.append(textElement('div', 'cell', page, cellKey(block.id, row.id, col.id), ''));
      tr.append(cell);
    }
    body.append(tr);
  });
  table.append(group, body);
  inner.append(table);
  if (!viewOnly) {
    // Grips between columns resize them; the two around a grip trade width, the rest stay.
    let left = 0;
    weights.slice(0, -1).forEach((w, k) => {
      left += w / total;
      const grip = element('span', 'col-grip');
      grip.dataset.grip = String(k);
      grip.style.left = `${left * 100}%`;
      grip.setAttribute('aria-hidden', 'true');
      inner.append(grip);
    });
  }
  scroll.append(inner);
  wrap.append(scroll);
  if (!viewOnly) {
    const addRow = element('button', 'table-add is-row');
    addRow.type = 'button';
    addRow.tabIndex = -1;
    addRow.dataset.table = 'add-row';
    addRow.setAttribute('aria-label', 'Add a row');
    addRow.title = 'Add a row';
    addRow.innerHTML = TABLE_ICONS.row;
    const addCol = element('button', 'table-add is-col');
    addCol.type = 'button';
    addCol.tabIndex = -1;
    addCol.dataset.table = 'add-col';
    addCol.setAttribute('aria-label', 'Add a column');
    addCol.title = 'Add a column';
    addCol.innerHTML = TABLE_ICONS.row;
    const more = element('button', 'table-more');
    more.type = 'button';
    more.tabIndex = -1;
    more.dataset.table = 'menu';
    more.setAttribute('aria-label', 'Table options');
    more.title = 'Table options';
    more.setAttribute('aria-haspopup', 'menu');
    more.innerHTML = TABLE_ICONS.more;
    wrap.append(addRow, addCol, more);
  }
  return wrap;
}

/** Changes a table's shape as one step: rows, columns, the header row or the whole table. */
function editTable(i, block, change, focusCell) {
  if (viewOnly) return;
  const page = pages[i];
  store.group(() => {
    change(page);
    commit();
  });
  fillSheet(i);
  if (focusCell) {
    const target = focusCell();
    if (target) focusText(i, target, 0);
  }
}

function insertRow(i, block, index, then = 0) {
  const row = { id: newId('r') };
  editTable(i, block, () => block.rows.splice(index, 0, row), () => block.cols[then] && cellKey(block.id, row.id, block.cols[then].id));
  return row;
}

function insertCol(i, block, index) {
  const weights = block.cols.map((col) => Number(col.w) || 1);
  const col = { id: newId('c'), w: weights.length ? weights.reduce((a, b) => a + b, 0) / weights.length : 1 };
  editTable(i, block, () => block.cols.splice(index, 0, col), () => block.rows[0] && cellKey(block.id, block.rows[0].id, col.id));
}

function deleteRow(i, block, index) {
  if (block.rows.length <= 1) {
    deleteTable(i, block);
    return;
  }
  const page = pages[i];
  const row = block.rows[index];
  editTable(
    i,
    block,
    () => {
      for (const col of block.cols) store.dropText(textKey(page, cellKey(block.id, row.id, col.id)));
      block.rows.splice(index, 1);
    },
    () => block.cols[0] && cellKey(block.id, block.rows[Math.min(index, block.rows.length - 1)].id, block.cols[0].id),
  );
}

function deleteCol(i, block, index) {
  if (block.cols.length <= 1) {
    deleteTable(i, block);
    return;
  }
  const page = pages[i];
  const col = block.cols[index];
  editTable(
    i,
    block,
    () => {
      for (const row of block.rows) store.dropText(textKey(page, cellKey(block.id, row.id, col.id)));
      block.cols.splice(index, 1);
    },
    () => block.rows[0] && cellKey(block.id, block.rows[0].id, block.cols[Math.min(index, block.cols.length - 1)].id),
  );
}

function deleteTable(i, block) {
  const page = pages[i];
  const index = blockIndex(page, block.id);
  let focusId = null;
  editTable(i, block, () => {
    for (const key of tableCellKeys(page, block)) store.dropText(key);
    page.blocks.splice(index, 1);
    // A page never ends up with nothing to write in.
    if (!page.blocks.some((b) => TEXT_KINDS.has(b.kind))) page.blocks.splice(index, 0, { id: newId('b'), kind: 'p' });
    const near = page.blocks[Math.min(index, page.blocks.length - 1)];
    focusId = near && TEXT_KINDS.has(near.kind) ? near.id : null;
  });
  if (focusId) focusText(i, focusId, 0);
}

/** A table in place of an empty paragraph, or after one with words; a paragraph after it to carry on. */
function insertTable(at, rowsOfRich = null) {
  if (!at.block || viewOnly) return;
  const { i, page, block } = at;
  const shape = rowsOfRich ? { rows: rowsOfRich.length, cols: Math.max(1, ...rowsOfRich.map((row) => row.length)) } : TABLE_DEFAULT;
  const table = newTable(shape.rows, shape.cols);
  if (rowsOfRich) table.header = rowsOfRich.header !== false;
  store.group(() => {
    let index = blockIndex(page, block.id);
    if (block.kind === 'p' && !store.readText(at.key)) page.blocks.splice(index, 1, table);
    else page.blocks.splice(++index, 0, table);
    const after = page.blocks[index + 1];
    if (!after || !TEXT_KINDS.has(after.kind)) page.blocks.splice(index + 1, 0, { id: newId('b'), kind: 'p' });
    if (rowsOfRich) {
      rowsOfRich.forEach((cells, r) =>
        cells.forEach((rich, c) => {
          if (rich && rich.length) store.insertRich(textKey(page, cellKey(table.id, table.rows[r].id, table.cols[c].id)), 0, rich);
        }),
      );
    }
    commit();
  });
  fillSheet(i);
  focusText(i, cellKey(table.id, table.rows[0].id, table.cols[0].id), 0);
}

/** Moves to another cell, adding a row when Tab or Enter runs off the end of the table. */
function moveCell(at, dr, dc, { grow = false } = {}) {
  const { i, block } = at;
  const { r, c } = cellPlace(at);
  let row = r + dr;
  let col = c + dc;
  if (col >= block.cols.length) {
    col = 0;
    row += 1;
  } else if (col < 0) {
    col = block.cols.length - 1;
    row -= 1;
  }
  if (row >= block.rows.length) {
    if (!grow) return false;
    insertRow(i, block, block.rows.length, dc ? 0 : col);
    return true;
  }
  if (row < 0) return false;
  focusText(i, cellKey(block.id, block.rows[row].id, block.cols[col].id), 0);
  const el = textElementOf(i, cellKey(block.id, block.rows[row].id, block.cols[col].id));
  if (el && dc) selectIn(el, 0, el.textContent.length);
  return true;
}

/** Up and down arrows in a table go to the cell above or below, then out of the table. */
function moveVertically(at, key) {
  const { i, block } = at;
  const { r, c } = cellPlace(at);
  const row = r + (key === 'ArrowUp' ? -1 : 1);
  if (row >= 0 && row < block.rows.length) {
    const target = textElementOf(i, cellKey(block.id, block.rows[row].id, block.cols[c].id));
    const caret = caretRect();
    target.focus({ preventScroll: true });
    const box = target.getBoundingClientRect();
    selectIn(target, offsetAtPoint(target, caret ? caret.left : box.left, key === 'ArrowUp' ? box.bottom - 8 : box.top + 8));
    return true;
  }
  const all = [...sheetEls[i].querySelectorAll('[data-text]')];
  const cells = all.filter((el) => el.closest('.table-block') === at.el.closest('.table-block'));
  const outside = key === 'ArrowUp' ? all[all.indexOf(cells[0]) - 1] : all[all.indexOf(cells[cells.length - 1]) + 1];
  if (!outside) return false;
  outside.focus({ preventScroll: true });
  selectIn(outside, key === 'ArrowUp' ? outside.textContent.length : 0);
  return true;
}

/** Keys inside a table cell. Returns true when the key was used. */
function tableKey(event, at, range) {
  const mod = event.ctrlKey || event.metaKey;
  if (event.key === 'Tab' && !mod && !event.altKey) {
    moveCell(at, 0, event.shiftKey ? -1 : 1, { grow: !event.shiftKey });
    return true;
  }
  if (event.key === 'Enter' && !mod) {
    if (event.shiftKey) insertPlain(at, range, '\n');
    else moveCell(at, 1, 0, { grow: true });
    return true;
  }
  if (event.key === 'Enter' && mod) {
    // Ctrl+Enter leaves the table for the paragraph after it.
    const page = at.page;
    const index = blockIndex(page, at.block.id);
    const after = page.blocks[index + 1];
    if (after && TEXT_KINDS.has(after.kind)) focusText(at.i, after.id, 0);
    return true;
  }
  if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && !mod && !event.shiftKey && !event.altKey && range.start === range.end) {
    if (caretOnEdgeLine(at.el, event.key === 'ArrowUp' ? 'first' : 'last')) return moveVertically(at, event.key);
    return false;
  }
  // Backspace at the start and Delete at the end of a cell stay in the cell.
  if ((event.key === 'Backspace' && range.start === 0 && range.end === 0) || (event.key === 'Delete' && range.start === range.end && range.end === at.el.textContent.length)) {
    return true;
  }
  return false;
}

// The table menu: rows, columns, the header row and the table itself, for the cell in use.
const tableMenu = element('div', 'block-menu table-menu');
tableMenu.setAttribute('role', 'menu');
tableMenu.setAttribute('aria-label', 'Table');
new MutationObserver(markFormatting).observe(tableMenu, { attributes: true, attributeFilter: ['hidden'] });
tableMenu.hidden = true;
host.append(tableMenu);
let tableFor = null;

const TABLE_ACTIONS = [
  ['row-above', 'Insert row above'],
  ['row-below', 'Insert row below'],
  ['col-left', 'Insert column left'],
  ['col-right', 'Insert column right'],
  ['header', 'Header row'],
  ['delete-row', 'Delete row'],
  ['delete-col', 'Delete column'],
  ['delete-table', 'Delete table'],
];

function openTableMenu(i, block, place, box) {
  tableFor = { slug: pages[i].slug, blockId: block.id, place };
  tableMenu.replaceChildren(
    ...TABLE_ACTIONS.map(([action, label]) => {
      const item = element('button', `choice${action.startsWith('delete') ? ' is-danger' : ''}`);
      item.type = 'button';
      item.setAttribute('role', action === 'header' ? 'menuitemcheckbox' : 'menuitem');
      if (action === 'header') item.setAttribute('aria-checked', String(block.header !== false));
      item.dataset.action = action;
      item.append(element('span', 'name', label));
      if (action === 'header') item.append(element('kbd', '', block.header !== false ? 'On' : 'Off'));
      return item;
    }),
  );
  formatBar.hidden = true;
  tableMenu.hidden = false;
  placeOver(tableMenu, box, true);
  tableMenu.querySelector('button').focus({ preventScroll: true });
}

/** The table the menu was opened for, as it is now: someone else's change may have redrawn the page since. */
function tableTarget() {
  if (!tableFor) return null;
  const i = pageIndexOf(tableFor.slug);
  const block = i >= 0 ? pages[i].blocks.find((entry) => entry.id === tableFor.blockId) : null;
  return block ? { i, block, place: tableFor.place } : null;
}

function closeTableMenu() {
  tableMenu.hidden = true;
  tableFor = null;
}

tableMenu.addEventListener('click', (event) => {
  const item = event.target.closest('[data-action]');
  const target = tableTarget();
  if (!item || !target) return;
  const { i, block, place } = target;
  closeTableMenu();
  const r = Math.max(0, place.r);
  const c = Math.max(0, place.c);
  const action = item.dataset.action;
  if (action === 'row-above') insertRow(i, block, r, c);
  else if (action === 'row-below') insertRow(i, block, r + 1, c);
  else if (action === 'col-left') insertCol(i, block, c);
  else if (action === 'col-right') insertCol(i, block, c + 1);
  else if (action === 'delete-row') deleteRow(i, block, r);
  else if (action === 'delete-col') deleteCol(i, block, c);
  else if (action === 'delete-table') deleteTable(i, block);
  else if (action === 'header') editTable(i, block, () => (block.header = block.header === false));
});
tableMenu.addEventListener('keydown', (event) => {
  const items = [...tableMenu.querySelectorAll('button')];
  const at = items.indexOf(document.activeElement);
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
  } else if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    const target = tableTarget();
    closeTableMenu();
    if (target) {
      const { block, place, i } = target;
      const row = block.rows[Math.max(0, place.r)];
      const col = block.cols[Math.max(0, place.c)];
      if (row && col) focusText(i, cellKey(block.id, row.id, col.id), 0);
    }
  }
});
tableMenu.addEventListener('focusout', () => {
  setTimeout(() => {
    if (!tableMenu.contains(document.activeElement)) closeTableMenu();
  }, 0);
});

function tableOf(el) {
  const wrap = el.closest('.table-block');
  const i = wrap ? sheetEls.findIndex((sheet) => sheet.contains(wrap)) : -1;
  const block = i >= 0 ? pages[i].blocks.find((b) => b.id === wrap.dataset.block) : null;
  return block ? { i, block, wrap } : null;
}

/** The cell last written in, so the table's buttons act where the person was. */
let lastCell = null;
listen(host, 'focusin', (event) => {
  const el = writableFrom(event.target);
  const at = el ? locate(el) : null;
  if (isCell(at)) lastCell = { blockId: at.block.id, ...cellPlace(at) };
});

listen(
  host,
  'pointerdown',
  (event) => {
    const button = mode === 'reading' && event.target.closest('.table-block [data-table]');
    if (button) event.preventDefault();
  },
  true,
);

listen(host, 'click', (event) => {
  const button = mode === 'reading' && event.target.closest('.table-block [data-table]');
  if (!button) return;
  const found = tableOf(button);
  if (!found) return;
  const { i, block } = found;
  const place = lastCell && lastCell.blockId === block.id ? lastCell : { r: 0, c: 0 };
  if (button.dataset.table === 'add-row') insertRow(i, block, block.rows.length, 0);
  else if (button.dataset.table === 'add-col') insertCol(i, block, block.cols.length);
  else if (button.dataset.table === 'menu') openTableMenu(i, block, place, button.getBoundingClientRect());
});

listen(host, 'contextmenu', (event) => {
  const el = mode === 'reading' ? writableFrom(event.target) : null;
  const at = el ? locate(el) : null;
  if (!isCell(at) || viewOnly) return;
  event.preventDefault();
  openTableMenu(at.i, at.block, cellPlace(at), { left: event.clientX, right: event.clientX, top: event.clientY, bottom: event.clientY, width: 0, height: 0 });
});

// Dragging a grip between two columns trades width between them.
listen(host, 'pointerdown', (event) => {
  const grip = mode === 'reading' && event.target.closest('.col-grip');
  if (!grip || viewOnly || event.button !== 0) return;
  const found = tableOf(grip);
  if (!found) return;
  event.preventDefault();
  event.stopPropagation();
  const { i, block, wrap } = found;
  const k = Number(grip.dataset.grip);
  const inner = wrap.querySelector('.table-inner');
  const width = inner.getBoundingClientRect().width;
  const weights = block.cols.map((col) => Math.max(0.05, Number(col.w) || 1));
  const total = weights.reduce((a, b) => a + b, 0);
  const pair = weights[k] + weights[k + 1];
  const startX = event.clientX;
  const cols = wrap.querySelectorAll('col');
  const minimum = (pair * 48) / width;
  let next = weights.slice();
  // A finger may be starting to scroll the page: it resizes only once it has moved sideways, and a scroll
  // the browser takes over (pointercancel) leaves the columns as they were.
  const finger = event.pointerType === 'touch';
  let resizing = !finger;
  const before = [...cols].map((col) => col.style.width);
  const gripBefore = grip.style.left;
  grip.setPointerCapture(event.pointerId);
  grip.classList.add('is-dragging');
  const move = (e) => {
    if (!resizing && Math.abs(e.clientX - startX) < 8) return;
    resizing = true;
    const shift = ((e.clientX - startX) / width) * total;
    const a = clamp(weights[k] + shift, minimum, pair - minimum);
    next = weights.slice();
    next[k] = a;
    next[k + 1] = pair - a;
    cols[k].style.width = `${(next[k] / total) * 100}%`;
    cols[k + 1].style.width = `${(next[k + 1] / total) * 100}%`;
    let left = 0;
    for (let g = 0; g <= k; g += 1) left += next[g] / total;
    grip.style.left = `${left * 100}%`;
  };
  const up = (e) => {
    grip.removeEventListener('pointermove', move);
    grip.removeEventListener('pointerup', up);
    grip.removeEventListener('pointercancel', up);
    grip.classList.remove('is-dragging');
    if (e.type === 'pointercancel' || !resizing) {
      cols.forEach((col, c) => (col.style.width = before[c]));
      grip.style.left = gripBefore;
      return;
    }
    block.cols.forEach((col, c) => {
      col.w = Math.round(next[c] * 1000) / 1000;
    });
    commit();
    renderPageMarks(i);
  };
  grip.addEventListener('pointermove', move);
  grip.addEventListener('pointerup', up);
  grip.addEventListener('pointercancel', up);
}, true);

// ---- The page menu: link, copy, export, print and delete, for the page being read ----------------

const pageMenuButton = host.querySelector('.page-menu-button');
const pageMenu = element('div', 'block-menu page-menu');
pageMenu.setAttribute('role', 'menu');
pageMenu.setAttribute('aria-label', 'Page');
pageMenu.hidden = true;
const toast = element('p', 'toast');
toast.setAttribute('role', 'status');
toast.hidden = true;
host.append(pageMenu, toast);
let toastTimer = 0;

/** A short note at the foot of the board; with an action (Undo after a delete), it offers it and stays longer. */
function say(message, action = null) {
  toast.replaceChildren(element('span', '', message));
  if (action) {
    const button = element('button', 'toast-action', action.label);
    button.type = 'button';
    button.addEventListener('click', () => {
      toast.hidden = true;
      action.run();
    });
    toast.append(button);
  }
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, action ? MOTION.toastActionMs : MOTION.toastMs);
}

/** Every text a page holds: its title, its blocks and its table cells. */
function pageTexts(page) {
  return [titleOf(page), ...page.blocks.flatMap((block) => blockTextKeys(page, block).map((key) => wordsOf(key)))];
}

const WORDS_PER_MINUTE = 230;

function openPageMenu() {
  const i = focus;
  const reading = mode === 'reading' && i >= 0;
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const words = reading ? wordCount(pageTexts(pages[i])) : 0;
  const actions = reading
    ? [
        ['copy-link', 'Copy link'],
        ...(viewOnly ? [] : [['duplicate', 'Duplicate page']]),
        ['markdown', 'Export as Markdown'],
        ['print', 'Print or save as PDF'],
        ...(viewOnly ? [] : [['delete', 'Delete page…']]),
      ]
    : [
        ...(titleRenames && activeId === ROOT ? [['rename', 'Rename the surface']] : []),
        // Where zoom is not on screen (a phone), the way back to the whole board after moving far away.
        ...(zoomControl && getComputedStyle(zoomControl).display === 'none' ? [['fit', 'Show everything']] : []),
        ['search', 'Search this board'],
        ...(viewOnly ? [] : [['figjam-show', 'Show a FigJam board'], ['figjam-copy', 'Copy a FigJam board here']]),
        ...(fine ? [['keys', 'Keyboard shortcuts']] : []),
      ];
  // On the narrowest header Comments waits in here.
  const commentsHere = host.querySelector('.comments-button');
  if (commentsHere && getComputedStyle(commentsHere).display === 'none') actions.unshift(['comments', commentsHere.getAttribute('aria-label') || 'Comments']);
  const colour = element('button', 'choice colour-row');
  colour.type = 'button';
  colour.setAttribute('role', 'menuitemcheckbox');
  colour.setAttribute('aria-checked', String(vivid));
  colour.dataset.action = 'colour';
  colour.append(element('span', 'name', inCall ? 'Colour, for everyone in the call' : 'Colour'));
  colour.insertAdjacentHTML('beforeend', '<span class="switch-track" aria-hidden="true"><span class="switch-knob"></span></span>');
  const follow = inCall && !reading ? element('button', 'choice colour-row') : null;
  if (follow) {
    follow.type = 'button';
    follow.setAttribute('role', 'menuitemcheckbox');
    follow.setAttribute('aria-checked', String(followSpeaker));
    follow.dataset.action = 'follow';
    follow.append(element('span', 'name', 'Follow the speaker'));
    follow.insertAdjacentHTML('beforeend', '<span class="switch-track" aria-hidden="true"><span class="switch-knob"></span></span>');
  }
  pageMenu.setAttribute('aria-label', reading ? 'Page' : 'Board');
  pageMenu.replaceChildren(
    ...(reading ? [element('p', 'menu-note', `${words} ${words === 1 ? 'word' : 'words'} · ${Math.max(1, Math.round(words / WORDS_PER_MINUTE))} min read`)] : []),
    ...actions.map(([action, label]) => {
      const item = element('button', 'choice');
      item.type = 'button';
      item.setAttribute('role', 'menuitem');
      item.dataset.action = action;
      item.append(element('span', 'name', label));
      return item;
    }),
    element('hr', 'menu-rule'),
    ...(follow ? [follow] : []),
    colour,
  );
  pageMenu.hidden = false;
  pageMenuButton.setAttribute('aria-expanded', 'true');
  placeOver(pageMenu, pageMenuButton.getBoundingClientRect(), true);
  pageMenu.querySelector('button').focus({ preventScroll: true });
}

function closePageMenu() {
  pageMenu.hidden = true;
  pageMenuButton.setAttribute('aria-expanded', 'false');
}

/** Goes back to the board, then does what needs the board in view: copying or deleting a page. */
function onBoard(then) {
  requestBack();
  const wait = () => {
    if (destroyed) return;
    if (mode === 'board' && activeId === ROOT && !nav.length) then();
    else setTimeout(wait, 80);
  };
  setTimeout(wait, 80);
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = element('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportMarkdown(i) {
  const page = pages[i];
  const markdown = pageToMarkdown(
    { title: titleOf(page), meta: metaOf(page), blocks: page.blocks },
    (id) => richOf(textKey(page, id)),
    pageMarks(i).blocks.map((board) => ({ after: board.after, title: board.title })),
  );
  download(fileName(titleOf(page).trim() || UNTITLED, 'md'), markdown, 'text/markdown;charset=utf-8');
}

/** A copy of a page beside it on the board: its words, styles, lists and tables, under a new name. */
function duplicatePage(i) {
  const page = pages[i];
  const id = newId('p');
  const name = `${titleOf(page).trim() || UNTITLED} copy`;
  const copies = page.blocks.map((block) => {
    const copy = JSON.parse(JSON.stringify(block));
    copy.id = newId(block.kind === 'table' ? 't' : 'b');
    if (copy.kind === 'table') {
      copy.rows = (copy.rows || []).map((row) => ({ ...row, id: newId('r') }));
      copy.cols = (copy.cols || []).map((col) => ({ ...col, id: newId('c') }));
    }
    return copy;
  });
  store.group(() => {
    store.insertRich(`${id}/title`, 0, [[name]]);
    if (metaOf(page)) store.insertRich(`${id}/meta`, 0, [[metaOf(page)]]);
    page.blocks.forEach((block, k) => {
      const copy = copies[k];
      if (block.kind === 'table') {
        block.rows.forEach((row, r) =>
          block.cols.forEach((col, c) => {
            const rich = richOf(textKey(page, cellKey(block.id, row.id, col.id)));
            if (rich.length) store.insertRich(`${id}/${cellKey(copy.id, copy.rows[r].id, copy.cols[c].id)}`, 0, rich);
          }),
        );
      } else if (TEXT_KINDS.has(block.kind)) {
        const rich = richOf(textKey(page, block.id));
        if (rich.length) store.insertRich(`${id}/${copy.id}`, 0, rich);
      }
    });
    editPages((next) => {
      const at = next.pages.findIndex((entry) => entry.id === page.slug);
      next.pages.splice(at + 1, 0, { id, title: name, meta: metaOf(page), blocks: copies });
      const from = next.cards[page.slug] || { x: 0, y: 0 };
      next.cards[id] = { x: toThousandths(from.x + CANON * (1 + BOARD.gap)), y: from.y };
      // A copy of the page is a copy of all of it: its pen marks, its stickies and the boards between its paragraphs.
      const marks = next.pageMarks[page.slug];
      if (marks) {
        const blockIds = new Map(page.blocks.map((block, k) => [String(block.id), copies[k].id]));
        const onCopy = (block) => blockIds.get(String(block)) ?? block;
        const again = (mark) => ({ ...JSON.parse(JSON.stringify(mark)), id: newId(prefixOf(mark.id)) });
        const spaceMap = new Map();
        next.pageMarks[id] = {
          ink: marks.ink.map((mark) => ({ ...again(mark), block: onCopy(mark.block) })),
          stickies: marks.stickies.map((mark) => ({ ...again(mark), block: onCopy(mark.block) })),
          blocks: marks.blocks
            .filter((board) => next.spaces[board.space])
            .map((board) => ({ ...again(board), after: onCopy(board.after), space: cloneSpaceFrom({ spaces: next.spaces }, board.space, spaceMap, next.spaces) })),
        };
      }
    });
  });
  const k = pages.findIndex((entry) => entry.slug === id);
  if (k >= 0) select(ROOT, [`card:${k}`]);
  say(`Copied as “${name}”`);
}

pageMenuButton.addEventListener('click', () => {
  if (pageMenu.hidden) openPageMenu();
  else closePageMenu();
});

pageMenu.addEventListener('click', async (event) => {
  const item = event.target.closest('[data-action]');
  if (!item) return;
  const action = item.dataset.action;
  // Colour turns at once and the menu stays, so the change shows with the switch still under the finger.
  if (action === 'colour') {
    chooseColour(!vivid);
    return;
  }
  if (action === 'follow') {
    chooseFollow(!followSpeaker);
    item.setAttribute('aria-checked', String(followSpeaker));
    return;
  }
  const i = focus;
  const page = mode === 'reading' ? pages[i] : null;
  closePageMenu();
  if (action === 'rename') {
    boardTitle.focus();
    getSelection().selectAllChildren(boardTitle);
    return;
  }
  if (action === 'search') {
    openSearch();
    return;
  }
  if (action === 'fit') {
    fitView();
    return;
  }
  if (action === 'comments') {
    host.querySelector('.comments-button')?.click();
    return;
  }
  if (action === 'keys') {
    keysDialog.showModal();
    return;
  }
  if (action === 'figjam-show' || action === 'figjam-copy') {
    askFigJam(action === 'figjam-copy');
    return;
  }
  if (!page) return;
  if (action === 'copy-link') {
    try {
      await navigator.clipboard.writeText(location.href);
      say('Link copied');
    } catch {
      say('Copying is blocked here; the link is in the address bar');
    }
  } else if (action === 'markdown') exportMarkdown(i);
  else if (action === 'print') window.print();
  else if (action === 'duplicate') {
    const slug = page.slug;
    onBoard(() => {
      const k = pages.findIndex((entry) => entry.slug === slug);
      if (k >= 0) duplicatePage(k);
    });
  } else if (action === 'delete') {
    const name = titleOf(page).trim() || 'this untitled page';
    const undoHint = matchMedia('(hover: hover) and (pointer: fine)').matches ? 'Undo (Ctrl+Z)' : 'Undo';
    if (!(await confirmAction({ title: `Delete “${name}”?`, body: `It goes for everyone on this surface. ${undoHint} brings it back.`, confirm: 'Delete page' }))) return;
    const slug = page.slug;
    onBoard(() => {
      const k = pages.findIndex((entry) => entry.slug === slug);
      if (k >= 0) deletePages([k]);
    });
  }
});

pageMenu.addEventListener('keydown', (event) => {
  const items = [...pageMenu.querySelectorAll('button')];
  const at = items.indexOf(document.activeElement);
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
  } else if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    closePageMenu();
    pageMenuButton.focus();
  }
});
pageMenu.addEventListener('focusout', () => {
  setTimeout(() => {
    if (!pageMenu.contains(document.activeElement) && document.activeElement !== pageMenuButton) closePageMenu();
  }, 0);
});
// A press on the board does not move focus (the board keeps it from selecting words), so a menu left open by
// focus alone would stay over the board: any press outside a menu and the button that opened it closes it.
listen(
  document,
  'pointerdown',
  (event) => {
    if (!pageMenu.hidden && !pageMenu.contains(event.target) && !pageMenuButton.contains(event.target)) closePageMenu();
    if (!tableMenu.hidden && !tableMenu.contains(event.target)) closeTableMenu();
  },
  true,
);

// ---- Comments -----------------------------------------------------------------------------------
// Threads live in the app's database: people who may only comment can leave them, and they last without
// live sync. Each screen fetches them again when someone else signals a change, when the window comes
// back into view, and after its own posts. On a board a thread is a pin; on a page it marks its words.

const commentsUrl = surfaceId ? `/api/surfaces/${encodeURIComponent(surfaceId)}/comments` : null;
const commentsButton = host.querySelector('.comments-button');
const commentsCount = commentsButton ? commentsButton.querySelector('.count') : null;
const commentPins = element('div', 'comment-pins');
const commentPanel = element('aside', 'comment-panel');
commentPanel.setAttribute('aria-label', 'Comments');
commentPanel.hidden = true;
const threadCard = element('div', 'thread-card');
threadCard.setAttribute('role', 'dialog');
threadCard.setAttribute('aria-label', 'Comment thread');
threadCard.hidden = true;
host.append(commentPins, commentPanel, threadCard);
const COMMENT_MARK = 'xdocs-comment';
const pinEls = new Map();
// Where each thread on a page sits now: its element and the range of its words.
const placed = new Map();
let threads = [];
let myId = null;
const meId = () => myId;
let showResolved = false;
// The open thread card: a thread by id, or a new comment not posted yet.
let cardFor = null;

const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
function when(iso) {
  const seconds = (Date.now() - new Date(iso).getTime()) / 1000;
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return shortDate.format(new Date(iso));
}
const initial = (name) => (name || '?').trim().charAt(0).toUpperCase() || '?';
const visible = (t) => showResolved || !t.resolved || (cardFor && cardFor.id === t.id);

async function loadThreads() {
  if (!commentsUrl || destroyed) return;
  try {
    const response = await fetch(commentsUrl, { cache: 'no-store' });
    if (!response.ok) return;
    const data = await response.json();
    myId = data.me || myId;
    setThreads(data.threads || []);
  } catch {
    // Offline for a moment: the next signal, focus or post fetches them again.
  }
}

async function postComments(body) {
  if (!commentsUrl) return null;
  try {
    const response = await fetch(commentsUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
      say((data && data.error) || 'That could not be saved. Try again.');
      return null;
    }
    myId = data.me || myId;
    setThreads(data.threads || []);
    store.signalComments();
    return data;
  } catch {
    say('That could not be saved. Check your connection and try again.');
    return null;
  }
}

function setThreads(next) {
  threads = next;
  if (cardFor && cardFor.id && !threads.some((t) => t.id === cardFor.id)) cardFor = null;
  renderComments();
}

function renderComments() {
  if (!commentsButton) return;
  const open = threads.filter((t) => !t.resolved).length;
  commentsCount.textContent = open ? String(open) : '';
  commentsButton.setAttribute('aria-label', open ? `Comments, ${open} open` : 'Comments');
  renderPins();
  renderTextMarks();
  renderPanel();
  renderThreadCard();
}

function renderPins() {
  if (!layout || !doc) return;
  const list = onBoardView() ? threads.filter((t) => t.anchor.kind === 'board' && t.anchor.space === activeId && visible(t)) : [];
  const draft = onBoardView() && cardFor && cardFor.draft && cardFor.draft.kind === 'board' && cardFor.draft.space === activeId ? cardFor.draft : null;
  const { x, y, z } = runtime(activeId).camera;
  const scale = (layout.W / CANON) * z;
  const shown = new Set();
  pinnedItems.clear();
  const place = (key, anchor, make) => {
    let el = pinEls.get(key);
    if (!el) {
      el = make();
      pinEls.set(key, el);
      commentPins.append(el);
    }
    if (anchor.item) pinnedItems.add(anchor.item);
    const at = pinSpot(anchor);
    el.style.transform = `translate(${Math.round(at.x * scale + x)}px, ${Math.round(at.y * scale + y)}px)`;
    shown.add(key);
    return el;
  };
  for (const t of list) {
    const first = t.comments[0];
    const el = place(t.id, t.anchor, () => {
      const pin = element('button', 'comment-pin');
      pin.type = 'button';
      pin.dataset.thread = t.id;
      return pin;
    });
    el.textContent = initial(first && first.author);
    el.dataset.count = t.comments.length > 1 ? String(t.comments.length) : '';
    el.classList.toggle('is-resolved', t.resolved);
    el.classList.toggle('is-open', Boolean(cardFor && cardFor.id === t.id));
    el.style.setProperty('--peer', `var(--${colourFor((first && first.authorId) || t.id)})`);
    el.setAttribute('aria-label', `Comment by ${first ? first.author : 'someone'}: ${first ? first.body.slice(0, 80) : ''}`);
  }
  if (draft) place('draft', draft, () => element('span', 'comment-pin is-draft'));
  for (const [key, el] of pinEls) {
    if (!shown.has(key)) {
      el.remove();
      pinEls.delete(key);
    }
  }
  if (cardFor && !threadCard.hidden) positionThreadCard();
}

/** Where a board pin is now, in canonical units: on its thing, wherever that has gone, or at its spot. */
function pinSpot(anchor) {
  const item = anchor.item && doc.spaces[anchor.space] ? findItem(anchor.space, anchor.item) : null;
  if (!item || item.type === 'link') return anchor;
  const r = itemRect(anchor.space, item);
  const k = CANON / layout.W;
  return { x: (r.x + r.w * anchor.fx) * k, y: (r.y + r.h * anchor.fy) * k };
}

/** Marks the words each page thread sits on, without touching the words themselves. */
function renderTextMarks() {
  placed.clear();
  if (typeof Highlight === 'undefined' || !CSS.highlights) return;
  const ranges = [];
  for (const t of threads) {
    if (t.anchor.kind !== 'text' || !visible(t)) continue;
    const i = pages.findIndex((page) => page.slug === t.anchor.page);
    if (i < 0) continue;
    const texts = [...sheetEls[i].querySelectorAll('[data-text]')].map((el) => ({ key: textKey(pages[i], el.dataset.text), text: el.textContent, el }));
    const found = locateQuote(t.anchor, texts);
    if (!found) continue;
    const el = texts.find((entry) => entry.key === found.key).el;
    const a = pointAt(el, found.start);
    const b = pointAt(el, found.end);
    const range = document.createRange();
    range.setStart(a.node, a.offset);
    range.setEnd(b.node, b.offset);
    ranges.push(range);
    placed.set(t.id, { i, el, start: found.start, end: found.end, range });
  }
  CSS.highlights.set(COMMENT_MARK, new Highlight(...ranges));
}

/** Where a thread is, in words: the page and its quote, or the board. */
function whereOf(anchor) {
  if (anchor.kind === 'text') {
    const page = pages.find((p) => p.slug === anchor.page);
    return page ? `On ${titleOf(page).trim() || UNTITLED}` : 'On a deleted page';
  }
  if (anchor.space === ROOT) return 'On the board';
  const space = doc && doc.spaces[anchor.space];
  return space ? `On the board ${space.title || 'Untitled board'}` : 'On a deleted board';
}

function openThread(id) {
  cardFor = { id };
  renderComments();
}

function startDraft(anchor, box = null) {
  if (!canComment) return;
  cardFor = { draft: anchor, box };
  formatBar.hidden = true;
  renderComments();
  const field = threadCard.querySelector('textarea');
  if (field) field.focus({ preventScroll: true });
}

function closeThreadCard() {
  if (!cardFor) return;
  cardFor = null;
  threadCard.hidden = true;
  renderComments();
}

function commentElement(t, c) {
  const item = element('li', 'thread-comment');
  item.dataset.id = c.id;
  const meta = element('div', 'thread-meta');
  const who = element('span', 'who', c.author);
  who.style.setProperty('--peer', `var(--${colourFor(c.authorId || c.id)})`);
  const time = element('time', '', `${when(c.createdAt)}${c.editedAt ? ', edited' : ''}`);
  time.dateTime = c.createdAt;
  meta.append(who, time);
  item.append(meta, element('p', 'thread-body', c.body));
  const mine = c.authorId && c.authorId === meId();
  const owner = canRename;
  if (canComment && (mine || owner)) {
    const actions = element('div', 'thread-actions');
    if (mine) {
      const edit = element('button', '', 'Edit');
      edit.type = 'button';
      edit.dataset.comment = 'edit';
      edit.dataset.id = c.id;
      actions.append(edit);
    }
    const remove = element('button', '', 'Delete');
    remove.type = 'button';
    remove.dataset.comment = 'delete';
    remove.dataset.id = c.id;
    actions.append(remove);
    item.append(actions);
  }
  return item;
}

function renderThreadCard() {
  if (!cardFor) {
    threadCard.hidden = true;
    return;
  }
  const t = cardFor.id ? threads.find((entry) => entry.id === cardFor.id) : null;
  const anchor = t ? t.anchor : cardFor.draft;
  // Typing in the card is never redrawn away: a reply being written, or a comment being edited, with its caret.
  const sameCard = threadCard.dataset.for === (t ? t.id : 'draft');
  const typing = sameCard && Boolean(document.activeElement?.closest?.('.thread-reply')) && threadCard.contains(document.activeElement);
  const draftText = typing ? document.activeElement.value : '';
  const editField = sameCard ? threadCard.querySelector('.thread-edit:not(.is-saving) textarea') : null;
  const keptEdit = editField && {
    id: editField.closest('.thread-edit').dataset.id,
    value: editField.value,
    start: editField.selectionStart,
    end: editField.selectionEnd,
    focused: document.activeElement === editField,
  };
  const head = element('div', 'thread-head');
  head.append(element('p', 'thread-where', whereOf(anchor)));
  if (t && canComment) {
    const resolve = element('button', 'thread-resolve', t.resolved ? 'Reopen' : 'Resolve');
    resolve.type = 'button';
    resolve.dataset.comment = 'resolve';
    head.append(resolve);
  }
  const close = element('button', 'thread-close');
  close.type = 'button';
  close.dataset.comment = 'close';
  close.setAttribute('aria-label', 'Close');
  close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  head.append(close);
  const parts = [head];
  if (anchor.kind === 'text') parts.push(element('blockquote', 'thread-quote', anchor.quote));
  if (t && anchor.kind === 'text' && !placed.has(t.id) && pages.some((p) => p.slug === anchor.page)) parts.push(element('p', 'thread-gone', 'The words it was left on have changed.'));
  if (t) {
    const list = element('ol', 'thread-comments');
    list.append(...t.comments.map((c) => commentElement(t, c)));
    parts.push(list);
  }
  if (canComment) {
    const form = element('form', 'thread-reply');
    const field = element('textarea');
    field.rows = t ? 1 : 2;
    field.placeholder = t ? 'Reply' : 'Write a comment';
    field.setAttribute('aria-label', t ? 'Reply' : 'Comment');
    field.maxLength = 4000;
    field.value = draftText;
    const send = element('button', 'thread-send', t ? 'Reply' : 'Comment');
    send.type = 'submit';
    const row = element('div', 'thread-row');
    row.append(element('span', 'thread-hint', 'Ctrl+Enter'), send);
    form.append(field, row);
    parts.push(form);
  }
  threadCard.dataset.for = t ? t.id : 'draft';
  threadCard.classList.toggle('is-resolved', Boolean(t && t.resolved));
  threadCard.replaceChildren(...parts);
  threadCard.hidden = false;
  positionThreadCard();
  if (typing) {
    const field = threadCard.querySelector('.thread-reply textarea');
    field.focus({ preventScroll: true });
    field.setSelectionRange(field.value.length, field.value.length);
  }
  const edited = keptEdit && t && t.comments.find((c) => c.id === keptEdit.id);
  const editItem = edited && threadCard.querySelector(`.thread-comment[data-id="${CSS.escape(edited.id)}"]`);
  if (editItem) {
    const field = openCommentEdit(editItem, edited, keptEdit.value);
    if (keptEdit.focused) {
      field.focus({ preventScroll: true });
      field.setSelectionRange(keptEdit.start, keptEdit.end);
    }
  }
}

/** A comment of one's own, open to be edited in place, starting from `value`. Returns its field. */
function openCommentEdit(item, c, value) {
  const form = element('form', 'thread-edit');
  form.dataset.id = c.id;
  const field = element('textarea');
  field.value = value;
  field.rows = 2;
  field.setAttribute('aria-label', 'Edit the comment');
  const row = element('div', 'thread-row');
  const cancel = element('button', '', 'Cancel');
  cancel.type = 'button';
  cancel.addEventListener('click', () => {
    form.remove();
    renderThreadCard();
  });
  const save = element('button', 'thread-send', 'Save');
  save.type = 'submit';
  row.append(cancel, save);
  form.append(field, row);
  form.addEventListener('submit', async (submitEvent) => {
    submitEvent.preventDefault();
    submitEvent.stopPropagation();
    if (!field.value.trim()) return;
    // Saved, the comment shows its new words: the card's next redraw does not open it again.
    form.classList.add('is-saving');
    if (!(await postComments({ action: 'edit', commentId: c.id, body: field.value }))) form.classList.remove('is-saving');
  });
  item.querySelector('.thread-body')?.replaceWith(form);
  item.querySelector('.thread-actions')?.remove();
  return field;
}

function positionThreadCard() {
  if (!cardFor) return;
  const t = cardFor.id ? threads.find((entry) => entry.id === cardFor.id) : null;
  const anchor = t ? t.anchor : cardFor.draft;
  let box = null;
  if (anchor.kind === 'board') {
    const pin = pinEls.get(t ? t.id : 'draft');
    if (pin) box = pin.getBoundingClientRect();
  } else if (t && placed.has(t.id)) {
    box = placed.get(t.id).range.getBoundingClientRect();
  } else if (cardFor.box) box = cardFor.box;
  if (!box || (!box.width && !box.height && !box.top)) box = { left: window.innerWidth - 400, right: window.innerWidth - 40, top: 120, bottom: 120, width: 360, height: 0 };
  placeOver(threadCard, box, true);
}

threadCard.addEventListener('submit', async (event) => {
  event.preventDefault();
  const field = threadCard.querySelector('.thread-reply textarea');
  const body = field.value.trim();
  if (!body || !cardFor) return;
  const button = threadCard.querySelector('.thread-send');
  button.disabled = true;
  if (cardFor.draft) {
    const data = await postComments({ action: 'start', anchor: cardFor.draft, body });
    if (data && data.threadId) {
      field.value = '';
      openThread(data.threadId);
    } else button.disabled = false;
  } else {
    const data = await postComments({ action: 'reply', threadId: cardFor.id, body });
    if (data) {
      const again = threadCard.querySelector('.thread-reply textarea');
      if (again) {
        again.value = '';
        again.focus({ preventScroll: true });
      }
    } else button.disabled = false;
  }
});

threadCard.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    const editing = event.target.closest('.thread-edit');
    if (editing) {
      editing.remove();
      renderThreadCard();
    }
    else closeThreadCard();
  } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && event.target.tagName === 'TEXTAREA') {
    event.preventDefault();
    const form = event.target.closest('form');
    if (form) form.requestSubmit();
  }
});

threadCard.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-comment]');
  if (!button || !cardFor) return;
  const action = button.dataset.comment;
  if (action === 'close') closeThreadCard();
  else if (action === 'resolve') {
    const t = threads.find((entry) => entry.id === cardFor.id);
    if (!t) return;
    const data = await postComments({ action: 'resolve', threadId: t.id, resolved: !t.resolved });
    if (data && !t.resolved && !showResolved) closeThreadCard();
  } else if (action === 'delete') {
    if (!(await confirmAction({ title: 'Delete this comment?', body: 'It goes for everyone who can see it. This cannot be undone.', confirm: 'Delete comment' }))) return;
    await postComments({ action: 'delete', commentId: button.dataset.id });
  } else if (action === 'edit') {
    const t = threads.find((entry) => entry.id === cardFor.id);
    const c = t && t.comments.find((entry) => entry.id === button.dataset.id);
    const item = button.closest('.thread-comment');
    if (!c || !item) return;
    openCommentEdit(item, c, c.body).focus();
  }
});

function renderPanel() {
  if (commentPanel.hidden) return;
  const head = element('div', 'panel-head');
  head.append(element('h2', '', 'Comments'));
  const toggle = element('label', 'panel-toggle');
  const box = element('input');
  box.type = 'checkbox';
  box.checked = showResolved;
  box.dataset.panel = 'resolved';
  toggle.append(box, element('span', '', 'Show resolved'));
  const close = element('button', 'thread-close');
  close.type = 'button';
  close.dataset.panel = 'close';
  close.setAttribute('aria-label', 'Close comments');
  close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  head.append(toggle, close);
  const shown = threads.filter((t) => showResolved || !t.resolved).slice().reverse();
  const list = element('ol', 'panel-list');
  for (const t of shown) {
    const first = t.comments[0];
    const item = element('li');
    const button = element('button', `panel-thread${t.resolved ? ' is-resolved' : ''}${cardFor && cardFor.id === t.id ? ' is-open' : ''}`);
    button.type = 'button';
    button.dataset.thread = t.id;
    button.append(element('span', 'panel-where', whereOf(t.anchor)));
    if (t.anchor.kind === 'text') button.append(element('span', 'panel-quote', t.anchor.quote));
    if (first) {
      const line = element('span', 'panel-first');
      const who = element('span', 'who', first.author);
      who.style.setProperty('--peer', `var(--${colourFor(first.authorId || first.id)})`);
      line.append(who, document.createTextNode(` ${first.body}`));
      button.append(line);
    }
    const replies = t.comments.length - 1;
    button.append(element('span', 'panel-meta', [first ? when(first.createdAt) : '', replies ? `${replies} ${replies === 1 ? 'reply' : 'replies'}` : '', t.resolved ? 'Resolved' : ''].filter(Boolean).join(' · ')));
    item.append(button);
    list.append(item);
  }
  const empty = shown.length
    ? []
    : [
        element(
          'p',
          'panel-empty',
          !canComment
            ? 'No comments yet.'
            : matchMedia('(hover: hover) and (pointer: fine)').matches
              ? 'No comments yet. Select words on a page and choose Comment, or press C on a board and click where it belongs.'
              : 'No comments yet. Select words on a page and choose Comment, or pick Comment in the tools and tap where it belongs.',
        ),
      ];
  commentPanel.replaceChildren(head, ...empty, list);
}

function toggleCommentPanel(open = commentPanel.hidden) {
  commentPanel.hidden = !open;
  if (commentsButton) commentsButton.setAttribute('aria-expanded', String(open));
  root.classList.toggle('is-commenting', open);
  if (open) {
    loadThreads();
    renderPanel();
  }
  // The comments take the right of a wide screen: the tools are fitted again to the room they leave.
  if (layout) {
    toolbar.dataset.signature = '';
    buildToolbar(currentTools());
  }
}

/** Waits for a moment the engine reaches, then acts: a page opened, the board reached. */
function whenReady(condition, then, tries = 150) {
  if (destroyed) return;
  if (condition()) then();
  else if (tries > 0) setTimeout(() => whenReady(condition, then, tries - 1), 60);
}

/** Climbs back to the surface's own board, one level at a time, then acts. */
function toRootThen(then) {
  whenReady(
    () => {
      if (mode === 'board' && activeId === ROOT && !nav.length) return true;
      if (mode === 'reading' || (mode === 'board' && activeId !== ROOT)) requestBack();
      return false;
    },
    then,
  );
}

/** Takes the reader to a thread: opens its page or board and shows its card. */
function goToThread(id) {
  const t = threads.find((entry) => entry.id === id);
  if (!t) return;
  const anchor = t.anchor;
  if (anchor.kind === 'text') {
    const i = pages.findIndex((page) => page.slug === anchor.page);
    const show = () => {
      renderTextMarks();
      const spot = placed.get(id);
      if (spot) spot.el.scrollIntoView({ block: 'center', behavior: reduceMotion.matches ? 'auto' : 'smooth' });
      setTimeout(() => openThread(id), reduceMotion.matches ? 0 : 320);
    };
    if (i < 0 || (mode === 'reading' && focus === i)) {
      if (i < 0) openThread(id);
      else show();
      return;
    }
    toRootThen(() => {
      requestOpenPage(i);
      whenReady(() => mode === 'reading' && focus === i, () => setTimeout(show, 120));
    });
    return;
  }
  const there = () => {
    // To the pin where it is now: on what it was left on, wherever that has been moved.
    const k = layout.W / CANON;
    const spot = pinSpot(anchor);
    flyTo({ x: spot.x * k, y: spot.y * k, w: 1, h: 1 });
    setTimeout(() => openThread(id), reduceMotion.matches ? 0 : 480);
  };
  if (mode === 'board' && activeId === anchor.space) {
    there();
    return;
  }
  if (anchor.space !== ROOT && !(doc && doc.spaces[anchor.space])) {
    openThread(id);
    return;
  }
  toRootThen(() => {
    if (anchor.space !== ROOT) openLocation({ space: anchor.space });
    whenReady(() => mode === 'board' && activeId === anchor.space, () => setTimeout(there, 60));
  });
}

commentPanel.addEventListener('click', (event) => {
  const control = event.target.closest('[data-panel]');
  if (control && control.dataset.panel === 'close') {
    toggleCommentPanel(false);
    if (commentsButton) commentsButton.focus();
    return;
  }
  const item = event.target.closest('[data-thread]');
  if (item) goToThread(item.dataset.thread);
});
commentPanel.addEventListener('change', (event) => {
  if (event.target.dataset.panel !== 'resolved') return;
  showResolved = event.target.checked;
  renderComments();
});
commentPanel.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  event.stopPropagation();
  toggleCommentPanel(false);
  if (commentsButton) commentsButton.focus();
});
if (commentsButton) commentsButton.addEventListener('click', () => toggleCommentPanel());

commentPins.addEventListener('click', (event) => {
  const pin = event.target.closest('[data-thread]');
  if (pin) openThread(pin.dataset.thread);
});
// Clicking on words that carry a comment shows its thread.
listen(host, 'click', (event) => {
  if (mode !== 'reading' || !placed.size || !event.target.closest) return;
  const el = event.target.closest('[data-text]');
  if (!el) return;
  const range = offsetsIn(el);
  if (!range || range.start !== range.end) return;
  for (const [id, spot] of placed) {
    if (spot.el === el && range.start > spot.start && range.start < spot.end) {
      openThread(id);
      return;
    }
  }
});
// A click anywhere else closes the card.
listen(document, 'pointerdown', (event) => {
  if (!cardFor || threadCard.contains(event.target) || commentPins.contains(event.target) || commentPanel.contains(event.target) || formatBar.contains(event.target)) return;
  if (cardFor.draft && threadCard.querySelector('textarea') && threadCard.querySelector('textarea').value.trim()) return;
  closeThreadCard();
}, true);

cleanups.push(store.onComments(loadThreads));
listen(window, 'focus', loadThreads);
listen(document, 'visibilitychange', () => {
  if (document.visibilityState === 'visible') loadThreads();
});
cleanups.push(() => {
  if (typeof CSS !== 'undefined' && CSS.highlights) CSS.highlights.delete(COMMENT_MARK);
});

const unsubscribeTexts = store.onText((key, text, changes) => {
  const cut = key.indexOf('/');
  const i = pages.findIndex((page) => page.slug === key.slice(0, cut));
  if (i < 0) return;
  const id = key.slice(cut + 1);
  const el = textElementOf(i, id);
  if (!el) return;
  // A text someone else's delete took away: its words on this screen are kept a moment, for Restore.
  if (changes === null && !richLength(store.readRich(key))) {
    const words = richFromNode(el);
    if (richLength(words)) droppedWords.set(key, words);
  }
  // Someone else's words land around the caret, never in the middle of a word being composed here.
  if (!(composing && el === document.activeElement)) settle(el, key, changes);
  if (id === 'title') {
    pages[i].title = text;
    setLabel(i);
  }
  if (id === 'meta') {
    pages[i].meta = text;
    setLabel(i);
  }
  afterWriting(i);
  if (!formatBar.hidden) renderFormatBar();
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
  // Boards after the same paragraph stand one under another, in their order.
  const lastAfter = new Map();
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
    const after = lastAfter.get(String(block.after)) || blocksById.get(String(block.after));
    if (after && after.nextElementSibling !== el) after.after(el);
    else if (!after && el.parentElement !== sheet) sheet.append(el);
    if (after) lastAfter.set(String(block.after), el);
    setEditableText(el.querySelector('.board-block-title'), block.title);
    el.querySelector(':scope > .thumb').setAttribute('aria-label', block.title ? `Open the board ${block.title}` : 'Open this board');
    el.classList.toggle('is-selected', isMarkSelected(i, block.id));
  }
  for (const el of sheet.querySelectorAll('.board-block')) {
    if (!marks.blocks.some((b) => b.id === el.dataset.id)) el.remove();
  }
  measurePage(i);
  if (boardBlockActions) syncBoardBlockActions();
  svg.replaceChildren();
  for (const stroke of marks.ink) {
    const anchor = blocksById.get(String(stroke.block));
    if (!anchor) continue;
    if (stroke.kind === 'sticker') continue;
    const points = stroke.points.map(([x, y]) => [anchor.offsetLeft + x, anchor.offsetTop + y]);
    const g = svgElement('g', { class: inkClass(stroke, 'page-ink'), 'data-mark': stroke.id });
    if (isMarkSelected(i, stroke.id)) g.classList.add('is-selected');
    setColour(g, stroke.color, true);
    drawPageMark(g, stroke, points);
    svg.append(g);
  }
  // Stickers on the page: pictures of their own, with a name for whoever cannot see them.
  const stickerMarks = marks.ink.filter((stroke) => stroke.kind === 'sticker');
  for (const el of sheet.querySelectorAll('.page-sticker')) {
    if (!stickerMarks.some((mark) => mark.id === el.dataset.mark)) el.remove();
  }
  const stickerSize = layout.W * PAGE_MARKS.stickerSize;
  for (const mark of stickerMarks) {
    const anchor = blocksById.get(String(mark.block));
    if (!anchor || !mark.points.length) continue;
    let el = sheet.querySelector(`.page-sticker[data-mark="${CSS.escape(mark.id)}"]`);
    if (!el) {
      el = element('div', 'page-ink page-sticker');
      el.dataset.mark = mark.id;
      el.setAttribute('role', 'img');
      sheet.append(el);
    }
    if (el.dataset.kind !== mark.sticker) {
      const sticker = STICKERS[mark.sticker] || STICKERS.plus;
      el.dataset.kind = mark.sticker;
      el.setAttribute('aria-label', sticker.label);
      el.innerHTML = `<svg viewBox="0 0 48 48" aria-hidden="true">${sticker.art}</svg>`;
    }
    const [x, y] = mark.points[0];
    el.style.width = `${stickerSize}px`;
    el.style.height = `${stickerSize}px`;
    el.style.transform = `translate(${anchor.offsetLeft + x}px, ${anchor.offsetTop + y}px) rotate(${mark.tilt || 0}deg)`;
    el.classList.toggle('is-selected', isMarkSelected(i, mark.id));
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
  renderTextMarks();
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
  syncBoardBlockActions();
}

// Words written on a page's note or board name go to the one that is there when the writing ends, found by
// its id, since someone else's change may have redrawn the page in the meantime.
function editPageSticky(i, sticky) {
  const slug = pages[i].slug;
  const el = sheetEls[i].querySelector(`.page-sticky[data-id="${sticky.id}"] .page-sticky-text`);
  editText(el, (text) => {
    const at = pageIndexOf(slug);
    const current = at >= 0 && pageMarks(at).stickies.find((entry) => entry.id === sticky.id);
    if (!current) {
      if (text) say('That note was deleted while you wrote on it.');
      return;
    }
    if (!text) {
      deletePageMark(at, sticky.id);
      return;
    }
    current.text = text;
    commit();
  });
}

function editBlockTitle(i, block) {
  const slug = pages[i].slug;
  const el = sheetEls[i].querySelector(`.board-block[data-id="${block.id}"] .board-block-title`);
  editText(el, (text) => {
    const at = pageIndexOf(slug);
    const current = at >= 0 && pageMarks(at).blocks.find((entry) => entry.id === block.id);
    if (!current) return;
    current.title = text;
    if (doc.spaces[current.space]) doc.spaces[current.space].title = text;
    commit();
  });
}

/**
 * Moves a board between paragraphs one step up or down the page: past the board beside it after the same
 * paragraph, or to the other side of the paragraph next to it. It keeps its words and everything on it.
 */
function moveBoardBlock(i, id, dir) {
  if (viewOnly) return false;
  const marks = pageMarks(i);
  const board = marks.blocks.find((b) => b.id === id);
  const step = board && boardStep(i, board, dir);
  if (!step) return false;
  const rest = marks.blocks.filter((b) => b !== board);
  if (step.past) {
    // Past its neighbour after the same paragraph.
    rest.splice(rest.indexOf(step.past) + (dir > 0 ? 1 : 0), 0, board);
  } else {
    // Over a paragraph: up, to the end of the boards after the one before it; down, to the start of its own.
    const group = rest.filter((b) => String(b.after) === step.to);
    const index = group.length ? rest.indexOf(dir < 0 ? group[group.length - 1] : group[0]) + (dir < 0 ? 1 : 0) : rest.length;
    board.after = step.to;
    rest.splice(index, 0, board);
  }
  marks.blocks = rest;
  renderPageMarks(i);
  commit();
  const el = sheetEls[i].querySelector(`.board-block[data-id="${id}"]`);
  if (el) el.scrollIntoView({ block: 'nearest', behavior: reduceMotion.matches ? 'auto' : 'smooth' });
  return true;
}

/**
 * Where a board between paragraphs goes one step up or down, as the page reads (each paragraph, then the boards
 * after it): past the board beside it ({ past }), or after another paragraph ({ to }). Null at either end.
 */
function boardStep(i, board, dir) {
  const marks = pageMarks(i);
  const order = [];
  for (const el of contentBlocks(i)) {
    // Nothing goes between a page's title and the line under it.
    if (el.dataset.block === 'title' && !marks.blocks.some((b) => b.after === 'title')) continue;
    order.push({ para: el.dataset.block });
    for (const b of marks.blocks) if (String(b.after) === el.dataset.block) order.push({ board: b });
  }
  const at = order.findIndex((entry) => entry.board === board);
  const next = order[at + dir];
  if (at < 0 || !next) return null;
  if (next.board) return { past: next.board };
  if (dir > 0) return { to: next.para };
  const before = order.slice(0, at - 1).reverse().find((entry) => entry.para);
  return before ? { to: before.para } : null;
}

/**
 * Where a board between paragraphs can be dropped: after each paragraph (before the boards already after it),
 * and after each of those boards. y is where the drop line shows, in the sheet. Nothing goes between a page's
 * title and the line under it.
 */
function boardSlots(i, id) {
  const marks = pageMarks(i);
  const sheet = sheetEls[i];
  const slots = [];
  const below = (el) => el.offsetTop + el.offsetHeight;
  for (const el of contentBlocks(i)) {
    const para = el.dataset.block;
    const after = marks.blocks.filter((b) => b.id !== id && String(b.after) === para);
    if (para !== 'title' || after.length) slots.push({ after: para, before: after[0] || null, y: below(el) });
    after.forEach((b, k) => {
      const figure = sheet.querySelector(`.board-block[data-id="${b.id}"]`);
      if (figure) slots.push({ after: para, before: after[k + 1] || null, y: below(figure) });
    });
  }
  return slots;
}

/** A board carried by the mouse: it follows the pointer, and a line shows the nearest place it would land. */
function dragBoardBlock(i, g, event) {
  const sheet = sheetEls[i];
  const figure = sheet.querySelector(`.board-block[data-id="${g.id}"]`);
  if (!figure) return;
  g.slots ||= boardSlots(i, g.id);
  // Where it stands now: let go anywhere over that, it stays, so a click that wobbles moves nothing.
  g.home ||= { top: figure.offsetTop, bottom: figure.offsetTop + figure.offsetHeight };
  figure.classList.add('is-dragging');
  figure.style.transform = `translateY(${Math.round(event.clientY - g.start.y)}px)`;
  const y = sheetPoint(i, event).y;
  const home = y >= g.home.top && y <= g.home.bottom;
  g.slot = home ? null : g.slots.reduce((best, slot) => (!best || Math.abs(slot.y - y) < Math.abs(best.y - y) ? slot : best), null);
  let line = sheet.querySelector(':scope > .board-drop');
  if (!line) {
    line = element('div', 'board-drop');
    line.setAttribute('aria-hidden', 'true');
    sheet.append(line);
  }
  line.hidden = !g.slot;
  if (g.slot) line.style.top = `${Math.round(g.slot.y)}px`;
}

function clearBoardDrag() {
  for (const line of host.querySelectorAll('.sheet > .board-drop')) line.remove();
  for (const figure of host.querySelectorAll('.board-block.is-dragging')) {
    figure.classList.remove('is-dragging');
    figure.style.transform = '';
  }
}

/** Puts a board between paragraphs where it was dropped; one step of undo, none when it lands where it was. */
function placeBoardBlock(i, id, slot) {
  const marks = pageMarks(i);
  const board = marks.blocks.find((b) => b.id === id);
  if (viewOnly || !board || !slot) return false;
  const was = JSON.stringify(marks.blocks.map((b) => [b.id, String(b.after)]));
  const rest = marks.blocks.filter((b) => b !== board);
  const group = rest.filter((b) => String(b.after) === slot.after);
  const index = slot.before ? rest.indexOf(slot.before) : group.length ? rest.indexOf(group[group.length - 1]) + 1 : rest.length;
  board.after = slot.after;
  rest.splice(index, 0, board);
  if (JSON.stringify(rest.map((b) => [b.id, String(b.after)])) === was) return false;
  marks.blocks = rest;
  renderPageMarks(i);
  commit();
  return true;
}

function pickedBoardBlock() {
  if (mode !== 'reading' || viewOnly || !selection || selection.page !== focus || selection.ids.length !== 1) return null;
  return pageMarks(focus).blocks.find((b) => b.id === selection.ids[0]) || null;
}

// A picked board between paragraphs: its actions stand beside it, as a picked block's do, or on a phone in a
// sheet at the foot of the screen.
function syncBoardBlockActions() {
  const board = pickedBoardBlock();
  const figure = board && sheetEls[focus].querySelector(`.board-block[data-id="${board.id}"]`);
  if (!figure) {
    hideBoardBlockActions();
    return;
  }
  if (!boardBlockActions) makeBoardBlockActions();
  const phone = layout.kind === 'phone';
  const keys = preciseKeys();
  const list = element('div', 'actions-list');
  const rows = [
    ['up', 'Move up', 'Alt+↑', !boardStep(focus, board, -1)],
    ['down', 'Move down', 'Alt+↓', !boardStep(focus, board, 1)],
    ['rename', 'Rename', '', false],
    ['delete', 'Delete', 'Del', false],
  ];
  for (const [action, label, hint, off] of rows) {
    const item = element('button', `choice${action === 'delete' ? ' is-danger' : ''}`);
    item.type = 'button';
    item.setAttribute('role', 'menuitem');
    item.dataset.action = action;
    if (off) item.disabled = true;
    item.append(element('span', 'name', label));
    if (keys && hint) item.append(element('kbd', '', hint));
    list.append(item);
  }
  const name = board.title || 'Board';
  let head = element('p', 'actions-head', name);
  if (phone) {
    head = element('div', 'chooser-head');
    const close = element('button', 'chooser-close');
    close.type = 'button';
    close.dataset.action = 'close';
    close.setAttribute('aria-label', 'Close');
    close.innerHTML = CLOSE_MARK;
    head.append(element('span', 'chooser-grip'), element('h2', 'chooser-title', name), close);
  }
  boardBlockActions.replaceChildren(head, list);
  boardBlockActions.classList.toggle('is-sheet', phone);
  boardBlockActions.hidden = false;
  if (phone) chooserBackdrop.hidden = false;
  placeBoardBlockActions(figure);
}

/** Where the board's actions stand: in the page's margin beside it, over its top corner, or at a phone's foot. */
function placeBoardBlockActions(figure) {
  if (layout.kind === 'phone') {
    const view = window.visualViewport;
    const top = view ? view.offsetTop : 0;
    const height = view ? view.height : window.innerHeight;
    const { edge, band } = frameInsets();
    boardBlockActions.style.transform = `translate(${edge}px, ${Math.round(top + height - boardBlockActions.offsetHeight - band)}px)`;
    return;
  }
  const w = boardBlockActions.offsetWidth;
  const sheetBox = sheetEls[focus].getBoundingClientRect();
  const box = figure.getBoundingClientRect();
  if (window.innerWidth - sheetBox.right >= w + 32) {
    placeOver(boardBlockActions, { left: sheetBox.right + 16, right: sheetBox.right + 16 + w, width: w, top: box.top - 6, bottom: box.top - 6, height: 0 }, true);
  } else {
    placeOver(boardBlockActions, { left: box.left, right: box.left + w, width: w, top: box.top, bottom: box.top, height: 0 }, true);
  }
}

function hideBoardBlockActions() {
  if (!boardBlockActions || boardBlockActions.hidden) return;
  const sheet = boardBlockActions.classList.contains('is-sheet');
  boardBlockActions.hidden = true;
  if (sheet && blockActions.hidden && !menu) chooserBackdrop.hidden = true;
}

function makeBoardBlockActions() {
  boardBlockActions = element('div', 'block-menu block-actions');
  boardBlockActions.setAttribute('role', 'menu');
  boardBlockActions.setAttribute('aria-label', 'Board');
  boardBlockActions.hidden = true;
  host.append(boardBlockActions);
  boardBlockActions.addEventListener('pointerdown', (event) => event.preventDefault());
  boardBlockActions.addEventListener('click', (event) => {
    const item = event.target.closest('[data-action]');
    const board = pickedBoardBlock();
    if (!item || item.disabled || !board) return;
    const action = item.dataset.action;
    if (action === 'up' || action === 'down') moveBoardBlock(focus, board.id, action === 'up' ? -1 : 1);
    else if (action === 'close') clearSelection();
    else if (action === 'rename') {
      hideBoardBlockActions();
      editBlockTitle(focus, board);
    } else if (action === 'delete') deleteSelection();
  });
  // A press on the phone's backdrop lets the board go, as it does a picked block.
  chooserBackdrop.addEventListener('pointerdown', () => {
    if (!boardBlockActions.hidden && pickedBoardBlock()) clearSelection();
  });
  // The page scrolls under the actions: they follow the board without being made again, so a press on one is
  // never lost to a scroll in the middle of it.
  listen(window, 'scroll', () => {
    const board = !boardBlockActions.hidden && pickedBoardBlock();
    const figure = board && sheetEls[focus].querySelector(`.board-block[data-id="${board.id}"]`);
    if (figure) placeBoardBlockActions(figure);
  }, { passive: true });
}

/** A board between paragraphs: after the given block, or after the one in the middle of the screen. */
function addBoardBlock(afterId) {
  if (mode !== 'reading') return;
  const i = focus;
  const line = window.scrollY + window.innerHeight * 0.45 - layout.pageTop;
  let anchor = afterId ? sheetEls[i].querySelector(`:scope > [data-block="${CSS.escape(afterId)}"]`) : blockAnchor(i, line);
  if (!anchor) anchor = blockAnchor(i, line);
  if (!afterId && (anchor.tagName === 'H1' || /^H[2-4]$/.test(anchor.tagName) || anchor.classList.contains('meta'))) {
    const blocks = contentBlocks(i);
    anchor = blocks.slice(blocks.indexOf(anchor) + 1).find((el) => !/^H[2-4]$/.test(el.tagName)) || anchor;
  }
  const space = newSpace();
  const block = { id: newId('o'), after: anchor.dataset.block, space, title: '' };
  pageMarks(i).blocks.push(block);
  renderPageMarks(i);
  mount(space, blockHost(i, block.id), 1);
  commit();
  editBlockTitle(i, block);
}

function writeAtEnd(i, event) {
  const page = pages[i];
  const blocks = contentBlocks(i);
  const last = blocks[blocks.length - 1];
  if (!last || event.clientY < last.getBoundingClientRect().bottom) return false;
  event.preventDefault();
  const tail = page.blocks[page.blocks.length - 1];
  if (tail && TEXT_KINDS.has(tail.kind) && !wordsOf(textKey(page, tail.id))) {
    focusText(i, tail.id, 0);
    return true;
  }
  const id = newId('b');
  page.blocks.push({ id, kind: 'p' });
  commit();
  fillSheet(i);
  focusText(i, id, 0);
  return true;
}

function onPagePointerDown(event) {
  // A finger with Select scrolls the page, except on what sits on it: a board in the page opens, a sticky or a mark
  // is picked or moved, as under a mouse.
  const fingerOnMark = event.pointerType === 'touch' && tool === 'select' && !viewOnly && Boolean(event.target.closest('.board-block, .page-sticky, .page-ink'));
  const fingerOpens = event.pointerType === 'touch' && viewOnly && Boolean(event.target.closest('.board-block .thumb'));
  if ((event.pointerType === 'touch' && !fingerDraws(event) && !fingerOnMark && !fingerOpens) || event.button !== 0) return;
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
  if (tool === 'select' && event.pointerType === 'mouse' && !viewOnly) {
    const from = event.target.closest('.sheet > [data-block]');
    textSweep = from && !isHead(from.dataset.block) ? { i, from: from.dataset.block, picking: false } : null;
  }
  if (tool === 'select' && event.target.closest('[contenteditable]:not([contenteditable="false"]), .check')) return;
  // A click on the page below its last words carries on writing there.
  if (tool === 'select' && event.target === sheet && event.pointerType !== 'touch' && writeAtEnd(i, event)) return;
  if (isEditing()) document.activeElement.blur();
  const at = sheetPoint(i, event);
  const block = event.target.closest('.board-block');
  const stickyEl = event.target.closest('.page-sticky');
  const markEl = event.target.closest('.page-ink');
  if (tool === 'select') {
    if (block && event.target.closest('.thumb')) {
      const data = pageMarks(i).blocks.find((b) => b.id === block.dataset.id);
      // A mouse that moves before letting go carries the board to another place on the page instead.
      gesture = { type: 'open-block', data, start: { x: event.clientX, y: event.clientY }, moved: false, carries: event.pointerType === 'mouse' };
    } else if (block && event.pointerType === 'touch') {
      gesture = { type: 'page-pick', id: block.dataset.id, start: { x: event.clientX, y: event.clientY }, moved: false };
    } else if (block) {
      selectPageMark(i, block.dataset.id, { add: event.shiftKey });
      if (event.shiftKey) return;
      gesture = { type: 'board-drag', id: block.dataset.id, start: { x: event.clientX, y: event.clientY }, moved: false };
    } else if (stickyEl) {
      const sticky = pageMarks(i).stickies.find((s) => s.id === stickyEl.dataset.id);
      gesture = { type: 'page-sticky', sticky, start: { x: event.clientX, y: event.clientY }, origin: { dx: sticky.dx, dy: sticky.dy }, shift: event.shiftKey, moved: false };
    } else if (markEl && event.pointerType === 'touch') {
      gesture = { type: 'page-pick', id: markEl.dataset.mark, start: { x: event.clientX, y: event.clientY }, moved: false };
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
  } else if (tool === 'tape' || tool === 'arrow') {
    const anchor = blockAnchor(i, at.y);
    gesture = { type: 'page-line', kind: tool, anchor, a: [at.x, at.y], b: [at.x, at.y], start: { x: event.clientX, y: event.clientY }, moved: false };
  } else if (tool === 'sticker') {
    gesture = { type: 'page-sticker-place', at, start: { x: event.clientX, y: event.clientY }, moved: false };
  } else if (tool === 'eraser') {
    gesture = { type: 'page-erase', ids: new Set(), last: [at.x, at.y], start: { x: event.clientX, y: event.clientY }, moved: false };
    erasePageAlong(i, gesture, at);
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
  if (gesture.type === 'open-block' && gesture.carries && gesture.data) {
    gesture.type = 'board-drag';
    gesture.id = gesture.data.id;
    selectPageMark(i, gesture.id);
  }
  if (gesture.type === 'board-drag') {
    dragBoardBlock(i, gesture, event);
  } else if (gesture.type === 'page-sticky') {
    gesture.sticky.dx = gesture.origin.dx + dx;
    gesture.sticky.dy = gesture.origin.dy + dy;
    renderPageMarks(i);
  } else if (gesture.type === 'page-erase') {
    erasePageAlong(i, gesture, sheetPoint(i, event));
  } else if (gesture.type === 'page-line') {
    const at = sheetPoint(i, event);
    gesture.b = [at.x, at.y];
    const svg = sheetEls[i].querySelector('.page-marks');
    svg.querySelector('.page-line-draft')?.remove();
    const draft = svgElement('g', { class: `${inkClass({ kind: gesture.kind }, 'page-ink')} page-line-draft` });
    setColour(draft, toolColours[gesture.kind], true);
    drawPageMark(draft, { kind: gesture.kind }, [gesture.a, gesture.b]);
    svg.append(draft);
  } else if (gesture.type === 'page-ink') {
    const at = sheetPoint(i, event);
    const last = gesture.points[gesture.points.length - 1];
    if (Math.hypot(at.x - last[0], at.y - last[1]) >= BOARD.inkMinStepPx) gesture.points.push([at.x, at.y]);
    const svg = sheetEls[i].querySelector('.page-marks');
    let draft = svg.querySelector('.page-draft');
    if (!draft) {
      draft = svgElement('path', { class: inkClass({ kind: gesture.kind, size: toolSizes[gesture.kind] }, 'page-draft') });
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
  } else if (g.type === 'board-drag') {
    clearBoardDrag();
    if (g.moved) placeBoardBlock(i, g.id, g.slot);
  } else if (g.type === 'page-pick') {
    if (!g.moved) selectPageMark(i, g.id);
  } else if (g.type === 'page-sticky') {
    if (g.moved) commit();
    else selectPageMark(i, g.sticky.id, { add: g.shift });
  } else if (g.type === 'page-erase') {
    if (g.ids.size) deletePageMarks(i, [...g.ids]);
    else renderPageMarks(i);
  } else if (g.type === 'page-line') {
    sheetEls[i].querySelector('.page-line-draft')?.remove();
    const { anchor } = g;
    const rel = ([x, y]) => [Math.round((x - anchor.offsetLeft) * 10) / 10, Math.round((y - anchor.offsetTop) * 10) / 10];
    if (Math.hypot(g.b[0] - g.a[0], g.b[1] - g.a[1]) >= layout.W * PAGE_MARKS.lineMin) {
      marks.ink.push({ id: newId('k'), kind: g.kind, block: anchor.dataset.block, points: [rel(g.a), rel(g.b)], color: toolColours[g.kind] });
      commit();
    }
    renderPageMarks(i);
  } else if (g.type === 'page-sticker-place') {
    if (!g.moved) {
      const size = layout.W * PAGE_MARKS.stickerSize;
      const anchor = blockAnchor(i, g.at.y);
      const tilt = Math.round((Math.random() * 2 - 1) * BOARD.stickerTilt);
      const corner = [Math.round((g.at.x - size / 2 - anchor.offsetLeft) * 10) / 10, Math.round((g.at.y - size / 2 - anchor.offsetTop) * 10) / 10];
      marks.ink.push({ id: newId('k'), kind: 'sticker', sticker: stickerKind, block: anchor.dataset.block, points: [corner], tilt });
      renderPageMarks(i);
      commit();
    }
  } else if (g.type === 'page-ink') {
    const anchor = g.anchor;
    const points = simplify(g.points, BOARD.inkSimplifyPx).map(([x, y]) => [Math.round((x - anchor.offsetLeft) * 10) / 10, Math.round((y - anchor.offsetTop) * 10) / 10]);
    if (points.length >= 2) marks.ink.push({ id: newId('k'), kind: g.kind, block: anchor.dataset.block, points, color: toolColours[g.kind], ...(toolSizes[g.kind] === 'thick' ? { size: 'thick' } : {}) });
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
  // An open dialog (shortcuts, sharing) takes its own keys, Escape included.
  if (keysDialog.open || document.querySelector('dialog[open]')) return;
  if (menu && menu.mode === 'insert' && !isEditing() && menuKey(event)) return;
  if (blockPick && !isEditing() && pickKey(event)) return;
  if (isEditing()) {
    if (event.key === 'Escape') document.activeElement.blur();
    return;
  }
  const mod = event.ctrlKey || event.metaKey;
  const commentKey = canComment && !mod && /^[vc]$/i.test(event.key) && mode === 'board';
  if (viewOnly && !commentKey && (mod || ['Delete', 'Backspace'].includes(event.key) || event.key.startsWith('Arrow') || /^[a-z]$/i.test(event.key))) {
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
        // Cut takes away only what it copied. Pages are never in a copy, so picked pages stay, unpicked.
        if (selection && selection.page === undefined && selectedCards().length)
          select(selection.space, selection.ids.filter((id) => !id.startsWith('card:')));
        deleteSelection('Cut');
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
  // On a page a letter picks its tool only with Alt, so a letter typed while the words are out of focus does
  // nothing: no board appears, no block is picked. The key's code, since Alt changes the character on a Mac.
  if (event.altKey && !event.ctrlKey && !event.metaKey && mode === 'reading' && /^Key[A-Z]$/.test(event.code)) {
    const entry = currentTools().find((t) => t.key === event.code.slice(3).toLowerCase());
    if (entry) {
      event.preventDefault();
      setTool(entry.tool);
      return;
    }
  }
  if (event.altKey && !mod && (event.key === 'ArrowUp' || event.key === 'ArrowDown') && pickedBoardBlock()) {
    event.preventDefault();
    moveBoardBlock(focus, pickedBoardBlock().id, event.key === 'ArrowUp' ? -1 : 1);
    return;
  }
  if (event.altKey) return;
  const focused = document.activeElement;
  if ((event.key === 'Enter' || event.key === ' ') && focused && focused.matches('.board-card .thumb, .board-block .thumb')) {
    event.preventDefault();
    openFocusedThumb(focused);
    return;
  }
  if (event.key === 'Escape' && cardFor) {
    event.preventDefault();
    closeThreadCard();
    return;
  }
  if (event.key === 'F2' && mode === 'board' && activeId === ROOT && selectedCards().length === 1 && !viewOnly) {
    event.preventDefault();
    renameCard(selectedCards()[0]);
    return;
  }
  if (event.key === 'Escape') {
    if (gesture) return;
    const panelOpen = !commentPanel.hidden;
    if (panelOpen && commentsButton && document.activeElement === commentsButton) toggleCommentPanel(false);
    else if (tool !== 'select') setTool('select');
    else if (selection) clearSelection();
    else if (panelOpen) toggleCommentPanel(false);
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
  if (mode === 'board' && event.shiftKey && event.code === 'KeyG') {
    event.preventDefault();
    toggleGrid();
    return;
  }
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (mode === 'board' && arrows[event.key] && selection && selection.space === activeId) {
    event.preventDefault();
    const step = (event.shiftKey ? BOARD.nudgeBigPx : BOARD.nudgePx) / runtime(activeId).camera.z;
    nudge(arrows[event.key][0] * step, arrows[event.key][1] * step);
    return;
  }
  const letter = event.key.toLowerCase();
  const entry = pageNeedsAlt(letter) ? null : currentTools().find((t) => t.key === letter);
  if (entry) {
    event.preventDefault();
    setTool(entry.tool);
    return;
  }
  if ((event.key === 'Delete' || event.key === 'Backspace') && selection) {
    event.preventDefault();
    removeSelection();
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

// Home is the list of surfaces; the app's own router takes the way there when it is given, a plain link otherwise.
function leaveForHome(event) {
  if (!goHome || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return false;
  event.preventDefault();
  goHome();
  return true;
}

backButton.addEventListener('click', (event) => {
  if (mode === 'reading' || activeId !== ROOT || nav.length) {
    requestBack();
    return;
  }
  if (!leaveForHome(event)) wordmark.click();
});
wordmark.addEventListener('click', leaveForHome);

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
    // A zoom still open with no finger left on the glass lost its end somewhere: settle it before anything new.
    if (zoomGesture && !touch && event.touches.length === 1) {
      endZoomGesture();
      return;
    }
    if (event.touches.length === 2 && drawingPointer !== null) {
      if (gesture && gesture.type === 'group') {
        clearTimeout(gesture.pressTimer);
        if (gesture.moved) undoGroupMove(gesture);
      }
      gesture = null;
      if (mode === 'board') for (const id of ['preview-link', 'preview-ink', 'preview-draw', 'preview-marquee']) clearPreview(id);
      drawingPointer = null;
    }
    if (event.touches.length === 1 && tool !== 'select' && (!viewOnly || (canComment && tool === 'comment'))) {
      touch = null;
      return;
    }
    if (event.touches.length === 1 && fingerEditing) {
      touch = null;
      return;
    }
    if (event.touches.length === 2) {
      touch = { pinch: true, spread: touchSpread(event.touches), center: touchCenter(event.touches), started: false };
    } else if (event.touches.length === 1 && mode === 'board' && viewport.contains(event.target)) {
      // Only a finger on the board itself moves it: the tools, the selection bar and the header keep their own taps.
      const t = event.touches[0];
      const cardEl = activeId === ROOT ? event.target.closest('.card') : null;
      const boardEl = event.target.closest('.board-card');
      touch = {
        pinch: false,
        start: { x: t.clientX, y: t.clientY },
        origin: { ...runtime(activeId).camera },
        card: cardEl ? Number(cardEl.dataset.index) : -1,
        board: boardEl && boardEl.dataset.space === activeId ? findItem(activeId, boardEl.dataset.item) : null,
        item: (() => {
          const node = event.target.closest('[data-item]');
          return node && node.dataset.space === activeId ? findItem(activeId, node.dataset.item) : null;
        })(),
        moved: false,
        pressed: false,
      };
      // Held still for a moment: picked, not opened.
      const held = touch;
      held.pressTimer = setTimeout(() => {
        if (touch !== held || held.moved || held.pressed || viewOnly) return;
        const id = held.card >= 0 ? `card:${held.card}` : held.item ? held.item.id : held.board ? held.board.id : null;
        if (!id) return;
        held.pressed = true;
        select(activeId, id);
        if (navigator.vibrate) navigator.vibrate(12);
      }, 480);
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
        letGoOfSpeaker();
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
      if (fingerEditing) return;
      event.preventDefault();
      const t = event.touches[0];
      const dx = t.clientX - touch.start.x;
      const dy = t.clientY - touch.start.y;
      if (!touch.moved && Math.hypot(dx, dy) < MOTION.dragThresholdPx) return;
      if (!touch.moved) letGoOfSpeaker();
      if (touch.pressed) return;
      touch.moved = true;
      clearTimeout(touch.pressTimer);
      const rt = runtime(activeId);
      rt.camera = { ...rt.camera, x: touch.origin.x + dx, y: touch.origin.y + dy };
      applyCamera(activeId);
    }
  },
  { passive: false },
);

function touchEnded(event) {
  if (!touch) return;
  const t = touch;
  const cancelled = event.type === 'touchcancel';
  if (t.pinch) {
    if (cancelled || event.touches.length < 2) {
      touch = null;
      if (t.started && zoomGesture) endZoomGesture();
    }
    return;
  }
  touch = null;
  clearTimeout(t.pressTimer);
  // A cancel is the browser taking the touch over: the gesture settles, but it was never a tap.
  if (cancelled || t.pressed || t.moved || mode !== 'board') return;
  if (t.card >= 0) requestOpenPage(t.card);
  else if (t.board) requestOpenBoard(t.board);
  else if (t.item && !viewOnly) select(activeId, t.item.id);
  else if (selection) clearSelection();
}

listen(window, 'touchend', touchEnded);
listen(window, 'touchcancel', touchEnded);
// A zoom that loses its window part way (another app, a dialog of the system) settles as if let go,
// so the board never stays caught between a page and itself.
listen(window, 'blur', () => {
  if (touch) {
    clearTimeout(touch.pressTimer);
    touch = null;
  }
  if (zoomGesture) endZoomGesture();
});

function headingY(heading) {
  return layout.pageTop + heading.offsetTop;
}

function buildOutline(i) {
  outline.replaceChildren();
  outlineHeadings = [...sheetEls[i].querySelectorAll(':scope > h2, :scope > h3')].filter((heading) => heading.textContent.trim());
  for (const heading of outlineHeadings) {
    const item = element('button', heading.tagName === 'H3' ? 'is-sub' : '', heading.textContent);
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

// Reading on a phone, the header steps out of the way while the page goes down and comes back the moment it
// goes up, so the words never run under its buttons; it stays while one of its menus is open.
const chromeBar = host.querySelector('.chrome');
let headerScroll = 0;
function headerAway(away) {
  root.classList.toggle('is-header-away', away);
}
listen(window, 'scroll', () => {
  const y = window.scrollY;
  if (mode !== 'reading' || layout.kind !== 'phone' || chromeBar.querySelector('[aria-expanded="true"]') || chromeBar.contains(document.activeElement)) {
    headerAway(false);
    headerScroll = y;
    return;
  }
  if (Math.abs(y - headerScroll) < 8) return;
  headerAway(y > 72 && y > headerScroll);
  headerScroll = y;
}, { passive: true });

function relayout() {
  if (mode !== 'board' && mode !== 'reading') {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(relayout, 200);
    return;
  }
  const was = { vw: layout.vw, vh: layout.vh };
  // Reading, the words that were at the top of the screen before the resize stay there (readingTop).
  // Only a change of width moves things; a phone's address bar coming and going changes the height alone.
  const wider = root.clientWidth !== layout.vw;
  const top = wider && mode === 'reading' && readingTop?.el.isConnected && sheetEls[focus]?.contains(readingTop.el) ? readingTop : null;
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
    if (top) window.scrollBy(0, top.el.getBoundingClientRect().top - top.at);
    updateOutlineSpy();
  } else {
    doc.cards.forEach((_, i) => {
      if (i !== focus) sheetEls[i].style.height = `${layout.clipHeight}px`;
    });
    if (wider) keepPlace(activeId, was, layout.W / before);
    applyCamera(activeId);
  }
  mountChildren(activeId === ROOT || mode === 'reading' ? ROOT : activeId);
  syncInsertButton();
  buildToolbar(currentTools());
}

/**
 * After a resize or a turn of the phone the board shows what it showed, at the size it showed it, around the same
 * middle: the board's units grew or shrank with the page width by `k`, so the zoom goes the other way.
 */
function keepPlace(id, was, k) {
  const rt = runtime(id);
  const { x, y, z } = rt.camera;
  const middle = { x: ((was.vw / 2 - x) / z) * k, y: ((was.vh / 2 - y) / z) * k };
  const next = clamp(z / k, BOARD.minZoom, BOARD.maxZoom);
  rt.camera = { x: layout.vw / 2 - middle.x * next, y: layout.vh / 2 - middle.y * next, z: next };
}

let resizeTimer = 0;
listen(window, 'resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(relayout, 120);
});

/**
 * Reading, the words at the top of the screen and where they stood, noted as the page goes by: by the time a resize
 * is handled the browser has already laid the page out anew, so the place has to be known from before.
 */
function noteReadingTop() {
  readingTopFrame = 0;
  // A scroll the browser makes itself mid-resize (a page grown shorter than the window) is not the reader's.
  if (mode !== 'reading' || focus < 0 || root.clientWidth !== layout.vw || window.innerHeight !== layout.vh) return;
  const el = [...sheetEls[focus].querySelectorAll('[data-text]')].find((node) => node.getBoundingClientRect().bottom > 0);
  readingTop = el ? { el, at: el.getBoundingClientRect().top } : null;
}
listen(window, 'scroll', () => {
  if (!readingTopFrame) readingTopFrame = requestAnimationFrame(noteReadingTop);
}, { passive: true });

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
  applyGrid();
  if (!storeRecords.size) {
    const first = flatten(recordsDoc(initialDoc()));
    if (!viewOnly) store.seed(diff(new Map(), first));
    storeRecords = first;
  }
  syncedRecords = new Map(storeRecords);
  doc = engineDoc(unflatten(storeRecords));
  unsubscribeStore = store.subscribe(onStoreChanges);
  root.classList.toggle('is-view-only', viewOnly);
  root.classList.toggle('can-comment', canComment);
  host.surfaceDoc = () => recordsDoc(doc);
  if (canRename && !viewOnly) {
    titleRenames = true;
    boardTitle.contentEditable = 'plaintext-only';
    boardTitle.spellcheck = false;
    boardTitle.title = 'Type to rename this surface';
  }
  // The surface's name is kept with the surface in the app, where the list renames it too; the board carries a
  // copy for everyone in the room, brought up to date by the first person who can write and opens it.
  if (!viewOnly && title && spaceData(ROOT).title !== title) {
    spaceData(ROOT).title = title;
    commit();
    showTitle();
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
    // A page opened from its own link has the surface's board under it, so Esc and Back land there
    // rather than leaving the surface.
    history.replaceState({ level: 0 }, '', surfaceUrl());
    history.pushState({ level: 1 }, '', navHash(`#/${pages[i].slug}`));
    enterReading();
  } else if (boardMatch && doc.spaces[boardMatch[1]]) {
    history.replaceState({ level: 0 }, '', location.pathname + location.search);
    openLocation({ space: boardMatch[1] });
  } else if (location.hash) {
    history.replaceState({ level: 0 }, '', location.pathname + location.search);
  }
  // The first to open the board in a call gives it their look; everyone else, and anyone later, follows it.
  if (inCall && sharedLook() === null && !viewOnly) chooseColour(vivid);
  else followSharedLook();
  reveal();
  loadThreads();
  boardUp = true;
}

start();

function destroy() {
  destroyed = true;
  cancelAnimationFrame(rafId);
  clearTimeout(syncTimer);
  if (unsubscribeStore) unsubscribeStore();
  cleanups.splice(0).forEach((undo) => undo());
  root.className = classesBefore;
  for (const name of rootVars) root.style.removeProperty(name);
  // The mode outlives the surface: a switch made here holds on the screen that comes next.
  root.classList.toggle('is-vivid', vivid);
  document.body.style.height = '';
  document.body.style.opacity = '';
  host.innerHTML = '';
}

return { destroy };
}
