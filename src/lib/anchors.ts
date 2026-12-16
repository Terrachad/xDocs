// Where a comment thread sits: on words of a page, or at a spot on a board.

/**
 * On a page: the text it was left on (its store key), the words quoted, a few words either side of them,
 * and where they started then. The words around tell two copies of the same quote apart.
 */
export type TextAnchor = { kind: 'text'; page: string; text: string; quote: string; before: string; after: string; at: number };
/**
 * On a board: the board and the spot, in the surface's canonical units. Left on a thing, it also names the thing
 * and where on it, as a share of its width and height, and goes where the thing goes; the spot is kept for when
 * the thing is gone.
 */
export type BoardAnchor = { kind: 'board'; space: string; x: number; y: number; item?: string; fx?: number; fy?: number };
export type Anchor = TextAnchor | BoardAnchor;

export const CONTEXT = 24;
const MAX_ID = 200;
const MAX_QUOTE = 1000;
const id = (value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= MAX_ID;
const finite = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 1e7;
const context = (value: unknown) => typeof value === 'string' && value.length <= CONTEXT;

export function isAnchor(value: unknown): value is Anchor {
  if (!value || typeof value !== 'object') return false;
  const a = value as Record<string, unknown>;
  if (a.kind === 'text') {
    return id(a.page) && id(a.text) && typeof a.quote === 'string' && a.quote.trim().length > 0 && a.quote.length <= MAX_QUOTE && context(a.before) && context(a.after) && finite(a.at) && (a.at as number) >= 0;
  }
  if (a.kind === 'board') {
    const share = (value: unknown) => typeof value === 'number' && value >= 0 && value <= 1;
    const on = a.item === undefined ? a.fx === undefined && a.fy === undefined : id(a.item) && share(a.fx) && share(a.fy);
    return id(a.space) && finite(a.x) && finite(a.y) && on;
  }
  return false;
}

/** The anchor with only the fields it is made of, so nothing else sent with it is kept. */
export function cleanAnchor(a: Anchor): Anchor {
  if (a.kind === 'text') return { kind: 'text', page: a.page, text: a.text, quote: a.quote, before: a.before, after: a.after, at: a.at };
  const spot: BoardAnchor = { kind: 'board', space: a.space, x: a.x, y: a.y };
  return a.item === undefined ? spot : { ...spot, item: a.item, fx: a.fx, fy: a.fy };
}

/** The anchor for words selected in a text: the quote and the words around it. */
export function textAnchor(page: string, key: string, text: string, start: number, end: number): TextAnchor {
  return { kind: 'text', page, text: key, quote: text.slice(start, end), before: text.slice(Math.max(0, start - CONTEXT), start), after: text.slice(end, end + CONTEXT), at: start };
}

function sharedEnd(a: string, b: string) {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n += 1;
  return n;
}

function sharedStart(a: string, b: string) {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n += 1;
  return n;
}

/**
 * Finds the quoted words again as the page is now. The text it was left on is searched first, then the
 * page's other texts (Enter and Backspace move words between blocks). Each copy of the quote is scored by
 * how much of the words around it still match, then by how near it is to where it was. Null once the
 * words are gone.
 */
export function locateQuote(anchor: TextAnchor, texts: { key: string; text: string }[]): { key: string; start: number; end: number } | null {
  let best: { key: string; start: number; end: number; score: number; distance: number } | null = null;
  const ordered = [...texts.filter((t) => t.key === anchor.text), ...texts.filter((t) => t.key !== anchor.text)];
  for (const { key, text } of ordered) {
    for (let from = text.indexOf(anchor.quote); from >= 0; from = text.indexOf(anchor.quote, from + 1)) {
      const end = from + anchor.quote.length;
      const score = sharedEnd(text.slice(Math.max(0, from - CONTEXT), from), anchor.before) + sharedStart(text.slice(end, end + CONTEXT), anchor.after) + (key === anchor.text ? 1 : 0);
      const distance = key === anchor.text ? Math.abs(from - anchor.at) : Number.MAX_SAFE_INTEGER;
      if (!best || score > best.score || (score === best.score && distance < best.distance)) best = { key, start: from, end, score, distance };
    }
  }
  return best && { key: best.key, start: best.start, end: best.end };
}
