# xDocs, Seed A prototype

One mechanic: pull back from a page and it shrinks, in one continuous move, into its card on the surface. Push into any card and you are back in the page.

## Run

```
python -m http.server 8947 --bind 127.0.0.1 --directory F:/Porfolio-projects/xdocs/prototype/seed-a
```

Open http://127.0.0.1:8947/.

## Try

- Click a card, or press Enter on it, to push in.
- Pull back with Esc, the "All pages" button, the wordmark, the browser's Back, or by pinching the page small (fingers together; Ctrl + scroll down with a mouse).
- Spread two fingers over a card (Ctrl + scroll up with a mouse) to push into it.

## Where things come from

- Pages: the portfolio case copy in `facet-portfolio/content/projects/en/*.json` and `design-language/BRIEF.md`, copied word for word.
- Shapes: each page is the wordmark's D, with a square spine on the left and the bowl's radius (40 / 219 of the D's width) on the right. Buttons use the o's corner radius.
- Wordmark: cut from the 1920 px logo image until the vector file arrives.
- Type: Unbounded for display and Onest for text, both under the SIL Open Font License, loaded from Google Fonts for the prototype. The app will self-host them.
- Motion: every duration and curve is a named value in `MOTION` at the top of `main.js`.
