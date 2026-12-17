// The surface's static frame: chrome, viewport, tools and dialogs. The engine fills in the rest.

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

export function surfaceMarkup(options: { title: string; intro?: string; canShare?: boolean; readOnly?: boolean; canComment?: boolean }): string {
  const title = escape(options.title);
  const share = options.canShare
    ? '<button class="share-button" type="button" aria-haspopup="dialog"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4.5M8 8.5l4-4 4 4M5.5 12.5v6A1.5 1.5 0 0 0 7 20h10a1.5 1.5 0 0 0 1.5-1.5v-6"/></svg><span>Share</span></button>'
    : '';
  const viewing = options.readOnly ? `<p class="view-only-note">${options.canComment ? 'You can comment on this surface' : 'You can view this surface'}</p>` : '';
  // Everyone who can open a surface reads its comments.
  const comments =
    '<button class="comments-button" type="button" aria-haspopup="dialog" aria-expanded="false" aria-label="Comments"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 5.5h15v10h-8.5l-4.5 4v-4h-2z"/></svg><span class="comments-label">Comments</span><span class="count"></span></button>';
  // The header is one row: the way back and the wordmark, the name of where you are, then Comments, Share and ⋯
  // (the Colour switch and the rest).
  return `<header class="chrome">
  <div class="chrome-start">
    <a class="wordmark" href="/surfaces" aria-label="xDocs, all surfaces" title="All surfaces"><img src="/media/xdocs-wordmark.png" alt="" width="954" height="156"></a>
    <button class="back is-home" type="button" aria-label="All surfaces" title="All surfaces"><svg class="back-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 5.5 8 12l6.5 6.5"/></svg><span class="back-label">Surfaces</span></button>
  </div>
  <h1 class="place" data-name>${title}</h1>
  <div class="chrome-end">
    <div class="chrome-actions">
      ${viewing}${comments}
      ${share}
      <button class="page-menu-button" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="More" title="More"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h.01M12 12h.01M18 12h.01"/></svg></button>
    </div>
  </div>
</header>
<p class="empty-board" hidden>An empty board. Pick a tool below and start.</p>
<main class="viewport" aria-label="Board">
  <div class="world">
    <svg class="marks" width="1" height="1" aria-hidden="true"></svg>
  </div>
</main>
<nav class="outline" aria-label="On this page"></nav>
<div class="dock-stack">
  <div class="selection-bar" role="toolbar" aria-label="Selection" hidden></div>
  <div class="toolbar" role="toolbar" aria-label="Board tools"></div>
</div>
<div class="history" role="group" aria-label="Undo and redo">
  <button type="button" data-history="undo" aria-label="Undo (Ctrl+Z)" title="Undo (Ctrl+Z)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7 4.5 11.5 9 16M5 11.5h9a5 5 0 0 1 0 10h-3"/></svg></button>
  <button type="button" data-history="redo" aria-label="Redo (Ctrl+Shift+Z)" title="Redo (Ctrl+Shift+Z)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 7l4.5 4.5L15 16M19 11.5h-9a5 5 0 0 0 0 10h3"/></svg></button>
</div>
<div class="zoom-control" role="group" aria-label="Zoom">
  <button type="button" data-zoom="out" aria-label="Zoom out (Ctrl+-)" title="Zoom out (Ctrl+-)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12"/></svg></button>
  <button type="button" class="zoom-level" data-zoom="actual" aria-label="100%, actual size (Ctrl+0)" title="Actual size (Ctrl+0)">100%</button>
  <button type="button" data-zoom="in" aria-label="Zoom in (Ctrl+=)" title="Zoom in (Ctrl+=)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12M12 6v12"/></svg></button>
  <button type="button" data-zoom="grid" aria-pressed="false" aria-label="Grid only around what moves (Shift+G)" title="Grid only around what moves (Shift+G)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 4.5h15v15h-15zM9.5 4.5v15M14.5 4.5v15M4.5 9.5h15M4.5 14.5h15"/></svg></button>
  <button type="button" data-zoom="fit" aria-label="Fit to screen (Shift+1)" title="Fit to screen (Shift+1)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15"/></svg></button>
  <button type="button" data-zoom="keys" aria-label="Keyboard shortcuts (?)" title="Keyboard shortcuts (?)">?</button>
</div>
<form class="search" role="search" hidden>
  <input type="search" name="q" placeholder="Search this board" aria-label="Search this board" autocomplete="off">
  <ol class="search-results" aria-label="Results"></ol>
</form>
<dialog class="keys" aria-labelledby="keys-title">
  <h2 id="keys-title">Keyboard</h2>
  <dl>
    <div><dt>V H S R L T F P M E W K I B C</dt><dd>Select, hand, sticky, shape, connector, text, section, pen, highlighter, eraser, tape, sticker, image, board, comment</dd></div>
    <div><dt>N</dt><dd>A new page on the surface's own board</dd></div>
    <div><dt>Ctrl+Z, Ctrl+Shift+Z</dt><dd>Undo, redo</dd></div>
    <div><dt>Ctrl+C, X, V, D</dt><dd>Copy, cut, paste at the pointer, duplicate</dd></div>
    <div><dt>Ctrl+A</dt><dd>Select everything</dd></div>
    <div><dt>Arrows, Shift+arrows</dt><dd>Nudge the selection</dd></div>
    <div><dt>Delete</dt><dd>Delete the selection</dd></div>
    <div><dt>Space + drag, or H</dt><dd>Move around</dd></div>
    <div><dt>Shift+G</dt><dd>Grid on the whole board, or only around what moves</dd></div>
    <div><dt>Shift+1, Ctrl+0, Ctrl+= and Ctrl+-</dt><dd>Fit, actual size, zoom in and out</dd></div>
    <div><dt>Ctrl+F or /</dt><dd>Search this board</dd></div>
    <div><dt>Esc</dt><dd>Stop typing, drop the tool, clear the selection, then go back one level</dd></div>
  </dl>
  <h3>Writing on a page</h3>
  <dl>
    <div><dt>/</dt><dd>Insert a block: headings, lists, to-dos, quote, code, callout, divider, board</dd></div>
    <div><dt>Alt+P, M, L, W</dt><dd>Pen, highlighter, arrow and tape on the page</dd></div>
    <div><dt>Alt+E, S, K, I</dt><dd>Eraser, sticky, sticker and an image after this paragraph</dd></div>
    <div><dt>Alt+G, Alt+B</dt><dd>Pick a block; a board after this paragraph</dd></div>
    <div><dt>Alt+↑, Alt+↓</dt><dd>Move the picked block, or the picked board, up or down</dd></div>
    <div><dt>Shift+↑, Shift+↓</dt><dd>At a block's first or last word, pick it and the next; typing then replaces them</dd></div>
    <div><dt>Ctrl+B, I, U, E</dt><dd>Bold, italic, underline, inline code</dd></div>
    <div><dt>Ctrl+Shift+X, Ctrl+Shift+H</dt><dd>Strikethrough, highlight</dd></div>
    <div><dt>Ctrl+K</dt><dd>Link the selected words; Ctrl+click opens a link</dd></div>
    <div><dt>Ctrl+Alt+0 to 3</dt><dd>Text, heading 1, 2, 3</dd></div>
    <div><dt>Ctrl+Shift+7, 8, 9</dt><dd>Numbered list, bulleted list, to-do list</dd></div>
    <div><dt># ## ### - 1. [] &gt; &#96;&#96;&#96; ---</dt><dd>Typed at the start of a line, the same blocks</dd></div>
    <div><dt>**bold** *italic* &#96;code&#96; ~~strike~~</dt><dd>Styles as you type</dd></div>
    <div><dt>Tab, Shift+Tab</dt><dd>Indent and outdent a list item</dd></div>
    <div><dt>Shift+Enter</dt><dd>A new line in the same block</dd></div>
  </dl>
  <form method="dialog"><button type="submit">Close</button></form>
</dialog>`;
}
