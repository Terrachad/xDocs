# xDocs

Pages and boards on one surface. A surface holds pages and boards side by side. Pull back from a page and it shrinks into its card on the board; push into any card and you are back inside it. Boards open into boards of their own, and pages take mark-up and boards between their paragraphs.

## Features

**Accounts and surfaces**
- Sign up with email and password, or with GitHub and Google once their keys are set.
- Your account page changes your name and password, signs you out everywhere else, and deletes the account with the surfaces you own.
- Home lists every surface you own or were let into, each with a miniature of its board. Find one by name, sort by last change, name or creation, show yours or those shared with you, and pin the ones you use to the top.
- Start a surface empty or from a template: meeting notes, a project plan, a retrospective board, or the sample of five case pages.
- Each surface on home has its options: rename, pin, duplicate (pages, words, tables and boards copied under a new name) and delete, or leave one someone shared with you.
- The owner also renames a surface by typing over its title on the board; until then it reads as a prompt to name it.
- Share a surface by email with people who have an account, or by link with anyone. Each link carries a role: view, comment or edit. Someone without an account can open a link as a guest with just a name.
- The owner sees everyone with access, changes their role or removes them, and can turn a link off.
- Everyone on a surface sees the others' pointers on the board they are looking at, in each person's own colour with their name, and a row of who is here.
- A surface opens only for its owner and the people it is shared with; viewers get it read only.

**On a board**
- Sticky notes, shapes (rectangle, rounded, ellipse, diamond, triangle, slanted), text, sections, pen, highlighter, stickers and images.
- Connectors attach to anything. Elbow lines round their corners, curved and straight lines are one press away, and an end dragged onto empty space comes loose.
- Boards inside boards, shown live in their cards, to any depth.
- Box selection, resize handles, alignment, front and back, copy, cut, paste, duplicate, nudge, and undo with redo.
- Zoom with a pinch, Ctrl + scroll or the zoom control. Move around with scroll, Space + drag or the middle mouse button.
- On a phone the tools sit in one row along the bottom. With a drawing tool a finger draws; with Select it moves the board, and two fingers pinch.
- Search the board you are on, pages included.

**Pages**
- New page (N) on the surface's board places a page card in view. A new page has no name until you give it one: write its title, or select its card and press F2 (or Rename) to name it from the board.
- The page menu counts words and reading time, copies the page's link, duplicates the page beside it, exports it as Markdown, prints it or saves it as a PDF on its own, and deletes it.
- The browser tab names where you are: the page or board, then the surface.
- Pages sync live like everything else: a page made or deleted in one place appears or goes everywhere.
- Blocks: text, headings at three levels, bulleted, numbered and to-do lists that nest five deep, quotes, code, callouts, dividers, tables and boards.
- Inline styles: bold, italic, underline, strikethrough, inline code, links and highlights in the board's colours. Select words for the format bar, or use the keys (Ctrl+B, I, U, E, K, Ctrl+Shift+X, Ctrl+Shift+H).
- Type `/` for the block menu, which filters as you type. Markdown works as you write: `#`, `##`, `###`, `-`, `1.`, `[]`, `>`, ```` ``` ```` and `---` at the start of a line, and `**bold**`, `*italic*`, `` `code` `` and `~~strike~~` inside one.
- Tables: Tab and Enter move between cells and grow the table at its end, columns resize by dragging the line between them, and the table menu (right click, or the button above the table) inserts and deletes rows and columns and turns the header row on and off. Two people adding rows at once both keep theirs.
- Enter splits a block and Backspace at its start joins or unwraps it; arrow keys move from block to block as if the page were one text. Undo and redo while writing go through the same history as the board, and a run of typing is one step.
- Pasting keeps headings, lists, tables, links and styles from other apps; plain text is read as markdown, and a pasted address over selected words links them.
- Several people can type in the same paragraph or cell at once; every word and every style survives.
- Reading mode with native scrolling and an outline of the page's headings that follows you.
- Pen, highlighter and sticky notes that stay with their paragraph.
- Boards placed between paragraphs.

**Comments**
- Select words on a page and choose Comment, or pick the comment tool (C) on a board and click where it belongs.
- A thread holds replies; its author edits or deletes a comment, the owner deletes any, and anyone who may comment resolves or reopens it.
- Words with a comment are marked on the page without changing them, and the mark follows its words as people write around them, even into another paragraph. On a board a thread is a pin with its author's initial.
- The Comments panel lists every thread on the surface, newest first, resolved ones on request, and takes you to each one: it opens the page or board and shows the thread.
- People who may only comment can do exactly that: they read everything, leave and answer comments, and change nothing else. Viewers read comments.
- New comments reach everyone on the surface as they are posted.

**Throughout**
- Every page and board has its own address; reload or Back climbs out one level at a time.
- A vivid mode in colour, and a Focus switch for black and white.
- The full keyboard set is behind the `?` button.

## Status

| Part | State |
| --- | --- |
| Accounts, surfaces, access checks | Done |
| Board and page engine in the app | Done |
| Live sync: every sticky, card and line is its own record, so edits merge | Done |
| Pages made and deleted on the surface | Done |
| Writing on pages, together | Done |
| Rich text: inline styles, links, lists, to-dos, quotes, code, callouts | Done |
| Tables on pages | Done |
| Miniatures, renaming and deleting surfaces | Done |
| Drawing tools on phones | Done |
| Naming pages from the board, the page menu, Markdown and print | Done |
| Templates, finding, sorting, pinning and copying surfaces | Done |
| Account page | Done |
| Comments on words and on boards, with a comment-only role | Done |
| Sharing with roles, by email or link, with guest entry | Done |
| Live cursors and who is here | Done |

## Stack

| Concern | Choice |
| --- | --- |
| App | Next.js 16 (App Router), React 19, TypeScript |
| Accounts | Better Auth: email and password, GitHub, Google |
| Database | Postgres through Drizzle ORM: Neon in production, a local Postgres file (PGlite) otherwise |
| Live sync | Liveblocks |
| Surface engine | Plain DOM and SVG with a camera transform, no canvas library |
| Tests | Vitest, Playwright |
| Type | Unbounded and Onest, both with Cyrillic |

## Getting started

Requires Node.js 22 or later.

```
npm install
npm run dev
```

The app opens at http://localhost:3200. With no configuration at all it runs on a local database under `.data/` and a development sign-in secret, so you can make an account and use it straight away.

To connect real services, copy `.env.example` to `.env.local` and fill in what you need. Each entry says where its value comes from and what happens while it is empty.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Neon connection string. Empty: local Postgres file. |
| `BETTER_AUTH_SECRET` | Signing secret, 32 characters or more. Required for production builds. |
| `BETTER_AUTH_URL` | The site's public address. |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | GitHub sign-in. Empty: the button is hidden. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in. Empty: the button is hidden. |
| `LIVEBLOCKS_SECRET_KEY` | Live sync. Empty: each browser keeps its own copy, and its tabs stay in step. |

With a Neon database set, create its tables once, and again after pulling new migrations:

```
npm run db:migrate
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server on port 3200 |
| `npm run build`, `npm start` | Production build and server |
| `npm run check` | Type check, lint and unit tests |
| `npm run test:e2e` | Browser tests on their own server and database |
| `npm run db:generate` | New migration from the schema |
| `npm run db:migrate` | Apply migrations to `DATABASE_URL` |
| `npm run prototype` | Serve the design prototypes on port 8947 |
| `npm run prototype:check` | Run the surface checks against the prototype |

## Testing

- **Unit tests** (`src/**/*.test.ts`) cover sign-in rules, ids, room names, templates, where comments sit and how they find their words again, the surface records (round trips, merges, undo, drawing order, table rows added at once), styled text (slicing, styles over ranges, what new typing inherits, safe links), the local store's undo of words, and pasting markup and markdown.
- **Browser tests** (`e2e/`) start the app on port 3201 with a throwaway local database and every outside service switched off, so a run never touches real data. They cover signing up, signing in and out, a wrong password, miniatures, renaming and deleting a surface, access to someone else's surface, sharing by link and by email, joining as a guest, view-only access, turning a link off, two tabs of one surface following each other, undo, writing with styles, markdown and the block menu, lists and to-dos, Enter, Backspace and undo while writing, pasting, tables, naming pages, the page menu and its Markdown, templates, finding, pinning, renaming and copying surfaces, the account page, comments on words and on boards with the comment and view roles, and the phone layout.
- **Surface checks** (`prototype/checks/`) drive the board through about 80 scripted interactions: cards, nested boards, editing, connectors, stickers and images, search, links, reduced motion and touch. They run against the prototype, or against a signed-in sample surface in the app:

```
npm run prototype:check -- --app
```

The `--app` run expects the test server on port 3201, which `npm run test:e2e` starts for its own run.

## Project layout

```
src/
  app/                 routes: home, sign-in, /s/[id] for a surface, /join/[token] for shared links, the auth and room APIs
  features/
    auth/              the sign-in sheet
    home/              the list of surfaces
    surface/           the engine, its markup and styles, the records and the stores they live in, styled text
                       (rich.ts), drawing it into the page (text-dom.js), pasting (paste.js), the sample pages
  server/              auth, database, sessions, surface access, sharing
  lib/                 rules and helpers shared by server and client
drizzle/               SQL migrations
e2e/                   browser tests
prototype/
  seed-a/              the page-to-card move on its own
  surface/             the full surface prototype the engine came from
  checks/              the scripted surface checks
```

## How live sync works

A surface is one Liveblocks room. Its content is kept as flat records, one for each page, space, item, page card and page mark, with geometry in units that are the same on every screen. The engine edits its own copy; on every finished change it sends only the records that differ, as one step of undo. Changes from other people wait while you are in the middle of a drag, then land together. The words on pages are different: each title, text block and table cell is a Liveblocks shared text with inline styles kept as attributes on its characters, so two people typing in the same paragraph merge letter by letter, a style set by one person survives the other's typing, and edits reach you while you type, with your caret and selection kept in place. On screen each block is its own editable element: what you type is read back as one edit and written to the shared text with the styles it should carry, and the element is drawn again from the shared text whenever the two differ, never in the middle of composing a word on a phone keyboard. A table's rows and columns are records of their own, so adding a row never overwrites a row someone else just added. The server checks each person's access to a surface before it lets them into the room, and people who can only view or comment get a read-only room. A new room starts with its storage made by Liveblocks itself, and the page keeps one connection to it, so two screens opening a new surface at once never make two copies of it.

Comments are not in the room: they live in the app's database, because people who may only comment cannot write to a room, and because they should not depend on live sync. A thread on a page keeps the words it was left on with a few words either side, and finds them again by those words, so it follows them as the page changes. When someone posts, their screen raises a counter in its presence in the room, which everyone may write; the other screens see it change and fetch the comments again.

## Design

The motion and geometry live in named constants at the top of the engine (`MOTION`, `BOARD`, `LAYOUTS`), so every duration and curve has one place. Shapes come from the wordmark: page cards are cut with the bowl of its D, buttons and tools are rounded like its o, and arrowheads and the slanted shape lean at the angle of its x.

## Licence

No licence has been chosen yet.
