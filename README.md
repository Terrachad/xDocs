# xDocs

Documents and boards on one live surface. Pull back from a page and it shrinks, in one move, into its card on the board. Push into any card and you are back in the page.

## Where it stands

The prototypes set the design; the app is being built from them.

- `prototype/seed-a`: the page-to-surface move on its own, with real pages.
- `prototype/surface`: pages and boards on one surface. Boards open from their cards and hold boards of their own, with sticky notes, shapes, connectors, text, sections, pen and highlighter; pages take mark-up and boards between paragraphs. A Focus switch moves between a bright colour mode and black and white.

Run both from the repository root:

```
npm run prototype
```

Then open http://127.0.0.1:8947/seed-a/ or http://127.0.0.1:8947/surface/. With it running, `npm run prototype:check` drives the surface prototype through its checks in a headless browser.

## The app

Next.js with Better Auth for accounts, Postgres through Drizzle, and Liveblocks for live editing.

```
npm install
npm run dev
```

It opens at http://localhost:3200. Copy `.env.example` to `.env.local` to connect your own services; each entry says where its value comes from. Every entry can stay empty: the database then lives in a Postgres file under `.data/` and sign-in uses a development secret.

With a Neon database set, create its tables once:

```
npm run db:migrate
```

`npm run check` runs the type check, the linter and the unit tests.

## Type

Unbounded for display and Onest for text. Both cover Latin with accents and Cyrillic, Ukrainian included.

## Licence

Not chosen yet.
