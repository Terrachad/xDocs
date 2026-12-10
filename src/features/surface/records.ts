// A surface document kept as flat records: one per space, item, card and page mark.
// Two people changing different things never touch the same record, so their edits merge.

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

export type Item = JsonObject & { id: string };
export type Space = { id: string; title: string; items: Item[] } & JsonObject;
export type PageMarks = { ink: Item[]; stickies: Item[]; blocks: Item[] };
export type SurfaceDoc = {
  spaces: Record<string, Space>;
  cards: Record<string, { x: number; y: number }>;
  pageMarks: Record<string, PageMarks>;
};

export type Records = Map<string, Json>;
/** One record before and after. `undefined` means it did not exist. */
export type Change = { key: string; before: Json | undefined; after: Json | undefined };

const MARK_KINDS = ['ink', 'stickies', 'blocks'] as const;
// Order inside a space or a page's marks is drawing order; it travels as `z`.
const ORDER = 'z';
const SEP = '/';

const key = (...parts: string[]) => parts.join(SEP);

export function flatten(doc: SurfaceDoc): Records {
  const records: Records = new Map();
  for (const space of Object.values(doc.spaces)) {
    const { items, ...meta } = space;
    records.set(key('space', space.id), meta);
    items.forEach((item, z) => records.set(key('item', space.id, item.id), { ...item, [ORDER]: z }));
  }
  for (const [page, card] of Object.entries(doc.cards)) records.set(key('card', page), { ...card });
  for (const [page, marks] of Object.entries(doc.pageMarks)) {
    for (const kind of MARK_KINDS) marks[kind].forEach((mark, z) => records.set(key('mark', page, kind, mark.id), { ...mark, [ORDER]: z }));
  }
  return records;
}

const byOrder = (a: Item, b: Item) => Number(a[ORDER]) - Number(b[ORDER]) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function withoutOrder(record: Item): Item {
  const { [ORDER]: _order, ...rest } = record;
  void _order;
  return rest as Item;
}

export function unflatten(records: Records): SurfaceDoc {
  const doc: SurfaceDoc = { spaces: {}, cards: {}, pageMarks: {} };
  const items = new Map<string, Item[]>();
  const marks = new Map<string, Item[]>();
  for (const [recordKey, value] of records) {
    const [type, ...rest] = recordKey.split(SEP);
    if (type === 'space') doc.spaces[rest[0]!] = { ...(value as JsonObject), items: [] } as unknown as Space;
    else if (type === 'item') items.set(rest[0]!, [...(items.get(rest[0]!) ?? []), value as Item]);
    else if (type === 'card') doc.cards[rest[0]!] = value as { x: number; y: number };
    else if (type === 'mark') marks.set(key(rest[0]!, rest[1]!), [...(marks.get(key(rest[0]!, rest[1]!)) ?? []), value as Item]);
  }
  for (const [spaceId, list] of items) {
    // An item whose space was deleted by someone else at the same moment has nowhere to go.
    if (doc.spaces[spaceId]) doc.spaces[spaceId].items = list.sort(byOrder).map(withoutOrder);
  }
  for (const [pageKind, list] of marks) {
    const [page, kind] = pageKind.split(SEP) as [string, (typeof MARK_KINDS)[number]];
    doc.pageMarks[page] ??= { ink: [], stickies: [], blocks: [] };
    doc.pageMarks[page][kind] = list.sort(byOrder).map(withoutOrder);
  }
  return doc;
}

const same = (a: Json | undefined, b: Json | undefined) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** The records that differ between two versions of a document. */
export function diff(before: Records, after: Records): Change[] {
  const changes: Change[] = [];
  for (const [recordKey, value] of after) {
    const old = before.get(recordKey);
    if (!same(old, value)) changes.push({ key: recordKey, before: old, after: value });
  }
  for (const [recordKey, value] of before) if (!after.has(recordKey)) changes.push({ key: recordKey, before: value, after: undefined });
  return changes;
}

/** Applies changes forwards, or backwards to undo them. */
export function applyChanges(records: Records, changes: Change[], direction: 'forward' | 'back' = 'forward') {
  for (const change of direction === 'forward' ? changes : [...changes].reverse()) {
    const value = direction === 'forward' ? change.after : change.before;
    if (value === undefined) records.delete(change.key);
    else records.set(change.key, value);
  }
}

export const invert = (changes: Change[]): Change[] =>
  [...changes].reverse().map(({ key: recordKey, before, after }) => ({ key: recordKey, before: after, after: before }));
