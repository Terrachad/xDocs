// A surface document kept as flat records: one per space, item, card and page mark.
// Two people changing different things never touch the same record, so their edits merge.

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

export type Item = JsonObject & { id: string };
export type Space = { id: string; title: string; items: Item[] } & JsonObject;
export type PageMarks = { ink: Item[]; stickies: Item[]; blocks: Item[] };
/**
 * A page: its title, a line under it, and its blocks in reading order. Each block is a record of
 * its own (its kind and place); the words in it live in the store's shared text.
 */
export type PageEntry = Item & { title: string; blocks?: Item[] };
export type SurfaceDoc = {
  pages?: PageEntry[];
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
const KNOWN = new Set(['page', 'block', 'space', 'item', 'card', 'mark']);

const key = (...parts: string[]) => parts.join(SEP);

/** Records of a kind this version draws. Anything else belongs to a newer version and is left alone. */
export const isKnown = (recordKey: string) => KNOWN.has(recordKey.split(SEP, 1)[0]!);

const orderOf = (previous: Records | undefined, recordKey: string) => {
  const value = previous?.get(recordKey);
  return value && typeof value === 'object' && !Array.isArray(value) && typeof value[ORDER] === 'number' ? (value[ORDER] as number) : undefined;
};

/** Indexes of the longest run of values that already increase: those items keep their place. */
function keptInOrder(values: (number | undefined)[]): Set<number> {
  const tails: number[] = [];
  const parent = new Array<number>(values.length).fill(-1);
  values.forEach((value, i) => {
    if (value === undefined) return;
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (values[tails[mid]!]! < value) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) parent[i] = tails[lo - 1]!;
    tails[lo] = i;
  });
  const kept = new Set<number>();
  for (let i = tails.length ? tails[tails.length - 1]! : -1; i >= 0; i = parent[i]!) kept.add(i);
  return kept;
}

/**
 * Drawing order for a list. Each item keeps the order it had in `previous` wherever it can, so moving
 * or removing one item rewrites only that item, never its neighbours.
 */
function ordersFor(ids: string[], keyOf: (id: string) => string, previous?: Records): number[] {
  const old = ids.map((id) => orderOf(previous, keyOf(id)));
  const kept = keptInOrder(old);
  const orders = new Array<number>(ids.length);
  ids.forEach((_, i) => {
    if (kept.has(i)) orders[i] = old[i]!;
  });
  for (let i = 0; i < ids.length; i += 1) {
    if (orders[i] !== undefined) continue;
    let j = i;
    while (j < ids.length && orders[j] === undefined) j += 1;
    const low = i > 0 ? orders[i - 1]! : (orders[j] ?? 1) - 1;
    const high = j < ids.length ? orders[j]! : low + (j - i) + 1;
    for (let k = i; k < j; k += 1) orders[k] = low + ((high - low) * (k - i + 1)) / (j - i + 1);
    i = j - 1;
  }
  return orders;
}

export function flatten(doc: SurfaceDoc, previous?: Records): Records {
  const records: Records = new Map();
  const pages = doc.pages ?? [];
  const pageKey = (id: string) => key('page', id);
  const pageOrders = ordersFor(pages.map((page) => page.id), pageKey, previous);
  pages.forEach((page, i) => {
    const { blocks = [], ...meta } = page;
    records.set(pageKey(page.id), { ...meta, [ORDER]: pageOrders[i]! });
    const blockKey = (id: string) => key('block', page.id, id);
    const blockOrders = ordersFor(blocks.map((block) => block.id), blockKey, previous);
    blocks.forEach((block, j) => records.set(blockKey(block.id), { ...block, [ORDER]: blockOrders[j]! }));
  });
  for (const space of Object.values(doc.spaces)) {
    const { items, ...meta } = space;
    records.set(key('space', space.id), meta);
    const keyOf = (id: string) => key('item', space.id, id);
    const orders = ordersFor(items.map((item) => item.id), keyOf, previous);
    items.forEach((item, i) => records.set(keyOf(item.id), { ...item, [ORDER]: orders[i]! }));
  }
  for (const [page, card] of Object.entries(doc.cards)) records.set(key('card', page), { ...card });
  for (const [page, marks] of Object.entries(doc.pageMarks)) {
    for (const kind of MARK_KINDS) {
      const keyOf = (id: string) => key('mark', page, kind, id);
      const orders = ordersFor(marks[kind].map((mark) => mark.id), keyOf, previous);
      marks[kind].forEach((mark, i) => records.set(keyOf(mark.id), { ...mark, [ORDER]: orders[i]! }));
    }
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
  const doc: SurfaceDoc = { pages: [], spaces: {}, cards: {}, pageMarks: {} };
  const pages: Item[] = [];
  const blocks = new Map<string, Item[]>();
  const items = new Map<string, Item[]>();
  const marks = new Map<string, Item[]>();
  for (const [recordKey, value] of records) {
    const [type, ...rest] = recordKey.split(SEP);
    if (type === 'page') pages.push(value as Item);
    else if (type === 'block') blocks.set(rest[0]!, [...(blocks.get(rest[0]!) ?? []), value as Item]);
    else if (type === 'space') doc.spaces[rest[0]!] = { ...(value as JsonObject), items: [] } as unknown as Space;
    else if (type === 'item') items.set(rest[0]!, [...(items.get(rest[0]!) ?? []), value as Item]);
    else if (type === 'card') doc.cards[rest[0]!] = value as { x: number; y: number };
    else if (type === 'mark') marks.set(key(rest[0]!, rest[1]!), [...(marks.get(key(rest[0]!, rest[1]!)) ?? []), value as Item]);
  }
  doc.pages = pages
    .sort(byOrder)
    .map((page) => ({ ...withoutOrder(page), blocks: (blocks.get(page.id) ?? []).sort(byOrder).map(withoutOrder) })) as PageEntry[];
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

/**
 * The records that differ between two versions of a document. A record missing from `after` counts
 * as deleted only if `owned` says this side is in charge of it.
 */
export function diff(before: Records, after: Records, owned: (recordKey: string) => boolean = () => true): Change[] {
  const changes: Change[] = [];
  for (const [recordKey, value] of after) {
    const old = before.get(recordKey);
    if (!same(old, value)) changes.push({ key: recordKey, before: old, after: value });
  }
  for (const [recordKey, value] of before) {
    if (!after.has(recordKey) && owned(recordKey)) changes.push({ key: recordKey, before: value, after: undefined });
  }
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
