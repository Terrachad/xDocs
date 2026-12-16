// A surface document kept as flat records: one per space, item, card and page mark.
// Two people changing different things never touch the same record, so their edits merge.

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

export type Item = JsonObject & { id: string };
export type Space = { id: string; title: string; items: Item[] } & JsonObject;
export type PageMarks = { ink: Item[]; stickies: Item[]; blocks: Item[] };
/**
 * A page: its title, a line under it, and its blocks in reading order. Each block is a record of
 * its own (its kind and place); the words in it live in the store's shared text. A table's rows and
 * columns are records of their own too, so two people adding rows at once both keep theirs.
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
const KNOWN = new Set(['page', 'block', 'row', 'col', 'space', 'item', 'card', 'mark']);
const TABLE_PARTS = [
  ['row', 'rows'],
  ['col', 'cols'],
] as const;

const key = (...parts: string[]) => parts.join(SEP);

/** Records of a kind this version draws. Anything else belongs to a newer version and is left alone. */
export const isKnown = (recordKey: string) => KNOWN.has(recordKey.split(SEP, 1)[0]!);

const orderOf = (previous: Records | undefined, recordKey: string) => {
  const value = previous?.get(recordKey);
  return value && typeof value === 'object' && !Array.isArray(value) && typeof value[ORDER] === 'number' ? (value[ORDER] as number) : undefined;
};

/**
 * Indexes of the longest run of items already in order: those keep their place. Order is the value, then
 * the id, the same as reading them back, so two items added at once with the same value stay as they are.
 */
function keptInOrder(values: (number | undefined)[], ids: string[]): Set<number> {
  const tails: number[] = [];
  const parent = new Array<number>(values.length).fill(-1);
  const before = (a: number, b: number) => values[a]! < values[b]! || (values[a] === values[b] && ids[a]! < ids[b]!);
  values.forEach((value, i) => {
    if (value === undefined) return;
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (before(tails[mid]!, i)) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) parent[i] = tails[lo - 1]!;
    tails[lo] = i;
  });
  const kept = new Set<number>();
  for (let i = tails.length ? tails[tails.length - 1]! : -1; i >= 0; i = parent[i]!) kept.add(i);
  return kept;
}

/** The closest two neighbours' orders may come before the run between them is spaced out again. */
const MIN_ORDER_GAP = 1e-6;

/**
 * Drawing order for a list. Each item keeps the order it had in `previous` wherever it can, so moving
 * or removing one item rewrites only that item, never its neighbours.
 */
function ordersFor(ids: string[], keyOf: (id: string) => string, previous?: Records): number[] {
  const old = ids.map((id) => orderOf(previous, keyOf(id)));
  const kept = keptInOrder(old, ids);
  // Items going in between two kept items need room between their values; two equal values leave none,
  // so the later of the two takes a new value as well.
  let lastKept = -1;
  let gap = false;
  for (let i = 0; i < ids.length; i += 1) {
    if (!kept.has(i)) {
      gap = true;
      continue;
    }
    if (gap && lastKept >= 0 && old[lastKept] === old[i]) {
      kept.delete(i);
      continue;
    }
    lastKept = i;
    gap = false;
  }
  const orders = new Array<number | undefined>(ids.length);
  ids.forEach((_, i) => {
    if (kept.has(i)) orders[i] = old[i]!;
  });
  for (let i = 0; i < ids.length; i += 1) {
    if (orders[i] !== undefined) continue;
    let j = i;
    while (j < ids.length && orders[j] === undefined) j += 1;
    const low = i > 0 ? orders[i - 1]! : (orders[j] ?? 1) - 1;
    // Halving one gap again and again runs out of room after a few dozen insertions. When the values either
    // side are too close to keep the new items apart, the items after them take new values too, until there is
    // room: a short run is rewritten once in a while, and the rest of the list keeps its values.
    while (j < ids.length && (orders[j]! - low) / (j - i + 1) < MIN_ORDER_GAP) {
      orders[j] = undefined;
      while (j < ids.length && orders[j] === undefined) j += 1;
    }
    const high = j < ids.length ? orders[j]! : low + (j - i) + 1;
    for (let k = i; k < j; k += 1) orders[k] = low + ((high - low) * (k - i + 1)) / (j - i + 1);
    i = j - 1;
  }
  return orders as number[];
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
    blocks.forEach((block, j) => {
      if (block.kind !== 'table') {
        records.set(blockKey(block.id), { ...block, [ORDER]: blockOrders[j]! });
        return;
      }
      const { rows: _rows, cols: _cols, ...table } = block;
      void _rows;
      void _cols;
      records.set(blockKey(block.id), { ...table, [ORDER]: blockOrders[j]! });
      for (const [type, field] of TABLE_PARTS) {
        const parts = (Array.isArray(block[field]) ? block[field] : []) as Item[];
        const partKey = (id: string) => key(type, page.id, block.id, id);
        const orders = ordersFor(parts.map((part) => part.id), partKey, previous);
        parts.forEach((part, k) => records.set(partKey(part.id), { ...part, [ORDER]: orders[k]! }));
      }
    });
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
  const parts = new Map<string, Item[]>();
  const items = new Map<string, Item[]>();
  const marks = new Map<string, Item[]>();
  for (const [recordKey, value] of records) {
    const [type, ...rest] = recordKey.split(SEP);
    if (type === 'page') pages.push(value as Item);
    else if (type === 'block') blocks.set(rest[0]!, [...(blocks.get(rest[0]!) ?? []), value as Item]);
    else if (type === 'row' || type === 'col') {
      const partsKey = key(type, rest[0]!, rest[1]!);
      parts.set(partsKey, [...(parts.get(partsKey) ?? []), value as Item]);
    }
    else if (type === 'space') doc.spaces[rest[0]!] = { ...(value as JsonObject), items: [] } as unknown as Space;
    else if (type === 'item') items.set(rest[0]!, [...(items.get(rest[0]!) ?? []), value as Item]);
    else if (type === 'card') doc.cards[rest[0]!] = value as { x: number; y: number };
    else if (type === 'mark') marks.set(key(rest[0]!, rest[1]!), [...(marks.get(key(rest[0]!, rest[1]!)) ?? []), value as Item]);
  }
  const tableParts = (pageId: string, block: Item) => {
    if (block.kind !== 'table') return block;
    const [rows, cols] = TABLE_PARTS.map(([type]) => (parts.get(key(type, pageId, block.id)) ?? []).sort(byOrder).map(withoutOrder));
    return { ...block, rows: rows!, cols: cols! };
  };
  doc.pages = pages.sort(byOrder).map((page) => ({
    ...withoutOrder(page),
    blocks: (blocks.get(page.id) ?? [])
      .sort(byOrder)
      .map(withoutOrder)
      .map((block) => tableParts(page.id, block)),
  })) as PageEntry[];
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

/**
 * Two values are the same whatever order their fields are in: a record read back from the shared document may list
 * its fields in another order than it was written in. A field set to `undefined` counts as missing, as in JSON.
 */
export function same(a: Json | undefined, b: Json | undefined): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, i) => same(value, b[i]));
  }
  const fields = (value: JsonObject) => Object.keys(value).filter((field) => value[field] !== undefined);
  const [left, right] = [fields(a), fields(b)];
  return left.length === right.length && left.every((field) => Object.hasOwn(b, field) && same(a[field], b[field]));
}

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

const isObject = (value: Json | undefined): value is JsonObject => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * One person's edit of a record, put on the record as it is now. The fields they changed since `base` take their
 * value; every other field keeps the value it has now, so a change someone else made meanwhile (a move while
 * this person was writing, say) stays. Anything that is not a field-by-field record is theirs whole.
 */
export function mergeRecord(base: Json | undefined, mine: Json | undefined, now: Json | undefined): Json | undefined {
  if (!isObject(base) || !isObject(mine) || !isObject(now) || same(base, now)) return mine;
  const merged: JsonObject = { ...now };
  for (const field of new Set([...Object.keys(base), ...Object.keys(mine)])) {
    if (same(base[field], mine[field])) continue;
    if (mine[field] === undefined) delete merged[field];
    else merged[field] = mine[field]!;
  }
  return merged;
}
