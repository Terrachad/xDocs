import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The design's rules for stylesheets, held for every directory that has been rebuilt on the UI layer. A
// directory joins this list when its screens are done; from then on it can only drift by failing here.
const DONE = ['src/ui'];

const FONT_SCALE = new Set([13, 14, 16, 17, 20, 22, 32, 56]);
const BREAKPOINTS = new Set([640, 960, 1200]);

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return cssFiles(path);
    return name.endsWith('.css') ? [path] : [];
  });
}

/** Each rule's selector and body, comments dropped. */
function rules(css: string) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return [...clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: (m[1] ?? '').trim(), body: m[2] ?? '' }));
}

const redHex = (hex: string) => {
  const full = hex.length === 4 ? hex.slice(1).split('').map((c) => c + c).join('') : hex.slice(1, 7);
  const [r = 0, g = 0, b = 0] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  return r > 170 && g < 90 && b < 90;
};

describe.each(DONE)('stylesheets in %s', (dir) => {
  for (const file of cssFiles(dir)) {
    const css = readFileSync(file, 'utf8');
    describe(file, () => {
      it('has no pill corners', () => {
        expect(css).not.toMatch(/999px/);
      });

      it('has no red: the one accent keeps its one job', () => {
        const reds = [...css.matchAll(/#[0-9a-f]{3,6}\b/gi)].map((m) => m[0]).filter(redHex);
        expect(reds).toEqual([]);
      });

      it('breaks only at 640, 960 and 1200', () => {
        const widths = [...css.matchAll(/@media[^{]*\((?:max|min)-width:\s*(\d+)px\)/g)].map((m) => Number(m[1]));
        expect(widths.filter((w) => !BREAKPOINTS.has(w))).toEqual([]);
      });

      it('takes its type sizes from the scale', () => {
        const sizes = rules(css).flatMap(({ body }) =>
          [...body.matchAll(/font(?:-size)?:[^;]*?(\d+)px/g)].map((m) => Number(m[1])).filter((n) => n > 9),
        );
        expect(sizes.filter((n) => !FONT_SCALE.has(n))).toEqual([]);
      });

      it('cuts words short only in names', () => {
        const cutting = rules(css).filter(({ body }) => /text-overflow:\s*ellipsis/.test(body)).map(({ selector }) => selector);
        expect(cutting.filter((s) => !/name|menu-head/.test(s))).toEqual([]);
      });
    });
  }
});

// Every stylesheet in the app takes its spacing from the scale: a margin, padding or gap is a token (or 0, or a
// hairline of 1 or 2 px). The board's own geometry, which grows and shrinks with the page (var(--z), --page-w),
// is not spacing and stays as it is drawn.
describe('spacing across the app', () => {
  const SPACING = /(?:^|[;{\s])((?:margin|padding)(?:-[a-z-]+)?|gap|row-gap|column-gap)\s*:\s*([^;{}]+);/g;
  for (const file of cssFiles('src')) {
    it(`${file} takes its spacing from the scale`, () => {
      const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      const loose = [...css.matchAll(SPACING)]
        .filter((m) => !/var\(--z\)|--page-w|--w\)/.test(m[2] ?? ''))
        .flatMap((m) => [...(m[2] ?? '').matchAll(/(?<![\w.#-])-?(\d+(?:\.\d+)?)px\b/g)].map((n) => Number(n[1])).filter((n) => n > 2).map((n) => `${m[1]}: ${n}px`));
      expect(loose).toEqual([]);
    });
  }
});
