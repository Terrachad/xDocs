import { readFileSync } from 'node:fs';
import { surfaceMarkup } from './markup';

// The keyboard panel and the tools it describes are written in two places; every tool's key is in the panel, and
// every key the panel names is a tool's.

const engine = readFileSync('src/features/surface/engine.js', 'utf8');
const toolsIn = (name: string) => {
  const list = engine.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\n\\];`))?.[1] ?? '';
  return [...list.matchAll(/\{ tool: '(\w+)', key: '([^']+)'/g)].map(([, tool, key]) => ({ tool: tool!, key: key! }));
};
const panel = surfaceMarkup({ title: 'Keys' });
const terms = [...panel.matchAll(/<dt>([^<]*)<\/dt>/g)].map(([, words]) => words!);

describe('the keyboard panel', () => {
  it('names every board tool by its key, and no key that is not one', () => {
    const tools = [...toolsIn('SPACE_TOOLS'), ...[...engine.matchAll(/const ROOT_TOOLS = \[\.\.\.SPACE_TOOLS, \{ tool: '(\w+)', key: '(\w)'/g)].map(([, tool, key]) => ({ tool: tool!, key: key! }))];
    expect(tools.length).toBeGreaterThan(10);
    const letters = terms.filter((term) => /^[A-Z]( [A-Z])+$|^[A-Z]$/.test(term)).flatMap((term) => term.split(' '));
    expect(new Set(letters)).toEqual(new Set(tools.map((entry) => entry.key.toUpperCase())));
  });

  it('names every page tool with Alt and its key, and no Alt key that is not one', () => {
    const tools = toolsIn('PAGE_TOOLS').filter((entry) => entry.key !== '/' && entry.key !== 'v');
    expect(tools.length).toBeGreaterThan(6);
    const alt = terms
      .filter((term) => term.startsWith('Alt+') && !term.includes('↑'))
      .flatMap((term) => term.split(',').map((part) => part.trim().replace(/^Alt\+/, '')));
    expect(new Set(alt)).toEqual(new Set(tools.map((entry) => entry.key.toUpperCase())));
    expect(terms).toContain('/');
  });
});
