import { colourOf, figJamEmbed, figJamLink, itemsFromFigJam, type FigmaNode } from './figjam';

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const solid = (r: number, g: number, b: number) => [{ type: 'SOLID', color: { r, g, b, a: 1 } }];

describe('a FigJam link', () => {
  it('gives the board key and its name', () => {
    expect(figJamLink('https://www.figma.com/board/BAZsTPbh6W1r66Bdo/Example-FigJam-board?node-id=0-1')).toEqual({ key: 'BAZsTPbh6W1r66Bdo', name: 'Example FigJam board' });
    expect(figJamLink('https://figma.com/board/BAZsTPbh6W1r66Bdo')).toEqual({ key: 'BAZsTPbh6W1r66Bdo', name: '' });
  });

  it('is only a board on figma.com over https', () => {
    expect(figJamLink('https://www.figma.com/design/BAZsTPbh6W1r66Bdo/A-design')).toBeNull();
    expect(figJamLink('http://www.figma.com/board/BAZsTPbh6W1r66Bdo/x')).toBeNull();
    expect(figJamLink('https://figma.com.evil.example/board/BAZsTPbh6W1r66Bdo/x')).toBeNull();
    expect(figJamLink('not a link')).toBeNull();
  });

  it('embeds as Figma says: www becomes embed, with xDocs as the host', () => {
    expect(figJamEmbed('https://www.figma.com/board/BAZsTPbh6W1r66Bdo/Example')).toBe('https://embed.figma.com/board/BAZsTPbh6W1r66Bdo?embed-host=xdocs&footer=false');
    expect(figJamEmbed('https://example.com/board/BAZsTPbh6W1r66Bdo')).toBeNull();
  });
});

describe('a FigJam colour', () => {
  it('lands on the nearest of xDocs own, keeps its hex when none is near, and white is no colour', () => {
    expect(colourOf(solid(1, 0.85, 0.3))).toBe('lemon');
    expect(colourOf(solid(0.2, 0.42, 1))).toBe('ocean');
    expect(colourOf(solid(0.5, 0.1, 0.1))).toBe('#801a1a');
    expect(colourOf(solid(1, 1, 1))).toBeNull();
    expect(colourOf(undefined)).toBeNull();
  });
});

describe('a FigJam board as xDocs items', () => {
  const file = (children: FigmaNode[]) => ({ document: { id: '0:0', type: 'DOCUMENT', children: [{ id: '0:1', type: 'CANVAS', children }] } });

  it('copies stickies, shapes, text, sections, tape and the lines between them', () => {
    const items = itemsFromFigJam(
      file([
        {
          id: '1:1',
          type: 'SECTION',
          name: 'Ideas',
          absoluteBoundingBox: box(0, 0, 800, 500),
          fills: solid(0.22, 0.85, 0.59),
          children: [
            { id: '1:2', type: 'STICKY', characters: 'Faster start', absoluteBoundingBox: box(40, 60, 240, 240), fills: solid(1, 0.88, 0.3) },
            { id: '1:3', type: 'SHAPE_WITH_TEXT', shapeType: 'DIAMOND', characters: 'Decide', absoluteBoundingBox: box(400, 60, 200, 200), fills: solid(0.31, 0.7, 1) },
          ],
        },
        { id: '1:4', type: 'TEXT', characters: 'Notes', absoluteBoundingBox: box(0, 560, 120, 30) },
        { id: '1:5', type: 'CONNECTOR', connectorStart: { endpointNodeId: '1:2' }, connectorEnd: { endpointNodeId: '1:3' }, connectorLineType: 'ELBOWED', characters: 'then' },
        { id: '1:6', type: 'CONNECTOR', connectorStart: { endpointNodeId: '1:2' }, connectorEnd: { position: { x: 5, y: 5 } } },
        { id: '1:7', type: 'WASHI_TAPE', absoluteBoundingBox: box(300, 600, 300, 40), fills: solid(1, 0.37, 0.45) },
      ]),
    );
    expect(items).toEqual([
      { kind: 'section', id: '1:1', x: 0, y: 0, w: 800, h: 500, title: 'Ideas', colour: 'mint' },
      { kind: 'sticky', id: '1:2', x: 40, y: 60, w: 240, h: 240, text: 'Faster start', colour: 'lemon' },
      { kind: 'shape', id: '1:3', x: 400, y: 60, w: 200, h: 200, text: 'Decide', shape: 'diamond', colour: 'sky' },
      { kind: 'text', id: '1:4', x: 0, y: 560, w: 120, h: 30, text: 'Notes' },
      { kind: 'link', id: '1:5', from: '1:2', to: '1:3', style: 'elbow', text: 'then' },
      { kind: 'tape', id: '1:7', x: 300, y: 600, w: 300, h: 40, colour: 'coral' },
    ]);
  });

  it('is empty for a file with no page', () => {
    expect(itemsFromFigJam({})).toEqual([]);
  });
});
