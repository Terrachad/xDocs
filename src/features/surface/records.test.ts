import { applyChanges, diff, flatten, invert, isKnown, mergeRecord, unflatten, type SurfaceDoc } from './records';

const doc = (): SurfaceDoc => ({
  pages: [{ id: 'meetsphere', title: 'MeetSphere', meta: '2025', blocks: [{ id: 'b1', kind: 'h' }, { id: 'b2', kind: 'p' }] }],
  spaces: {
    root: {
      id: 'root',
      title: 'Portfolio',
      items: [
        { id: 'sA', type: 'sticky', x: 10, y: 20, text: 'First' },
        { id: 'sB', type: 'sticky', x: 30, y: 40, text: 'Second' },
        { id: 'l1', type: 'link', from: { item: 'sA' }, to: { item: 'sB' } },
      ],
    },
    bX: { id: 'bX', title: 'Inside', items: [] },
  },
  cards: { meetsphere: { x: 0, y: 100 } },
  pageMarks: { meetsphere: { ink: [], stickies: [{ id: 'p1', block: 'b3', dx: 0.2, dy: 4 }], blocks: [] } },
});

const withTable = (): SurfaceDoc => {
  const d = doc();
  d.pages![0]!.blocks!.push({
    id: 't1',
    kind: 'table',
    header: true,
    rows: [{ id: 'r1' }, { id: 'r2' }],
    cols: [{ id: 'c1', w: 0.4 }, { id: 'c2', w: 0.6 }],
  });
  return d;
};

describe('tables in records', () => {
  it('keep each row and column as a record of its own, and round-trip', () => {
    const records = flatten(withTable());
    expect([...records.keys()].filter((k) => k.startsWith('row/') || k.startsWith('col/')).sort()).toEqual([
      'col/meetsphere/t1/c1',
      'col/meetsphere/t1/c2',
      'row/meetsphere/t1/r1',
      'row/meetsphere/t1/r2',
    ]);
    expect(records.get('block/meetsphere/t1')).not.toHaveProperty('rows');
    expect(unflatten(records)).toEqual(withTable());
  });

  it('merges two people adding rows to the same table', () => {
    const base = flatten(withTable());
    const mine = withTable();
    (mine.pages![0]!.blocks![2]!.rows as { id: string }[]).push({ id: 'rMine' });
    const theirs = withTable();
    (theirs.pages![0]!.blocks![2]!.rows as { id: string }[]).splice(1, 0, { id: 'rTheirs' });
    const shared = flatten(withTable());
    applyChanges(shared, diff(base, flatten(mine, base)));
    applyChanges(shared, diff(base, flatten(theirs, base)));
    const rows = (unflatten(shared).pages![0]!.blocks![2]!.rows as { id: string }[]).map((row) => row.id);
    expect(rows).toEqual(['r1', 'rTheirs', 'r2', 'rMine']);
  });

  it('rows added at once with the same order need no rewriting afterwards', () => {
    const base = flatten(withTable());
    const mine = withTable();
    (mine.pages![0]!.blocks![2]!.rows as { id: string }[]).push({ id: 'rA' });
    const theirs = withTable();
    (theirs.pages![0]!.blocks![2]!.rows as { id: string }[]).push({ id: 'rB' });
    const shared = flatten(withTable());
    applyChanges(shared, diff(base, flatten(mine, base)));
    applyChanges(shared, diff(base, flatten(theirs, base)));
    expect((shared.get('row/meetsphere/t1/rA') as { z: number }).z).toBe((shared.get('row/meetsphere/t1/rB') as { z: number }).z);
    // Reading the merged table back and saving it again changes nothing.
    expect(diff(shared, flatten(unflatten(shared), shared))).toEqual([]);

    // A row put between the two tied ones lands there, and so it stays after a reload.
    const next = unflatten(shared);
    const rows = next.pages![0]!.blocks![2]!.rows as { id: string }[];
    expect(rows.map((row) => row.id)).toEqual(['r1', 'r2', 'rA', 'rB']);
    rows.splice(3, 0, { id: 'rMid' });
    const saved = flatten(next, shared);
    expect((unflatten(saved).pages![0]!.blocks![2]!.rows as { id: string }[]).map((row) => row.id)).toEqual(['r1', 'r2', 'rA', 'rMid', 'rB']);
  });

  it('leave the sample readings, which also carry rows, as they are', () => {
    const d = doc();
    d.pages![0]!.blocks!.push({ id: 'b9', kind: 'rows', rows: [['WebRTC', 'Calls']] });
    expect(unflatten(flatten(d))).toEqual(d);
  });
});

describe('records', () => {
  it('round-trips a document, order included', () => {
    expect(unflatten(flatten(doc()))).toEqual(doc());
  });

  it('reports only the records that changed', () => {
    const before = doc();
    const after = doc();
    after.spaces.root!.items[0]!.x = 15;
    after.spaces.bX!.items.push({ id: 'sC', type: 'sticky', x: 0, y: 0, text: '' });
    after.cards.meetsphere = { x: 5, y: 100 };
    const changes = diff(flatten(before), flatten(after));
    expect(changes.map((c) => c.key).sort()).toEqual(['card/meetsphere', 'item/bX/sC', 'item/root/sA']);
  });

  it('merges two people editing different items', () => {
    const base = flatten(doc());
    const mine = doc();
    mine.spaces.root!.items[0]!.text = 'Mine';
    const theirs = doc();
    theirs.spaces.root!.items[1]!.x = 99;
    const shared = flatten(doc());
    applyChanges(shared, diff(base, flatten(mine)));
    applyChanges(shared, diff(base, flatten(theirs)));
    const merged = unflatten(shared).spaces.root!.items;
    expect(merged[0]!.text).toBe('Mine');
    expect(merged[1]!.x).toBe(99);
  });

  it('undoes and redoes a change exactly', () => {
    const start = flatten(doc());
    const edited = doc();
    edited.spaces.root!.items.splice(1, 1);
    delete edited.spaces.bX;
    const changes = diff(start, flatten(edited));
    const records = flatten(doc());
    applyChanges(records, changes);
    expect(unflatten(records)).toEqual(edited);
    applyChanges(records, invert(changes));
    expect(unflatten(records)).toEqual(doc());
  });

  it('keeps drawing order when someone brings an item to the front', () => {
    const before = doc();
    const after = doc();
    after.spaces.root!.items.push(after.spaces.root!.items.shift()!);
    const records = flatten(before);
    applyChanges(records, diff(flatten(before), flatten(after)));
    expect(unflatten(records).spaces.root!.items.map((item) => item.id)).toEqual(['sB', 'l1', 'sA']);
  });
});

describe('drawing order', () => {
  const three = (): SurfaceDoc => ({
    pages: [],
    spaces: { root: { id: 'root', title: 'R', items: ['a', 'b', 'c'].map((id) => ({ id, type: 'sticky', x: 0 })) } },
    cards: {},
    pageMarks: {},
  });
  const ids = (doc: SurfaceDoc) => doc.spaces.root!.items.map((item) => item.id);

  it('rewrites only the item that moved or went', () => {
    const base = flatten(three());
    const removed = three();
    removed.spaces.root!.items.shift();
    expect(diff(base, flatten(removed, base)).map((c) => c.key)).toEqual(['item/root/a']);

    const moved = three();
    moved.spaces.root!.items.unshift(moved.spaces.root!.items.pop()!);
    expect(diff(base, flatten(moved, base)).map((c) => c.key)).toEqual(['item/root/c']);
  });

  it('merges a delete and a move made at the same time, in either order', () => {
    const base = flatten(three());
    const mine = three();
    mine.spaces.root!.items.shift();
    const theirs = three();
    theirs.spaces.root!.items[2]!.x = 50;
    theirs.spaces.root!.items.unshift(theirs.spaces.root!.items.pop()!);
    const a = diff(base, flatten(mine, base));
    const b = diff(base, flatten(theirs, base));
    for (const [first, second] of [[a, b], [b, a]] as const) {
      const shared = flatten(three());
      applyChanges(shared, first);
      applyChanges(shared, second);
      const doc = unflatten(shared);
      expect(ids(doc)).toEqual(['c', 'b']);
      expect(doc.spaces.root!.items[0]!.x).toBe(50);
    }
  });

  it('places new items between their neighbours', () => {
    const base = flatten(three());
    const added = three();
    added.spaces.root!.items.splice(1, 0, { id: 'n', type: 'sticky', x: 0 });
    const records = flatten(added, base);
    expect(diff(base, records).map((c) => c.key)).toEqual(['item/root/n']);
    expect(ids(unflatten(records))).toEqual(['a', 'n', 'b', 'c']);
  });

  it('never deletes records it does not own', () => {
    const base = flatten(three());
    base.set('thread/t1', { title: 'From a newer version' });
    const changes = diff(base, flatten(three(), base), isKnown);
    expect(changes).toEqual([]);
  });
});

describe('pages', () => {
  it('come and go as their own records, in board order', () => {
    const base = flatten(doc());
    const next = doc();
    next.pages!.unshift({ id: 'p2', title: 'New page', meta: '', blocks: [] });
    const changes = diff(base, flatten(next, base));
    expect(changes.map((c) => c.key)).toEqual(['page/p2']);
    const records = flatten(doc());
    applyChanges(records, changes);
    expect(unflatten(records).pages!.map((page) => page.id)).toEqual(['p2', 'meetsphere']);
  });
});

describe('blocks', () => {
  it('are records of their own, so a new paragraph writes only itself', () => {
    const base = flatten(doc());
    const next = doc();
    next.pages![0]!.blocks!.splice(1, 0, { id: 'b9', kind: 'p' });
    const changes = diff(base, flatten(next, base));
    expect(changes.map((c) => c.key)).toEqual(['block/meetsphere/b9']);
    const records = flatten(doc());
    applyChanges(records, changes);
    expect(unflatten(records).pages![0]!.blocks!.map((block) => block.id)).toEqual(['b1', 'b9', 'b2']);
  });
});

describe('order after many insertions in one place', () => {
  it('keeps every block where it was put after a hundred blocks written above the same one, and reads back the same', () => {
    const d = doc();
    let saved = flatten(d);
    // Each new block goes straight after the heading, above everything written before it, as Enter does at the top of a page.
    for (let k = 0; k < 100; k += 1) {
      const next = unflatten(saved);
      next.pages![0]!.blocks!.splice(1, 0, { id: `n${k}`, kind: 'p' });
      saved = flatten(next, saved);
    }
    const ids = unflatten(saved).pages![0]!.blocks!.map((block) => block.id);
    const expected = ['b1', ...Array.from({ length: 100 }, (_, k) => `n${99 - k}`), 'b2'];
    expect(ids).toEqual(expected);
    const orders = ids.map((id) => (saved.get(`block/meetsphere/${id}`) as { z: number }).z);
    for (let k = 1; k < orders.length; k += 1) expect(orders[k]!).toBeGreaterThan(orders[k - 1]!);
  });

  it('keeps a hundred blocks in order when each goes below the last one written, between two others', () => {
    const d = doc();
    let saved = flatten(d);
    for (let k = 0; k < 100; k += 1) {
      const next = unflatten(saved);
      next.pages![0]!.blocks!.splice(1 + k, 0, { id: `n${k}`, kind: 'p' });
      saved = flatten(next, saved);
    }
    const ids = unflatten(saved).pages![0]!.blocks!.map((block) => block.id);
    expect(ids).toEqual(['b1', ...Array.from({ length: 100 }, (_, k) => `n${k}`), 'b2']);
  });
});

describe('an edit put on a record someone else changed meanwhile', () => {
  const base = { id: 's1', type: 'sticky', x: 10, y: 20, text: 'Plan', z: 1 };

  it('keeps their move and my words', () => {
    const mine = { ...base, text: 'Plan v2' };
    const now = { ...base, x: 130, y: 60 };
    expect(mergeRecord(base, mine, now)).toEqual({ ...base, x: 130, y: 60, text: 'Plan v2' });
  });

  it('lets my change win a field we both changed', () => {
    expect(mergeRecord(base, { ...base, x: 50 }, { ...base, x: 90, color: 'coral' })).toEqual({ ...base, x: 50, color: 'coral' });
  });

  it('takes a field I removed away, and keeps one they added', () => {
    const withColour = { ...base, color: 'sky' };
    const { color: _gone, ...mine } = withColour;
    void _gone;
    expect(mergeRecord(withColour, mine, { ...withColour, w: 300 })).toEqual({ ...base, w: 300 });
  });

  it('is my record as it is when nobody else changed it, or when it is new or gone', () => {
    const mine = { ...base, text: 'Mine' };
    expect(mergeRecord(base, mine, base)).toBe(mine);
    expect(mergeRecord(undefined, mine, undefined)).toBe(mine);
    expect(mergeRecord(base, undefined, { ...base, x: 1 })).toBeUndefined();
  });

  it('treats a list of points as one value', () => {
    const ink = { id: 'i1', type: 'ink', points: [[0, 0], [1, 1]] };
    const mine = { ...ink, points: [[5, 5], [6, 6]] };
    expect(mergeRecord(ink, mine, { ...ink, color: 'ink' })).toEqual({ ...mine, color: 'ink' });
  });
});
