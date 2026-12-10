import { isAnchor, locateQuote, textAnchor } from './anchors';

describe('comment anchors', () => {
  it('accept only well-formed places', () => {
    expect(isAnchor(textAnchor('p1', 'p1/b1', 'Some words here', 5, 10))).toBe(true);
    expect(isAnchor({ kind: 'board', space: 'root', x: 10, y: -20 })).toBe(true);
    expect(isAnchor({ ...textAnchor('p1', 'p1/b1', 'Some words', 5, 10), quote: '  ' })).toBe(false);
    expect(isAnchor({ ...textAnchor('p1', 'p1/b1', 'Some words', 5, 10), before: 'x'.repeat(40) })).toBe(false);
    expect(isAnchor({ kind: 'board', space: 'root', x: Infinity, y: 0 })).toBe(false);
    expect(isAnchor({ kind: 'page' })).toBe(false);
    expect(isAnchor(null)).toBe(false);
  });

  it('tell two copies of a short quote apart by the words around them', () => {
    const text = 'The plan is to ship. Then we ship again.';
    const anchor = textAnchor('p1', 'p1/b1', text, text.lastIndexOf('ship'), text.lastIndexOf('ship') + 4);
    // Words written before both copies move them; the right one is still found.
    const now = 'First, a note. ' + text;
    expect(locateQuote(anchor, [{ key: 'p1/b1', text: now }])).toEqual({ key: 'p1/b1', start: now.lastIndexOf('ship'), end: now.lastIndexOf('ship') + 4 });
  });

  it('follow words into another block, and lose them once they are gone', () => {
    const anchor = textAnchor('p1', 'p1/b1', 'Alpha beta gamma', 6, 10);
    // Enter split the block: "beta gamma" now lives in b2.
    expect(locateQuote(anchor, [{ key: 'p1/b1', text: 'Alpha ' }, { key: 'p1/b2', text: 'beta gamma' }])).toEqual({ key: 'p1/b2', start: 0, end: 4 });
    expect(locateQuote(anchor, [{ key: 'p1/b1', text: 'Alpha gamma' }])).toBeNull();
  });
});
