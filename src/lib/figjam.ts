// FigJam boards, two ways: a live embed of the board itself, and a copy of its stickies, shapes, text, sections,
// connectors and tape as xDocs' own. The file JSON is Figma's REST shape (GET /v1/files/:key); nothing here
// talks to Figma, so it is tested on its own.

/** A FigJam board's link: www.figma.com/board/<key>/<name>, the file key and its name. */
export function figJamLink(address: string): { key: string; name: string } | null {
  let url: URL;
  try {
    url = new URL(address.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !/^(www\.)?figma\.com$/.test(url.hostname)) return null;
  const [type, key, name = ''] = url.pathname.split('/').filter(Boolean);
  if (type !== 'board' || !key || !/^[\w-]{10,64}$/.test(key)) return null;
  return { key, name: decodeURIComponent(name).replace(/-/g, ' ').trim() };
}

/** Figma's embed of a board: the share link with www turned into embed, and xDocs named as the host. */
export function figJamEmbed(address: string): string | null {
  const link = figJamLink(address);
  if (!link) return null;
  return `https://embed.figma.com/board/${link.key}?embed-host=xdocs&footer=false`;
}

type Paint = { type?: string; visible?: boolean; opacity?: number; color?: { r: number; g: number; b: number; a?: number } };
type Box = { x: number; y: number; width: number; height: number };
type Endpoint = { endpointNodeId?: string; position?: { x: number; y: number } };
export type FigmaNode = {
  id: string;
  type: string;
  name?: string;
  characters?: string;
  fills?: Paint[];
  absoluteBoundingBox?: Box | null;
  shapeType?: string;
  connectorStart?: Endpoint;
  connectorEnd?: Endpoint;
  connectorLineType?: string;
  children?: FigmaNode[];
};

export type FigJamItem =
  | { kind: 'sticky'; id: string; x: number; y: number; w: number; h: number; text: string; colour: string | null }
  | { kind: 'shape'; id: string; x: number; y: number; w: number; h: number; text: string; shape: ShapeKind; colour: string | null }
  | { kind: 'text'; id: string; x: number; y: number; w: number; h: number; text: string }
  | { kind: 'section'; id: string; x: number; y: number; w: number; h: number; title: string; colour: string | null }
  | { kind: 'link'; id: string; from: string; to: string; style: 'elbow' | 'curve' | 'straight'; text: string }
  | { kind: 'tape'; id: string; x: number; y: number; w: number; h: number; colour: string | null };

type ShapeKind = 'rect' | 'rounded' | 'ellipse' | 'diamond' | 'triangle' | 'slant';

/** FigJam's shapes as the nearest of xDocs' own. */
const SHAPES: Record<string, ShapeKind> = {
  SQUARE: 'rect',
  ROUNDED_RECTANGLE: 'rounded',
  ELLIPSE: 'ellipse',
  DIAMOND: 'diamond',
  TRIANGLE_UP: 'triangle',
  TRIANGLE_DOWN: 'triangle',
  PARALLELOGRAM_RIGHT: 'slant',
  PARALLELOGRAM_LEFT: 'slant',
};

const LINES: Record<string, 'elbow' | 'curve' | 'straight'> = { ELBOWED: 'elbow', CURVED: 'curve', STRAIGHT: 'straight' };

/** xDocs' colours (src/features/surface/surface.css), for a FigJam colour to land on the nearest. */
export const PALETTE_HEX: Record<string, string> = {
  lemon: '#ffe14d',
  sand: '#e9c98f',
  tangerine: '#ff8c42',
  coral: '#ff5d73',
  rose: '#ff9ecb',
  lilac: '#b49bff',
  sky: '#4fb3ff',
  ocean: '#2f6bff',
  mint: '#38d996',
  forest: '#1e9e5a',
  slate: '#8d97a8',
};
/** How far, in RGB, a colour may be from one of xDocs' and still be taken as it. */
const NEAR_ENOUGH = 90;

const rgb = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

/** A node's own colour: the nearest of xDocs' colours, its hex where none is near, nothing for white or none. */
export function colourOf(fills: Paint[] | undefined): string | null {
  const paint = (fills || []).find((fill) => fill.type === 'SOLID' && fill.visible !== false && fill.color);
  if (!paint || !paint.color) return null;
  const channels = [paint.color.r, paint.color.g, paint.color.b].map((c) => Math.round(Math.max(0, Math.min(1, c)) * 255));
  if (channels.every((c) => c > 240)) return null;
  let best: string | null = null;
  let distance = Infinity;
  for (const [key, hex] of Object.entries(PALETTE_HEX)) {
    const d = Math.hypot(...rgb(hex).map((c, i) => c - channels[i]!));
    if (d < distance) {
      distance = d;
      best = key;
    }
  }
  if (best && distance <= NEAR_ENOUGH) return best;
  return `#${channels.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

const boxOf = (node: FigmaNode) => {
  const box = node.absoluteBoundingBox;
  return box ? { x: box.x, y: box.y, w: box.width, h: box.height } : null;
};

/**
 * The board's first page as xDocs items, in FigJam's own coordinates. Lines keep only ends that are things on
 * the board; a line left with fewer than two ends is left out.
 */
export function itemsFromFigJam(file: { document?: FigmaNode }): FigJamItem[] {
  const page = (file.document?.children || []).find((node) => node.type === 'CANVAS');
  const items: FigJamItem[] = [];
  const walk = (nodes: FigmaNode[] | undefined) => {
    for (const node of nodes || []) {
      const box = boxOf(node);
      const text = (node.characters || '').trim();
      if (node.type === 'STICKY' && box) items.push({ kind: 'sticky', id: node.id, ...box, text, colour: colourOf(node.fills) });
      else if (node.type === 'SHAPE_WITH_TEXT' && box)
        items.push({ kind: 'shape', id: node.id, ...box, text, shape: SHAPES[node.shapeType || ''] || 'rounded', colour: colourOf(node.fills) });
      else if (node.type === 'TEXT' && box && text) items.push({ kind: 'text', id: node.id, ...box, text });
      else if (node.type === 'SECTION' && box) items.push({ kind: 'section', id: node.id, ...box, title: (node.name || '').trim(), colour: colourOf(node.fills) });
      else if (node.type === 'WASHI_TAPE' && box) items.push({ kind: 'tape', id: node.id, ...box, colour: colourOf(node.fills) });
      else if (node.type === 'CONNECTOR') {
        const from = node.connectorStart?.endpointNodeId;
        const to = node.connectorEnd?.endpointNodeId;
        if (from && to) items.push({ kind: 'link', id: node.id, from, to, style: LINES[node.connectorLineType || ''] || 'straight', text });
      }
      if (node.children && node.type !== 'STICKY' && node.type !== 'SHAPE_WITH_TEXT') walk(node.children);
    }
  };
  walk(page?.children);
  const things = new Set(items.filter((item) => item.kind !== 'link').map((item) => item.id));
  return items.filter((item) => item.kind !== 'link' || (things.has(item.from) && things.has(item.to)));
}
