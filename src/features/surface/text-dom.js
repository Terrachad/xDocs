// Styled words on screen: drawing them into an element, and finding offsets in it. The stored words
// are the truth; an element is only ever a drawing of them.

import { normalise, safeHref } from './rich';

// Outermost first. A link wraps its whole run, so one address is one element.
const WRAPS = [
  ['highlight', 'mark'],
  ['code', 'code'],
  ['bold', 'strong'],
  ['italic', 'em'],
  ['underline', 'u'],
  ['strike', 's'],
];
const TAG_STYLES = { STRONG: 'bold', B: 'bold', EM: 'italic', I: 'italic', U: 'underline', S: 'strike', DEL: 'strike', STRIKE: 'strike', CODE: 'code' };

function wrapPiece(text, attrs) {
  let node = document.createTextNode(text);
  for (let k = WRAPS.length - 1; k >= 0; k -= 1) {
    const [style, tag] = WRAPS[k];
    if (!attrs[style]) continue;
    const wrap = document.createElement(tag);
    if (style === 'highlight') wrap.dataset.c = String(attrs.highlight);
    wrap.append(node);
    node = wrap;
  }
  return node;
}

function linkElement(href) {
  const a = document.createElement('a');
  const safe = safeHref(String(href));
  if (safe) a.href = safe;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

/** The nodes for styled words, in a fragment. */
export function richNodes(rich) {
  const fragment = document.createDocumentFragment();
  let link = null;
  let linkHref = null;
  for (const [text, attrs = {}] of normalise(rich)) {
    const node = wrapPiece(text, attrs);
    if (attrs.link) {
      if (!link || linkHref !== attrs.link) {
        link = linkElement(attrs.link);
        linkHref = attrs.link;
        fragment.append(link);
      }
      link.append(node);
    } else {
      link = null;
      linkHref = null;
      fragment.append(node);
    }
  }
  // A text ending in a new line shows that last, empty line only with a break after it; the break holds no text.
  const last = normalise(rich).at(-1);
  if (last && last[0].endsWith('\n')) fragment.append(document.createElement('br'));
  return fragment;
}

export function renderRich(el, rich) {
  el.replaceChildren(richNodes(rich));
}

/** Whether an element already shows exactly these words in exactly these styles. */
export function showsRich(el, rich) {
  const probe = document.createElement(el.tagName);
  probe.append(richNodes(rich));
  return probe.innerHTML === el.innerHTML;
}

/** Styled words read from markup: pasted HTML, or an element on screen. */
export function richFromNode(root) {
  const out = [];
  const walk = (node, attrs) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.data) out.push(Object.keys(attrs).length ? [node.data, attrs] : [node.data]);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.tagName === 'BR') {
      out.push(['\n']);
      return;
    }
    const next = { ...attrs };
    const style = TAG_STYLES[node.tagName];
    if (style) next[style] = true;
    if (node.tagName === 'A' && node.getAttribute('href')) next.link = safeHref(node.getAttribute('href')) || undefined;
    if (node.tagName === 'MARK') next.highlight = node.dataset.c || 'lemon';
    const css = node.style;
    if (css) {
      // Google Docs wraps a whole paste in <b style="font-weight:normal">.
      if (/^(bold|[6-9]00)$/.test(css.fontWeight)) next.bold = true;
      else if (/^(normal|[1-4]00)$/.test(css.fontWeight)) delete next.bold;
      if (css.fontStyle === 'italic') next.italic = true;
      else if (css.fontStyle === 'normal') delete next.italic;
      if (/underline/.test(css.textDecorationLine || css.textDecoration)) next.underline = true;
      if (/line-through/.test(css.textDecorationLine || css.textDecoration)) next.strike = true;
    }
    for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
    for (const child of node.childNodes) walk(child, next);
  };
  for (const child of root.childNodes) walk(child, {});
  return normalise(out);
}

/** Where the selection starts and ends inside an element, counted in characters. */
export function offsetsIn(el) {
  const selected = window.getSelection();
  if (!selected || !selected.rangeCount) return null;
  const range = selected.getRangeAt(0);
  if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) return null;
  const measure = (container, offset) => {
    const before = document.createRange();
    before.selectNodeContents(el);
    before.setEnd(container, offset);
    return before.toString().length;
  };
  const start = measure(range.startContainer, range.startOffset);
  const end = measure(range.endContainer, range.endOffset);
  return { start: Math.min(start, end), end: Math.max(start, end), collapsed: range.collapsed };
}

/** The text node and offset in it for a character offset in an element. */
export function pointAt(el, offset) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let left = Math.max(0, offset);
  let last = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (left <= node.length) return { node, offset: left };
    left -= node.length;
    last = node;
  }
  return last ? { node: last, offset: last.length } : { node: el, offset: 0 };
}

export function selectIn(el, start, end = start) {
  const a = pointAt(el, start);
  const b = pointAt(el, end);
  const range = document.createRange();
  range.setStart(a.node, a.offset);
  range.setEnd(b.node, b.offset);
  const selected = window.getSelection();
  selected.removeAllRanges();
  selected.addRange(range);
}

/** The box of one character, or of the element when it is empty. */
function charRect(el, offset) {
  const a = pointAt(el, offset);
  const b = pointAt(el, offset + 1);
  if (a.node === el) return el.getBoundingClientRect();
  const range = document.createRange();
  range.setStart(a.node, a.offset);
  range.setEnd(b.node, b.offset);
  const rects = range.getClientRects();
  return rects.length ? rects[0] : el.getBoundingClientRect();
}

export function caretRect() {
  const selected = window.getSelection();
  if (!selected || !selected.rangeCount) return null;
  const range = selected.getRangeAt(0);
  const rects = range.getClientRects();
  if (rects.length) return range.collapsed ? rects[0] : range.getBoundingClientRect();
  const node = range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer : range.startContainer.parentElement;
  return node ? node.getBoundingClientRect() : null;
}

/** Whether the caret sits on the first (or last) line of the element, so an arrow key leaves it. */
export function caretOnEdgeLine(el, edge) {
  const caret = caretRect();
  const length = el.textContent.length;
  if (!caret || !length) return true;
  const line = edge === 'first' ? charRect(el, 0) : charRect(el, Math.max(0, length - 1));
  const tolerance = Math.max(2, line.height / 2);
  return edge === 'first' ? caret.top <= line.top + tolerance : caret.bottom >= line.bottom - tolerance;
}

/** The character offset in an element nearest a point on screen. */
export function offsetAtPoint(el, x, y) {
  let node = null;
  let offset = 0;
  if (document.caretPositionFromPoint) {
    const position = document.caretPositionFromPoint(x, y);
    if (position) ({ offsetNode: node, offset } = position);
  } else if (document.caretRangeFromPoint) {
    const range = document.caretRangeFromPoint(x, y);
    if (range) ({ startContainer: node, startOffset: offset } = range);
  }
  if (!node || !el.contains(node)) {
    const box = el.getBoundingClientRect();
    return x < box.left + box.width / 2 ? 0 : el.textContent.length;
  }
  const before = document.createRange();
  before.selectNodeContents(el);
  before.setEnd(node, offset);
  return before.toString().length;
}
