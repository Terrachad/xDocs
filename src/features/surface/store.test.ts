import { applyText, localStore, textChange } from './store';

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

import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { yjsStore } from './store';

/** Two screens on one surface, their documents and presence passed straight to each other. */
function pair() {
  const docs = [new Y.Doc(), new Y.Doc()];
  const presence = docs.map((doc) => new Awareness(doc));
  docs.forEach((doc, k) => {
    doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== 'wire') Y.applyUpdate(docs[1 - k]!, update, 'wire');
    });
  });
  presence.forEach((awareness, k) => {
    awareness.on('update', ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
      if (origin === 'wire') return;
      // The server stamps who someone is; here each screen stamps its own.
      const update = encodeAwarenessUpdate(awareness, [...added, ...updated, ...removed]);
      applyAwarenessUpdate(presence[1 - k]!, update, 'wire');
    });
  });
  return docs.map((doc, k) => ({ doc, awareness: presence[k]!, store: yjsStore(doc, presence[k]!) }));
}

describe('yjsStore', () => {
  it('types with exactly the styles asked for, so words after a link come out plain', () => {
    const [a, b] = pair();
    a!.store.editText('p/b1', { index: 0, remove: 0, insert: 'site' }, { link: 'https://a.test' });
    a!.store.editText('p/b1', { index: 4, remove: 0, insert: ' after' }, {});
    expect(b!.store.readRich('p/b1')).toEqual([['site', { link: 'https://a.test' }], [' after']]);
  });

  it('tells the other screen what changed: words, styles and records', () => {
    const [a, b] = pair();
    const heard: unknown[] = [];
    b!.store.onText((key, text, changes) => heard.push([key, text, changes]));
    const records: unknown[] = [];
    b!.store.subscribe((changes) => records.push(...changes.map((c) => [c.key, c.before, c.after])));
    a!.store.editText('p/b1', { index: 0, remove: 0, insert: 'Hello' }, {});
    a!.store.editText('p/b1', { index: 5, remove: 0, insert: '!' }, {});
    a!.store.formatText('p/b1', 0, 5, { bold: true });
    a!.store.apply([{ key: 'block/p/b1', before: undefined, after: { id: 'b1', kind: 'p', z: 1 } }]);
    expect(heard.at(-2)).toEqual(['p/b1', 'Hello!', [{ index: 5, remove: 0, insert: '!' }]]);
    // A style change moves no words.
    expect(heard.at(-1)).toEqual(['p/b1', 'Hello!', []]);
    expect(records).toEqual([['block/p/b1', undefined, { id: 'b1', kind: 'p', z: 1 }]]);
    expect(b!.store.readRich('p/b1')).toEqual([['Hello', { bold: true }], ['!']]);
  });

  it('undoes a run of typing in one step, a group in one step, and only this screen’s own', () => {
    const [a, b] = pair();
    a!.store.editText('p/b1', { index: 0, remove: 0, insert: 'One' }, {});
    a!.store.editText('p/b1', { index: 3, remove: 0, insert: ' two' }, {});
    b!.store.editText('p/b2', { index: 0, remove: 0, insert: 'Theirs' }, {});
    a!.store.group(() => {
      a!.store.apply([{ key: 'block/p/b3', before: undefined, after: { id: 'b3', kind: 'p', z: 3 } }]);
      a!.store.insertRich('p/b3', 0, [['moved', { italic: true }]]);
    });
    a!.store.undo();
    expect(a!.store.records().has('block/p/b3')).toBe(false);
    expect(a!.store.readText('p/b3')).toBe('');
    expect(a!.store.readText('p/b1')).toBe('One two');
    a!.store.undo();
    expect(a!.store.readText('p/b1')).toBe('');
    expect(b!.store.readText('p/b2')).toBe('Theirs');
    a!.store.redo();
    expect(b!.store.readText('p/b1')).toBe('One two');
  });

  it('brings a dropped text back with undo, and keeps seeds and new empty texts out of undo', () => {
    const [a] = pair();
    a!.store.seedTexts({ 'p/title': [['Seeded', { bold: true }]] });
    a!.store.ensureTexts(['p/b9']);
    a!.store.editText('p/b1', { index: 0, remove: 0, insert: 'Gone soon' }, {});
    a!.store.dropText('p/b1');
    expect(a!.store.readText('p/b1')).toBe('');
    a!.store.undo();
    expect(a!.store.readText('p/b1')).toBe('Gone soon');
    a!.store.undo();
    a!.store.undo();
    expect(a!.store.readRich('p/title')).toEqual([['Seeded', { bold: true }]]);
    expect(Object.keys(a!.store.allTexts()).sort()).toEqual(['p/b9', 'p/title']);
  });

  it('shows each other screen’s pointer and comment signals', () => {
    const [a, b] = pair();
    a!.awareness.setLocalStateField('user', { id: 'u-a', name: 'Ada' });
    const peers: unknown[] = [];
    b!.store.onPeers((list) => peers.push(list));
    let signals = 0;
    b!.store.onComments(() => {
      signals += 1;
    });
    a!.store.setCursor({ space: 'root', x: 1, y: 2 });
    expect(peers.at(-1)).toEqual([
      { key: String(a!.doc.clientID), name: 'Ada', colour: expect.any(String), cursor: { space: 'root', x: 1, y: 2 }, call: null, view: null },
    ]);
    // Inside a call, the call's id for each person rides along, to match their voice to their pointer.
    a!.store.setCallIdentity('call-ada');
    expect(peers.at(-1)).toEqual([expect.objectContaining({ name: 'Ada', call: 'call-ada' })]);
    a!.store.signalComments();
    a!.store.signalComments();
    expect(signals).toBe(2);
    a!.store.destroy();
    b!.store.destroy();
  });
});
