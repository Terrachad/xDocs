// A surface's miniature for the home screen: the shapes on its own board, small enough to keep in the database.

export type PreviewKind = 'page' | 'sticky' | 'shape' | 'section' | 'board' | 'image' | 'sticker' | 'text';
/** `s` is a shape's own kind (diamond, ellipse…), so its miniature is drawn as it is. */
export type PreviewShape = { k: PreviewKind; x: number; y: number; w: number; h: number; c?: string; s?: string };
export type Preview = { w: number; h: number; shapes: PreviewShape[] };

type Box = { x?: unknown; y?: unknown; w?: unknown; h?: unknown; size?: unknown; type?: unknown; color?: unknown; shape?: unknown };
type DocLike = { cards?: Record<string, { x: number; y: number }>; spaces?: Record<string, { items?: Box[] }> };

/** Canonical sizes (a page card is 760 wide) for items that carry only a position. */
const CARD = { w: 760, h: 988 };
const TEXT = { w: 300, h: 60 };
const KINDS = new Set<PreviewKind>(['sticky', 'shape', 'section', 'board', 'image', 'sticker', 'text']);
const MAX_SHAPES = 160;
const SCALE_TO = 1000;

const num = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);

export function buildPreview(doc: DocLike): Preview | null {
  const shapes: PreviewShape[] = [];
  for (const card of Object.values(doc.cards ?? {})) shapes.push({ k: 'page', x: card.x, y: card.y, ...CARD });
  for (const item of doc.spaces?.root?.items ?? []) {
    const kind = item.type as PreviewKind;
    if (!KINDS.has(kind)) continue;
    const size = num(item.size, 0);
    const w = num(item.w, size || TEXT.w);
    const h = num(item.h, size || TEXT.h);
    const own = kind === 'shape' && typeof item.shape === 'string' && item.shape.length <= 12 ? { s: item.shape } : {};
    shapes.push({ k: kind, x: num(item.x, 0), y: num(item.y, 0), w, h, ...(typeof item.color === 'string' ? { c: item.color } : {}), ...own });
  }
  if (!shapes.length) return null;
  const minX = Math.min(...shapes.map((s) => s.x));
  const minY = Math.min(...shapes.map((s) => s.y));
  const maxX = Math.max(...shapes.map((s) => s.x + s.w));
  const maxY = Math.max(...shapes.map((s) => s.y + s.h));
  const k = SCALE_TO / Math.max(maxX - minX, maxY - minY, 1);
  const r = (v: number) => Math.round(v * k);
  // Sections first, so what sits on them is drawn on top.
  const ordered = [...shapes.filter((s) => s.k === 'section'), ...shapes.filter((s) => s.k !== 'section')].slice(0, MAX_SHAPES);
  return {
    w: r(maxX - minX),
    h: r(maxY - minY),
    shapes: ordered.map((s) => ({ ...s, x: r(s.x - minX), y: r(s.y - minY), w: Math.max(1, r(s.w)), h: Math.max(1, r(s.h)) })),
  };
}
