import { applyChanges, diff, flatten, invert, unflatten, type SurfaceDoc } from './records';

const doc = (): SurfaceDoc => ({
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
