// Words with inline styles, in the shape the shared texts keep them: a run of segments, each a piece of
// text with the styles it carries. These helpers never change their input.

export type Attrs = { [style: string]: string | number | boolean | null };
export type Segment = [text: string] | [text: string, attrs: Attrs];
export type Rich = Segment[];

/** Inline styles a page knows. A link carries its address; a highlight carries a palette colour. */
export const STYLES = ['bold', 'italic', 'underline', 'strike', 'code', 'link', 'highlight'] as const;
export type Style = (typeof STYLES)[number];

const attrsOf = (segment: Segment): Attrs => segment[1] ?? {};

const cleanAttrs = (attrs: Attrs | undefined): Attrs | undefined => {
  if (!attrs) return undefined;
  const kept = Object.entries(attrs).filter(([, value]) => value !== null && value !== false && value !== undefined && value !== '');
  return kept.length ? Object.fromEntries(kept) : undefined;
};

const sameAttrs = (a: Attrs | undefined, b: Attrs | undefined) => {
  const x = cleanAttrs(a) ?? {};
  const y = cleanAttrs(b) ?? {};
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((key) => x[key] === y[key]);
};

const segment = (text: string, attrs?: Attrs): Segment => {
  const clean = cleanAttrs(attrs);
  return clean ? [text, clean] : [text];
};

/** Joins neighbours with the same styles and drops empty pieces, so equal texts compare equal. */
export function normalise(rich: Rich): Rich {
  const out: Rich = [];
  for (const piece of rich) {
    if (!piece[0]) continue;
    const last = out[out.length - 1];
    if (last && sameAttrs(attrsOf(last), attrsOf(piece))) out[out.length - 1] = segment(last[0] + piece[0], attrsOf(last));
    else out.push(segment(piece[0], attrsOf(piece)));
  }
  return out;
}

export const fromPlain = (text: string): Rich => (text ? [[text]] : []);
export const richText = (rich: Rich) => rich.map((piece) => piece[0]).join('');
export const richLength = (rich: Rich) => rich.reduce((sum, piece) => sum + piece[0].length, 0);
export const sameRich = (a: Rich, b: Rich) => JSON.stringify(normalise(a)) === JSON.stringify(normalise(b));

/** The part between two offsets, styles kept. */
export function sliceRich(rich: Rich, start: number, end = Infinity): Rich {
  const out: Rich = [];
  let at = 0;
  for (const piece of rich) {
    const from = Math.max(start, at);
    const to = Math.min(end, at + piece[0].length);
    if (to > from) out.push(segment(piece[0].slice(from - at, to - at), attrsOf(piece)));
    at += piece[0].length;
  }
  return normalise(out);
}

export function concatRich(...parts: Rich[]): Rich {
  return normalise(parts.flat());
}

export function insertRich(rich: Rich, index: number, text: string, attrs?: Attrs): Rich {
  return concatRich(sliceRich(rich, 0, index), [segment(text, attrs)], sliceRich(rich, index));
}

export function deleteRich(rich: Rich, index: number, length: number): Rich {
  return concatRich(sliceRich(rich, 0, index), sliceRich(rich, index + length));
}

/** Sets styles over a range; a style set to null comes off. */
export function formatRich(rich: Rich, index: number, length: number, patch: Attrs): Rich {
  const middle = sliceRich(rich, index, index + length).map((piece) => segment(piece[0], { ...attrsOf(piece), ...patch }));
  return concatRich(sliceRich(rich, 0, index), middle, sliceRich(rich, index + length));
}

/** The styles of the character at an offset (the one after it). */
export function attrsAtChar(rich: Rich, index: number): Attrs {
  let at = 0;
  for (const piece of rich) {
    if (index < at + piece[0].length) return { ...attrsOf(piece) };
    at += piece[0].length;
  }
  return {};
}

/**
 * The styles new text typed at an offset takes: those of the character before it. A link and inline
 * code stop at their end, so typing on after them writes plain words.
 */
export function attrsForTyping(rich: Rich, index: number): Attrs {
  if (index <= 0) {
    const first = attrsAtChar(rich, 0);
    delete first.link;
    delete first.code;
    return first;
  }
  const before = attrsAtChar(rich, index - 1);
  const after = index < richLength(rich) ? attrsAtChar(rich, index) : {};
  for (const style of ['link', 'code'] as const) if (before[style] !== after[style]) delete before[style];
  return before;
}

/** Whether every character in the range carries the style (an empty range asks about typing there). */
export function rangeHas(rich: Rich, start: number, end: number, style: string): boolean {
  if (end <= start) return Boolean(attrsForTyping(rich, start)[style]);
  return sliceRich(rich, start, end).every((piece) => Boolean(attrsOf(piece)[style]));
}

/** The value a style has over the whole range, or null where it differs or is missing. */
export function rangeValue(rich: Rich, start: number, end: number, style: string): Attrs[string] {
  const pieces = sliceRich(rich, start, Math.max(end, start + 1));
  const values = new Set(pieces.map((piece) => attrsOf(piece)[style] ?? null));
  return values.size === 1 ? [...values][0]! : null;
}

/** Reads stored words in either shape: plain text from before styles existed, or segments. */
export function asRich(value: unknown): Rich {
  if (typeof value === 'string') return fromPlain(value);
  if (!Array.isArray(value)) return [];
  return normalise(
    value
      .filter((piece): piece is Segment => Array.isArray(piece) && typeof piece[0] === 'string')
      .map((piece) => segment(piece[0], piece[1] && typeof piece[1] === 'object' ? (piece[1] as Attrs) : undefined)),
  );
}

/** One edit to styled words: the text edit plus the styles of what went in. */
export type RichEdit = { index: number; remove: number; insert: string; attrs?: Attrs };

export function applyRichEdit(rich: Rich, edit: RichEdit): Rich {
  return insertRich(deleteRich(rich, edit.index, edit.remove), edit.index, edit.insert, edit.attrs);
}

/** Only addresses that open somewhere safe become links. A bare domain gets https. */
export function safeHref(input: string): string | null {
  const value = input.trim();
  if (!value) return null;
  if (/^(https?:|mailto:|tel:)/i.test(value)) return value;
  if (/^#|^\//.test(value)) return value;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return null;
  if (/^[^\s/]+\.[^\s]{2,}/.test(value)) return `https://${value}`;
  return null;
}
