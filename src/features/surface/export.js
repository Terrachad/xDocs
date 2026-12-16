// A page written out as Markdown: its title, blocks and tables, with the inline styles Markdown has.
// Underline and highlight have no Markdown of their own; their words come through plain.

const escapeText = (text) => text.replace(/([\\`*_~[\]|<>])/g, '\\$1');

/** Styled words as inline Markdown. */
export function inlineToMarkdown(rich) {
  return rich
    .map(([text, attrs = {}]) => {
      if (!text) return '';
      if (attrs.code) {
        const fence = text.includes('`') ? '``' : '`';
        return `${fence}${text}${fence}`;
      }
      // Markdown marks cannot open or close on a space, so the spaces stay outside them.
      const lead = text.match(/^\s*/)[0];
      const tail = text.slice(lead.length).match(/\s*$/)[0];
      let body = escapeText(text.slice(lead.length, text.length - tail.length));
      if (!body) return text;
      if (attrs.strike) body = `~~${body}~~`;
      if (attrs.italic) body = `*${body}*`;
      if (attrs.bold) body = `**${body}**`;
      if (attrs.link) body = `[${body}](${String(attrs.link).replace(/\)/g, '%29')})`;
      return `${lead}${body}${tail}`;
    })
    .join('')
    .replace(/\n/g, '  \n');
}

const cellMarkdown = (rich) => inlineToMarkdown(rich).replace(/ {2}\n/g, '<br>').replace(/\|/g, '\\|') || ' ';

/**
 * @param {{ title: string, meta?: string, blocks: object[] }} page
 * @param {(blockId: string) => import('./rich').Rich} richOf the words of a block, or of a cell by `block:row:col`
 * @param {(boardBlock: object) => string} [boardName]
 * @param {object[]} [boards] boards placed between paragraphs, each `{ after, title }`
 */
export function pageToMarkdown(page, richOf, boards = []) {
  const out = [`# ${escapeText(page.title || 'Untitled')}`];
  if (page.meta) out.push(`_${escapeText(page.meta)}_`);
  return blocksInto(out, page.blocks, richOf, boards);
}

/** Some of a page's blocks as Markdown, as they would read in the page: what a copy of picked blocks carries. */
export function blocksToMarkdown(blocks, richOf) {
  return blocksInto([], blocks, richOf, []);
}

function blocksInto(out, blocks, richOf, boards) {
  const counters = [];
  let previousList = false;
  const boardsAfter = (id) => boards.filter((board) => String(board.after) === String(id)).map((board) => `[Board: ${escapeText(board.title || 'Untitled board')}]`);
  for (const block of blocks) {
    const indent = Math.max(0, Math.min(4, Number(block.indent) || 0));
    const pad = '  '.repeat(indent);
    const list = ['bullet', 'number', 'todo'].includes(block.kind);
    if (block.kind === 'number') {
      counters.length = indent + 1;
      counters[indent] = (counters[indent] || 0) + 1;
    } else if (list) counters.length = indent;
    else counters.length = 0;
    // List items sit on consecutive lines; everything else is a paragraph of its own.
    const line = (text) => {
      if (list && previousList) out[out.length - 1] += `\n${text}`;
      else out.push(text);
    };
    const words = () => inlineToMarkdown(richOf(block.id));
    if (block.kind === 'h') line(`${'#'.repeat(Math.min(6, (Number(block.level) || 1) + 1))} ${words()}`);
    else if (block.kind === 'p') line(words());
    else if (block.kind === 'bullet') line(`${pad}- ${words()}`);
    else if (block.kind === 'number') line(`${pad}${counters[indent]}. ${words()}`);
    else if (block.kind === 'todo') line(`${pad}- [${block.done ? 'x' : ' '}] ${words()}`);
    else if (block.kind === 'quote') line(words().split('\n').map((text) => `> ${text}`).join('\n'));
    else if (block.kind === 'callout') line(`> **Note:** ${words()}`);
    else if (block.kind === 'code') {
      const code = richOf(block.id).map(([text]) => text).join('');
      const fence = code.includes('```') ? '````' : '```';
      line(`${fence}\n${code}\n${fence}`);
    } else if (block.kind === 'divider') line('---');
    else if (block.kind === 'image' && typeof block.src === 'string' && !block.src.startsWith('data:')) line(`![${escapeText(String(block.alt || ''))}](${block.src.replace(/\)/g, '%29')})`);
    else if (block.kind === 'table') {
      const rows = (block.rows || []).map((row) => (block.cols || []).map((col) => cellMarkdown(richOf(`${block.id}:${row.id}:${col.id}`))));
      if (rows.length && rows[0].length) {
        const width = rows[0].length;
        const head = block.header === false ? Array(width).fill(' ') : rows.shift();
        line([`| ${head.join(' | ')} |`, `|${' --- |'.repeat(width)}`, ...rows.map((row) => `| ${row.join(' | ')} |`)].join('\n'));
      }
    } else if (block.kind === 'list') line((block.items || []).map((item, k) => `${k + 1}. ${escapeText(item)}`).join('\n'));
    else if (block.kind === 'rows') line(['| | |', '| --- | --- |', ...(block.rows || []).map(([a, b]) => `| ${escapeText(a)} | ${escapeText(b)} |`)].join('\n'));
    previousList = list;
    for (const board of boardsAfter(block.id)) {
      out.push(board);
      previousList = false;
    }
  }
  return `${out.join('\n\n')}\n`;
}

/** Words on a page, counted the way a reader would: runs of letters and digits. */
export function wordCount(texts) {
  return texts.reduce((sum, text) => sum + (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length, 0);
}

/** A file name from a title: letters, digits and dashes, never empty. */
export function fileName(title, extension) {
  const base = (title || 'Untitled')
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return `${base || 'page'}.${extension}`;
}
