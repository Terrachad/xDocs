// What arrives on a page from the clipboard: pasted markup or plain text, turned into page blocks.

/**
 * A pasted block: words with their styles, or a table's rows of cells, or a divider.
 * @typedef {{ kind: string, level?: number, indent?: number, done?: boolean, rich?: import('./rich').Rich, rows?: import('./rich').Rich[][], open?: boolean }} PastedBlock
 */

import { concatRich, fromPlain, normalise, safeHref } from './rich';
import { richFromNode } from './text-dom';

const MAX_INDENT = 4;

/** `**bold**`, `*italic*`, `_italic_`, `~~strike~~`, `` `code` `` and `[words](address)` in plain text. */
export function inlineMarkdown(text) {
  const pattern = /(\*\*|__)(?=\S)(.+?)(?<=\S)\1|(?<![\w*])\*(?=\S)([^*]+?)(?<=\S)\*(?!\w)|(?<![\w_])_(?=\S)([^_]+?)(?<=\S)_(?!\w)|~~(?=\S)(.+?)(?<=\S)~~|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
  const out = [];
  let at = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > at) out.push([text.slice(at, match.index)]);
    const [, , bold, italic, italic2, strike, code, label, href] = match;
    if (bold !== undefined) out.push([bold, { bold: true }]);
    else if (italic !== undefined || italic2 !== undefined) out.push([italic ?? italic2, { italic: true }]);
    else if (strike !== undefined) out.push([strike, { strike: true }]);
    else if (code !== undefined) out.push([code, { code: true }]);
    else if (label !== undefined) {
      const safe = safeHref(href);
      out.push(safe ? [label, { link: safe }] : [match[0]]);
    }
    at = match.index + match[0].length;
  }
  if (at < text.length) out.push([text.slice(at)]);
  return normalise(out);
}

/**
 * Plain text, one block per line, reading the usual markdown marks at the start of a line.
 * @param {string} text
 * @returns {PastedBlock[]}
 */
export function blocksFromText(text) {
  /** @type {PastedBlock[]} */
  const blocks = [];
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let code = null;
  // Markdown tables: rows of cells between pipes, with an optional |---| line under the header.
  let table = null;
  const flushTable = () => {
    if (table && table.length) blocks.push({ kind: 'table', rows: table });
    table = null;
  };
  for (const raw of lines) {
    if (!code && /^\s*\|.*\|\s*$/.test(raw)) {
      const cells = raw.trim().slice(1, -1).split('|').map((cell) => cell.trim());
      if (cells.every((cell) => /^:?-+:?$/.test(cell))) continue;
      table = table || [];
      table.push(cells.map((cell) => inlineMarkdown(cell)));
      continue;
    }
    flushTable();
    if (code) {
      if (/^\s*```/.test(raw)) {
        blocks.push({ kind: 'code', rich: fromPlain(code.join('\n')) });
        code = null;
      } else code.push(raw);
      continue;
    }
    if (/^\s*```/.test(raw)) {
      code = [];
      continue;
    }
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) continue;
    const indent = Math.min(MAX_INDENT, Math.floor((line.match(/^\s*/)[0].replace(/\t/g, '  ').length) / 2));
    const body = line.trim();
    let match;
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(body)) blocks.push({ kind: 'divider' });
    else if ((match = body.match(/^(#{1,3})\s+(.*)$/))) blocks.push({ kind: 'h', level: match[1].length, rich: inlineMarkdown(match[2]) });
    else if ((match = body.match(/^[-*+]\s+\[( |x|X)\]\s+(.*)$/))) blocks.push({ kind: 'todo', indent, done: match[1] !== ' ', rich: inlineMarkdown(match[2]) });
    else if ((match = body.match(/^[-*+•]\s+(.*)$/))) blocks.push({ kind: 'bullet', indent, rich: inlineMarkdown(match[1]) });
    else if ((match = body.match(/^\d+[.)]\s+(.*)$/))) blocks.push({ kind: 'number', indent, rich: inlineMarkdown(match[1]) });
    else if ((match = body.match(/^>\s?(.*)$/))) blocks.push({ kind: 'quote', rich: inlineMarkdown(match[1]) });
    else blocks.push({ kind: 'p', rich: inlineMarkdown(body) });
  }
  flushTable();
  if (code) blocks.push({ kind: 'code', rich: fromPlain(code.join('\n')) });
  return blocks;
}

const BLOCK_TAGS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'HR', 'TABLE', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'FIGURE']);
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'META', 'LINK', 'TITLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'IMG', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA']);

const hasBlockChild = (el) => [...el.children].some((child) => BLOCK_TAGS.has(child.tagName));
const trimRich = (rich) => {
  const text = rich.map((piece) => piece[0]).join('');
  const lead = text.length - text.trimStart().length;
  const tail = text.length - text.trimEnd().length;
  if (!lead && !tail) return rich;
  const out = [];
  let at = 0;
  for (const piece of rich) {
    const from = Math.max(at, lead);
    const to = Math.min(at + piece[0].length, text.length - tail);
    if (to > from) out.push(piece[1] ? [piece[0].slice(from - at, to - at), piece[1]] : [piece[0].slice(from - at, to - at)]);
    at += piece[0].length;
  }
  return normalise(out);
};
// Runs of white space in markup are one space, as a browser shows them.
const collapse = (rich) => normalise(rich.map((piece) => [piece[0].replace(/[ \t\r\n]+/g, ' '), ...(piece[1] ? [piece[1]] : [])]));

/**
 * Pasted markup, block by block. Styles the page knows are kept; everything else is plain words.
 * @param {string} html
 * @returns {PastedBlock[]}
 */
export function blocksFromHtml(html) {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  /** @type {PastedBlock[]} */
  const blocks = [];
  const inlineOf = (el) => {
    const copy = el.cloneNode(true);
    for (const nested of copy.querySelectorAll('ul, ol, table')) nested.remove();
    for (const skip of copy.querySelectorAll([...SKIP_TAGS].join(','))) skip.remove();
    return trimRich(collapse(richFromNode(copy)));
  };
  const push = (block) => {
    if (block.kind === 'divider' || block.kind === 'code' || block.rich.length) blocks.push(block);
  };
  const walk = (el, listDepth) => {
    for (const child of el.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        if (child.data.trim()) push({ kind: 'p', rich: trimRich(collapse(fromPlain(child.data))) });
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE || SKIP_TAGS.has(child.tagName)) continue;
      const tag = child.tagName;
      if (/^H[1-6]$/.test(tag)) push({ kind: 'h', level: Math.min(3, Number(tag[1])), rich: inlineOf(child) });
      else if (tag === 'HR') blocks.push({ kind: 'divider' });
      else if (tag === 'PRE') blocks.push({ kind: 'code', rich: fromPlain(child.textContent.replace(/\n$/, '')) });
      else if (tag === 'BLOCKQUOTE') {
        if (hasBlockChild(child)) {
          const before = blocks.length;
          walk(child, listDepth);
          for (const block of blocks.slice(before)) if (block.kind === 'p') block.kind = 'quote';
        } else push({ kind: 'quote', rich: inlineOf(child) });
      } else if (tag === 'UL' || tag === 'OL') {
        for (const item of child.children) {
          if (item.tagName !== 'LI') continue;
          const box = item.querySelector(':scope > input[type="checkbox"], :scope > p > input[type="checkbox"]');
          const indent = Math.min(MAX_INDENT, listDepth);
          if (box) push({ kind: 'todo', indent, done: box.checked || box.hasAttribute('checked'), rich: inlineOf(item) });
          else push({ kind: tag === 'OL' ? 'number' : 'bullet', indent, rich: inlineOf(item) });
          for (const nested of item.querySelectorAll(':scope > ul, :scope > ol')) walk({ childNodes: [nested] }, listDepth + 1);
        }
      } else if (tag === 'TABLE') {
        const rows = [...child.querySelectorAll('tr')].map((tr) => [...tr.children].map((cell) => inlineOf(cell)));
        if (rows.length) blocks.push({ kind: 'table', rows });
      } else if (hasBlockChild(child)) walk(child, listDepth);
      else if (BLOCK_TAGS.has(tag)) push({ kind: 'p', rich: inlineOf(child) });
      else {
        // Inline content at block level: gather the run of it into one paragraph.
        const last = blocks[blocks.length - 1];
        const rich = collapse(richFromNode({ childNodes: [child] }));
        if (last && last.kind === 'p' && last.open) last.rich = concatRich(last.rich, rich);
        else blocks.push({ kind: 'p', rich, open: true });
      }
    }
  };
  walk(parsed.body, 0);
  return blocks
    .map(({ open, ...block }) => (open ? { ...block, rich: trimRich(block.rich) } : block))
    .filter((block) => block.kind === 'divider' || block.kind === 'table' || block.kind === 'code' || block.rich.length);
}
