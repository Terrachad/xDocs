import { applyText, inParts, localStore, textChange } from './store';

describe('textChange', () => {
  it('finds the one edit between two texts', () => {
    expect(textChange('Hello world', 'Hello, world')).toEqual({ index: 5, remove: 0, insert: ',' });
    expect(textChange('Hello world', 'Hello')).toEqual({ index: 5, remove: 6, insert: '' });
    expect(textChange('aaa', 'aaaa')).toEqual({ index: 3, remove: 0, insert: 'a' });
    expect(textChange('same', 'same')).toBeNull();
  });

  it('turns the first text into the second', () => {
    for (const [a, b] of [['', 'Привіт'], ['Привіт', 'При віт!'], ['abc', 'xyz'], ['The brief', 'The short brief']]) {
      expect(applyText(a!, textChange(a!, b!)!)).toBe(b);
    }
  });
});

describe('localStore words', () => {
  beforeEach(() => localStorage.clear());

  it('keeps styles, and a run of typing is one step of undo', () => {
    const store = localStore('words');
    store.editText('p/b1', { index: 0, remove: 0, insert: 'Hel' });
    store.editText('p/b1', { index: 3, remove: 0, insert: 'lo' });
    store.formatText('p/b1', 0, 5, { bold: true });
    expect(store.readRich('p/b1')).toEqual([['Hello', { bold: true }]]);
    store.undo();
    expect(store.readRich('p/b1')).toEqual([['Hello']]);
    store.undo();
    expect(store.readText('p/b1')).toBe('');
    store.redo();
    expect(store.readText('p/b1')).toBe('Hello');
    store.destroy();
  });

  it('undoes records and words changed together in one step', () => {
    const store = localStore('group');
    const heard: string[] = [];
    store.onText((key) => heard.push(key));
    store.seedTexts({ 'p/b1': 'One two' });
    store.group(() => {
      store.editText('p/b1', { index: 3, remove: 4, insert: '' });
      store.insertRich('p/b2', 0, [['two', { italic: true }]]);
      store.apply([{ key: 'block/p/b2', before: undefined, after: { id: 'b2', kind: 'p', z: 2 } }]);
    });
    expect(store.records().has('block/p/b2')).toBe(true);
    store.undo();
    expect(store.records().has('block/p/b2')).toBe(false);
    expect(store.readText('p/b1')).toBe('One two');
    expect(store.readText('p/b2')).toBe('');
    expect(heard.sort()).toEqual(['p/b1', 'p/b2']);
    store.destroy();
  });

  it('reads words saved before styles existed', () => {
    localStorage.setItem('xdocs-surface-old-text', JSON.stringify({ 'p/title': 'Plain title' }));
    const store = localStore('old');
    expect(store.readRich('p/title')).toEqual([['Plain title']]);
    store.destroy();
  });
});

describe('seeding in parts', () => {
  it('keeps every change, in order, in parts no larger than the limit unless one change is', () => {
    const changes = [10, 10, 50, 10, 200, 10].map((n, i) => ({ key: `k${i}`, before: undefined, after: 'x'.repeat(n) }));
    const parts = inParts(changes, 60);
    expect(parts.flat().map((c) => c.key)).toEqual(changes.map((c) => c.key));
    expect(parts.map((part) => part.map((c) => c.key))).toEqual([['k0', 'k1'], ['k2'], ['k3'], ['k4'], ['k5']]);
  });
});
