import { fileName, inlineToMarkdown, pageToMarkdown, wordCount } from './export';
import type { Rich } from './rich';

describe('a page as Markdown', () => {
  it('writes inline styles, spaces kept outside the marks', () => {
    expect(inlineToMarkdown([['Make it '], ['bold ', { bold: true }], ['and ', { italic: true }], ['linked', { link: 'https://a.test' }], [' with '], ['a_b', { code: true }]])).toBe(
      'Make it **bold** *and* [linked](https://a.test) with `a_b`',
    );
    expect(inlineToMarkdown([['1 * 2 [x]']])).toBe('1 \\* 2 \\[x\\]');
  });

  it('writes headings, nested lists, to-dos, quotes, code, dividers, tables and boards', () => {
    const words: Record<string, Rich> = {
      h: [['Plan']],
      b1: [['One']],
      b2: [['Two']],
      n1: [['First']],
      n2: [['Second']],
      t1: [['Ship']],
      q: [['Said']],
      c: [['const a = 1;']],
      'tb:r1:c1': [['Name']],
      'tb:r1:c2': [['Role']],
      'tb:r2:c1': [['Ada']],
      'tb:r2:c2': [['Lead', { bold: true }]],
    };
    const page = {
      title: 'Notes',
      blocks: [
        { id: 'h', kind: 'h', level: 2 },
        { id: 'b1', kind: 'bullet' },
        { id: 'b2', kind: 'bullet', indent: 1 },
        { id: 'n1', kind: 'number' },
        { id: 'n2', kind: 'number' },
        { id: 't1', kind: 'todo', done: true },
        { id: 'q', kind: 'quote' },
        { id: 'c', kind: 'code' },
        { id: 'd', kind: 'divider' },
        { id: 'tb', kind: 'table', header: true, rows: [{ id: 'r1' }, { id: 'r2' }], cols: [{ id: 'c1' }, { id: 'c2' }] },
      ],
    };
    expect(pageToMarkdown(page, (id) => words[id] ?? [], [{ after: 'q', title: 'Sketch' }])).toBe(
      [
        '# Notes',
        '### Plan',
        '- One\n  - Two\n1. First\n2. Second\n- [x] Ship',
        '> Said',
        '[Board: Sketch]',
        '```\nconst a = 1;\n```',
        '---',
        '| Name | Role |\n| --- | --- |\n| Ada | **Lead** |',
      ].join('\n\n') + '\n',
    );
  });

  it('counts words and names files', () => {
    expect(wordCount(['Two words', 'Привіт, світе — it’s 2026'])).toBe(6);
    expect(fileName('Field notes: week 3', 'md')).toBe('Field-notes-week-3.md');
    expect(fileName('', 'md')).toBe('Untitled.md');
  });
});
