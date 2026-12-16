import { buildPreview } from './preview';

describe('buildPreview', () => {
  it('is empty for an empty surface', () => {
    expect(buildPreview({ cards: {}, spaces: { root: { items: [] } } })).toBeNull();
  });

  it('fits pages and items into a thousand units, sections underneath', () => {
    const preview = buildPreview({
      cards: { a: { x: 0, y: 0 }, b: { x: 1000, y: 0 } },
      spaces: {
        root: {
          items: [
            { type: 'sticky', x: 1800, y: 100, size: 300, color: 'lemon' },
            { type: 'section', x: -40, y: -40, w: 2200, h: 1100, color: 'sky' },
            { type: 'link', x: 0, y: 0 },
          ],
        },
      },
    })!;
    expect(Math.max(preview.w, preview.h)).toBe(1000);
    expect(preview.shapes.map((s) => s.k)).toEqual(['section', 'page', 'page', 'sticky']);
    expect(preview.shapes[0]).toMatchObject({ x: 0, y: 0, c: 'sky' });
    expect(preview.shapes[3]).toMatchObject({ c: 'lemon' });
  });

  it("keeps a shape's own kind, so a diamond is drawn as one", () => {
    const preview = buildPreview({ cards: {}, spaces: { root: { items: [{ type: 'shape', shape: 'diamond', x: 0, y: 0, w: 100, h: 100 }, { type: 'sticky', x: 200, y: 0, size: 100 }] } } })!;
    expect(preview.shapes[0]).toMatchObject({ k: 'shape', s: 'diamond' });
    expect(preview.shapes[1]!.s).toBeUndefined();
  });
});
