import { TEMPLATES } from '@/features/surface/templates';
import { isTemplate, TEMPLATE_NAMES } from './templates';

describe('templates', () => {
  it('know only their own ids', () => {
    expect(isTemplate('notes')).toBe(true);
    expect(isTemplate('constructor')).toBe(false);
    expect(isTemplate(undefined)).toBe(false);
  });

  it('have content for every name the server gives', () => {
    expect(Object.keys(TEMPLATES).sort()).toEqual(Object.keys(TEMPLATE_NAMES).sort());
  });

  // Each board is laid out with stand-ins for the engine's helpers, made the same way (an id with its kind's letter).
  it('lay out boards whose ids are their own, whose connectors join what is there, and whose page marks sit on real blocks', () => {
    type Item = { id: string; type: string; from?: { item?: string; card?: number }; to?: { item?: string; card?: number }; points?: number[][] };
    const W = 760;
    for (const [name, template] of Object.entries(TEMPLATES) as [string, { pages: { slug: string; blocks: unknown[] }[]; board?: (ctx: object) => { cards: unknown[]; items: Item[] } }][]) {
      if (!template.board) continue;
      const spaces: Record<string, Item[]> = {};
      const marks: { slug: string; after: number }[] = [];
      const end = (ref: string | Item | { card: number }) => (typeof ref === 'string' ? { item: `s-${ref}` } : 'card' in ref ? { card: ref.card } : { item: ref.id });
      const ctx = {
        W,
        G: W * 0.16,
        top: W * 0.86,
        card: (col: number) => ({ x: col * W, y: 0 }),
        sticky: (id: string, x: number, y: number, _text: string, _colour: string, scale = 1) => ({ id: `s-${id}`, type: 'sticky', x, y, size: W * 0.4 * scale }),
        section: (id: string) => ({ id: `f-${id}`, type: 'section' }),
        shape: (id: string, x: number, y: number, w: number, h: number) => ({ id: `r-${id}`, type: 'shape', x, y, w, h }),
        text: (id: string) => ({ id: `t-${id}`, type: 'text' }),
        sticker: (id: string) => ({ id: `m-${id}`, type: 'sticker' }),
        tape: (id: string, a: number[], b: number[]) => ({ id: `k-${id}`, type: 'ink', points: [a, b] }),
        pen: (id: string, points: number[][]) => ({ id: `k-${id}`, type: 'ink', points }),
        link: (id: string, from: Item, to: Item) => ({ id: `l-${id}`, type: 'link', from: end(from), to: end(to) }),
        board: (id: string, x: number, y: number, w: number, h: number, _title: string, build?: (inside: object) => Item[]) => {
          spaces[`b-${id}`] = build ? build(ctx) : [];
          return { id: `i-${id}`, type: 'board', x, y, w, h };
        },
        pageBoard: (slug: string, after: number, id: string, _title: string, build?: (inside: object) => Item[]) => {
          spaces[`b-${id}`] = build ? build(ctx) : [];
          marks.push({ slug, after });
        },
        pageNote: (slug: string, block: number) => marks.push({ slug, after: block }),
      };
      const laid = template.board(ctx);
      spaces.root = laid.items;
      for (const [space, items] of Object.entries(spaces)) {
        const ids = items.map((item) => item.id);
        expect(new Set(ids).size, `${name}: ${space} has an id twice`).toBe(ids.length);
        for (const item of items.filter((entry) => entry.type === 'link')) {
          for (const side of [item.from, item.to]) {
            if (side?.item !== undefined) expect(ids, `${name}: ${item.id} reaches nothing`).toContain(side.item);
            else expect(side?.card, `${name}: ${item.id} reaches no card`).toBeLessThan(template.pages.length);
          }
        }
        for (const item of items.filter((entry) => entry.points)) expect(item.points!.flat().every(Number.isFinite), `${name}: ${item.id}`).toBe(true);
      }
      for (const mark of marks) {
        const page = template.pages.find((entry) => entry.slug === mark.slug);
        expect(page, `${name}: no page ${mark.slug}`).toBeDefined();
        expect(mark.after).toBeGreaterThanOrEqual(1);
        expect(mark.after).toBeLessThanOrEqual(page!.blocks.length);
      }
    }
  });
});
