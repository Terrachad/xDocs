import { blocksFromHtml, blocksFromText, inlineMarkdown } from './paste';

describe('pasting onto a page', () => {
  it('reads inline markdown', () => {
    expect(inlineMarkdown('a **b** *c* `d` ~~e~~ [f](example.com)')).toEqual([
      ['a '],
      ['b', { bold: true }],
      [' '],
      ['c', { italic: true }],
      [' '],
      ['d', { code: true }],
      [' '],
      ['e', { strike: true }],
      [' '],
      ['f', { link: 'https://example.com' }],
    ]);
    expect(inlineMarkdown('2 * 3 * 4 and snake_case_name')).toEqual([['2 * 3 * 4 and snake_case_name']]);
  });

  it('turns lines of plain text into blocks', () => {
    const blocks = blocksFromText('# Title\nIntro line\n\n- one\n  - nested\n1. first\n- [x] done\n> said\n---\n```\nconst a = 1;\n```');
    expect(blocks.map((b) => [b.kind, b.level ?? b.indent ?? null])).toEqual([
      ['h', 1],
      ['p', null],
      ['bullet', 0],
      ['bullet', 1],
      ['number', 0],
      ['todo', 0],
      ['quote', null],
      ['divider', null],
      ['code', null],
    ]);
    expect(blocks[5]).toMatchObject({ done: true, rich: [['done']] });
    expect(blocks[8]).toMatchObject({ rich: [['const a = 1;']] });
  });

  it('keeps styles, headings, lists and tables from pasted markup', () => {
    const html =
      '<meta charset="utf-8"><b style="font-weight:normal" id="docs-internal-guid-1"><h2>Plan</h2><p>Make it <strong>bold</strong> and <a href="https://a.test">linked</a>.</p>' +
      '<ul><li>One<ul><li>Two</li></ul></li></ul><ol><li>First</li></ol><table><tr><td>A</td><td><em>B</em></td></tr></table><hr></b>';
    const blocks = blocksFromHtml(html);
    expect(blocks.map((b) => b.kind)).toEqual(['h', 'p', 'bullet', 'bullet', 'number', 'table', 'divider']);
    expect(blocks[1]!.rich).toEqual([['Make it '], ['bold', { bold: true }], [' and '], ['linked', { link: 'https://a.test' }], ['.']]);
    expect(blocks[3]).toMatchObject({ indent: 1, rich: [['Two']] });
    expect(blocks[5]!.rows).toEqual([[[['A']], [['B', { italic: true }]]]]);
  });

  it('reads a markdown table', () => {
    const blocks = blocksFromText('Intro\n| Name | Role |\n| --- | :-: |\n| Ada | **Lead** |\nAfter');
    expect(blocks.map((b) => b.kind)).toEqual(['p', 'table', 'p']);
    expect(blocks[1]!.rows).toEqual([[[['Name']], [['Role']]], [[['Ada']], [['Lead', { bold: true }]]]]);
  });

  it('drops unsafe links and keeps their words', () => {
    expect(blocksFromHtml('<p><a href="javascript:alert(1)">x</a></p>')[0]!.rich).toEqual([['x']]);
  });
});
