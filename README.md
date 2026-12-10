# xDocs

Documents and boards on one live surface. Pull back from a page and it shrinks, in one move, into its card on the board. Push into any card and you are back in the page.

## Where it stands

Prototypes first, then the app.

- `prototype/seed-a`: the page-to-surface move on its own, with real pages.
- `prototype/surface`: pages and boards on one surface. Boards open from their cards and hold boards of their own, with sticky notes, shapes, connectors, text, sections, pen and highlighter; pages take mark-up and boards between paragraphs. A Focus switch moves between a bright colour mode and black and white.

Run both from the repository root:

```
python -m http.server 8947 --bind 127.0.0.1 --directory prototype
```

Then open http://127.0.0.1:8947/seed-a/ or http://127.0.0.1:8947/surface/.

## Type

Unbounded for display and Onest for text. Both cover Latin with accents and Cyrillic, Ukrainian included.

## Licence

Not chosen yet.
