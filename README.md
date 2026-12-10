# xDocs

Pages and boards on one surface. A surface holds pages and boards side by side. Pull back from a page and it shrinks into its card on the board; push into any card and you are back inside it. Boards open into boards of their own, and pages take mark-up and boards between their paragraphs.

## Features

**Accounts and surfaces**
- Sign up with email and password, or with GitHub and Google once their keys are set.
- Home lists every surface you own or were let into, each with a miniature of its board. Start one empty, or open the sample: five case pages arranged on a board.
- The owner renames a surface by typing over its title on the board, and deletes it from home.
- Share a surface by email with people who have an account, or by link with anyone. Each link carries a role: view or edit. Someone without an account can open a link as a guest with just a name.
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
- New page (N) on the surface's board places a page card in view; select it and press Delete to remove it, with any boards between its paragraphs.
- Pages sync live like everything else: a page made or deleted in one place appears or goes everywhere.
- Write on any page: its title, headings and paragraphs. Enter starts a new paragraph, Backspace at the start of one joins it to the one above, and `# ` at the start of a paragraph makes it a heading. Several people can type in the same paragraph at once; every word survives.
- Reading mode with native scrolling and an outline that follows you.
- Pen, highlighter and sticky notes that stay with their paragraph.
- Boards placed between paragraphs.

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
| Miniatures, renaming and deleting surfaces | Done |
| Drawing tools on phones | Done |
| Comments | Next |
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

- **Unit tests** (`src/**/*.test.ts`) cover sign-in rules, ids, room names and the surface records: round trips, merges, undo and drawing order.
- **Browser tests** (`e2e/`) start the app on port 3201 with a throwaway local database and every outside service switched off, so a run never touches real data. They cover signing up, signing in and out, a wrong password, miniatures, renaming and deleting a surface, access to someone else's surface, sharing by link and by email, joining as a guest, view-only access, turning a link off, two tabs of one surface following each other, undo, and the phone layout.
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
    surface/           the engine, its markup and styles, the records and the stores they live in, the sample pages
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

A surface is one Liveblocks room. Its content is kept as flat records, one for each page, space, item, page card and page mark, with geometry in units that are the same on every screen. The engine edits its own copy; on every finished change it sends only the records that differ, as one step of undo. Changes from other people wait while you are in the middle of a drag, then land together. The words on pages are different: each title, heading and paragraph is a Liveblocks shared text, so two people typing in the same paragraph merge letter by letter, and their edits reach you while you type, with your caret kept in place. The server checks each person's access to a surface before it lets them into the room, and people who can only view or comment get a read-only room.

## Design

The motion and geometry live in named constants at the top of the engine (`MOTION`, `BOARD`, `LAYOUTS`), so every duration and curve has one place. Shapes come from the wordmark: page cards are cut with the bowl of its D, buttons and tools are rounded like its o, and arrowheads and the slanted shape lean at the angle of its x.

## Licence

No licence has been chosen yet.
