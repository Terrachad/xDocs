import {
  applyRichEdit,
  asRich,
  attrsForTyping,
  deleteRich,
  formatRich,
  insertRich,
  normalise,
  rangeHas,
  rangeValue,
  richText,
  safeHref,
  sliceRich,
  type Rich,
} from './rich';

const sample: Rich = [['Hello '], ['bold', { bold: true }], [' and '], ['link', { link: 'https://x.test' }], [' end']];

describe('styled words', () => {
  it('joins neighbours with the same styles and drops empty pieces', () => {
    expect(normalise([['a'], [''], ['b'], ['c', { bold: true }], ['d', { bold: true, italic: null }]])).toEqual([['ab'], ['cd', { bold: true }]]);
  });

  it('slices across pieces, styles kept', () => {
    expect(sliceRich(sample, 4, 9)).toEqual([['o '], ['bol', { bold: true }]]);
    expect(richText(sliceRich(sample, 0))).toBe('Hello bold and link end');
  });

  it('inserts and deletes', () => {
    expect(insertRich(sample, 8, 'X', { bold: true })).toEqual([['Hello '], ['boXld', { bold: true }], [' and '], ['link', { link: 'https://x.test' }], [' end']]);
    expect(richText(deleteRich(sample, 5, 5))).toBe('Hello and link end');
    expect(applyRichEdit([['abc']], { index: 1, remove: 1, insert: 'Z', attrs: { italic: true } })).toEqual([['a'], ['Z', { italic: true }], ['c']]);
  });

  it('sets and removes styles over a range', () => {
    const bold = formatRich([['Hello world']], 0, 5, { bold: true });
    expect(bold).toEqual([['Hello', { bold: true }], [' world']]);
    expect(formatRich(bold, 0, 11, { bold: null })).toEqual([['Hello world']]);
  });

  it('types with the styles of the character before, but not past a link or code', () => {
    expect(attrsForTyping(sample, 8)).toEqual({ bold: true });
    expect(attrsForTyping(sample, 10)).toEqual({ bold: true });
    expect(attrsForTyping(sample, 17)).toEqual({ link: 'https://x.test' });
    expect(attrsForTyping(sample, 19)).toEqual({});
    expect(attrsForTyping(sample, 0)).toEqual({});
  });

  it('tells whether a range carries a style', () => {
    expect(rangeHas(sample, 6, 10, 'bold')).toBe(true);
    expect(rangeHas(sample, 5, 10, 'bold')).toBe(false);
    expect(rangeValue(sample, 15, 19, 'link')).toBe('https://x.test');
    expect(rangeValue(sample, 14, 19, 'link')).toBeNull();
  });

  it('reads both stored shapes', () => {
    expect(asRich('plain')).toEqual([['plain']]);
    expect(asRich([['a', { bold: true }], ['b', {}], 4])).toEqual([['a', { bold: true }], ['b']]);
    expect(asRich(undefined)).toEqual([]);
  });

  it('keeps only safe link addresses', () => {
    expect(safeHref('example.com/a')).toBe('https://example.com/a');
    expect(safeHref('https://a.test')).toBe('https://a.test');
    expect(safeHref('javascript:alert(1)')).toBeNull();
    expect(safeHref('mailto:a@b.test')).toBe('mailto:a@b.test');
    expect(safeHref('#/page')).toBe('#/page');
    expect(safeHref('nothing')).toBeNull();
  });
});
