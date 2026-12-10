// Where a surface's records live. The engine talks to this interface only, so the same board runs
// on Liveblocks for live editing or on this browser's storage when no live-sync key is set.

import { LiveMap, LiveText, type LsonObject, type Room, type StorageUpdate } from '@liveblocks/client';
import { applyChanges, diff, invert, type Change, type Json, type Records } from './records';

/** A pointer on a board, in the store's canonical units. */
export type Cursor = { space: string; x: number; y: number };
/** Someone else here now. Their colour is one of the board palette's names. */
export type Peer = { key: string; name: string; colour: string; cursor: Cursor | null };

const PEER_COLOURS = ['coral', 'sky', 'mint', 'lilac', 'tangerine', 'lemon'];

/** The same person keeps the same colour on every screen. */
export function colourFor(id: string): string {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return PEER_COLOURS[Math.abs(hash) % PEER_COLOURS.length]!;
}

/** One edit to a text: at `index`, remove so many characters and insert these. */
export type TextChange = { index: number; remove: number; insert: string };

/** The smallest single edit that turns one text into another. */
export function textChange(before: string, after: string): TextChange | null {
  if (before === after) return null;
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1;
  let end = 0;
  while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1;
  return { index: start, remove: before.length - start - end, insert: after.slice(start, after.length - end) };
}

export const applyText = (text: string, change: TextChange) => text.slice(0, change.index) + change.insert + text.slice(change.index + change.remove);

type TextListener = (key: string, text: string, changes: TextChange[] | null) => void;

export interface SurfaceStore {
  /** Is this shared with other people as they edit? */
  readonly live: boolean;
  /** Everything stored so far. */
  records(): Records;
  /** One local edit. It becomes one step of undo. */
  apply(changes: Change[]): void;
  /** Writes a new surface's first content, outside undo. */
  seed(changes: Change[]): void;
  undo(): void;
  redo(): void;
  /** Changes that did not come from apply(): someone else, another tab, or undo and redo. */
  subscribe(listener: (changes: Change[]) => void): () => void;
  /** The words of a page title or paragraph, by `page/block`. */
  readText(key: string): string;
  /** One edit to a text, made here. */
  editText(key: string, change: TextChange): void;
  /** A new surface's first texts, outside undo. */
  seedTexts(texts: Record<string, string>): void;
  /** Texts edited elsewhere, with the edits when known (null: take the whole text). */
  onText(listener: TextListener): () => void;
  /** Where this person's pointer is, for the others to see. */
  setCursor(cursor: Cursor | null): void;
  /** Everyone else here, now and whenever that changes. */
  onPeers(listener: (peers: Peer[]) => void): () => void;
  destroy(): void;
}

const HISTORY_DEPTH = 120;

/** Records in this browser's localStorage. Other tabs of the same surface follow along. */
export function localStore(surfaceId: string): SurfaceStore {
  const key = `xdocs-surface-${surfaceId}`;
  const read = (): Records => {
    try {
      return new Map(JSON.parse(localStorage.getItem(key) ?? '[]') as [string, Json][]);
    } catch {
      return new Map();
    }
  };
  let records = read();
  const textKey = `${key}-text`;
  const readTexts = (): Map<string, string> => {
    try {
      return new Map(Object.entries(JSON.parse(localStorage.getItem(textKey) ?? '{}') as Record<string, string>));
    } catch {
      return new Map();
    }
  };
  let texts = readTexts();
  const textListeners = new Set<TextListener>();
  const saveTexts = () => {
    try {
      localStorage.setItem(textKey, JSON.stringify(Object.fromEntries(texts)));
    } catch {
      // As with the records: the words then last for this visit.
    }
  };
  const undoStack: Change[][] = [];
  const redoStack: Change[][] = [];
  const listeners = new Set<(changes: Change[]) => void>();

  const save = () => {
    try {
      localStorage.setItem(key, JSON.stringify([...records]));
    } catch {
      // Storage can be full or unavailable in a private window; the surface then lasts for this visit.
    }
  };
  const emit = (changes: Change[]) => changes.length && listeners.forEach((listener) => listener(changes));
  const onStorage = (event: StorageEvent) => {
    if (event.key === textKey) {
      const next = readTexts();
      for (const [textId, text] of next) {
        const change = textChange(texts.get(textId) ?? '', text);
        if (change) textListeners.forEach((listener) => listener(textId, text, [change]));
      }
      texts = next;
      return;
    }
    if (event.key !== key) return;
    const next = read();
    const changes = diff(records, next);
    records = next;
    emit(changes);
  };
  window.addEventListener('storage', onStorage);

  return {
    live: false,
    records: () => new Map(records),
    apply(changes) {
      if (!changes.length) return;
      applyChanges(records, changes);
      undoStack.push(changes);
      if (undoStack.length > HISTORY_DEPTH) undoStack.shift();
      redoStack.length = 0;
      save();
    },
    seed(changes) {
      applyChanges(records, changes);
      save();
    },
    undo() {
      const changes = undoStack.pop();
      if (!changes) return;
      const back = invert(changes);
      applyChanges(records, back);
      redoStack.push(changes);
      save();
      emit(back);
    },
    redo() {
      const changes = redoStack.pop();
      if (!changes) return;
      applyChanges(records, changes);
      undoStack.push(changes);
      save();
      emit(changes);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    readText: (textId) => texts.get(textId) ?? '',
    editText(textId, change) {
      texts.set(textId, applyText(texts.get(textId) ?? '', change));
      saveTexts();
    },
    seedTexts(seed) {
      for (const [textId, text] of Object.entries(seed)) texts.set(textId, text);
      saveTexts();
    },
    onText(listener) {
      textListeners.add(listener);
      return () => textListeners.delete(listener);
    },
    // Nobody else can be here without live sync.
    setCursor() {},
    onPeers: () => () => {},
    destroy() {
      window.removeEventListener('storage', onStorage);
      listeners.clear();
      textListeners.clear();
    },
  };
}

type RecordMap = LiveMap<string, Json>;
// room.subscribe's overloads are too deep for the type checker with a plain LiveMap; this is the one we use.
type SubscribeDeep = (node: RecordMap, callback: (updates: StorageUpdate[]) => void, options: { isDeep: true }) => () => void;

/** Records in a Liveblocks room: everyone in the room sees each change as it lands. */
export async function liveStore(room: Room): Promise<SurfaceStore> {
  const { root } = await room.getStorage();
  let map = root.get('records') as RecordMap | undefined;
  if (!map) {
    map = new LiveMap<string, Json>();
    root.set('records', map as unknown as LsonObject[string]);
  }
  const shared: RecordMap = map;
  let textMap = root.get('texts') as LiveMap<string, LiveText> | undefined;
  if (!textMap) {
    textMap = new LiveMap<string, LiveText>();
    root.set('texts', textMap as unknown as LsonObject[string]);
  }
  const texts = textMap;
  const textListeners = new Set<TextListener>();
  const listeners = new Set<(changes: Change[]) => void>();
  const write = (changes: Change[]) =>
    room.batch(() => {
      for (const change of changes) {
        if (change.after === undefined) shared.delete(change.key);
        else shared.set(change.key, change.after);
      }
    });

  const subscribeDeep = room.subscribe.bind(room) as unknown as SubscribeDeep;
  const unsubscribe = subscribeDeep(
    shared,
    (updates) => {
      const changes: Change[] = [];
      for (const update of updates) {
        // Our own edits are already on screen; undo and redo are ours too but come back from here.
        if (update.type !== 'LiveMap' || (update.source.origin === 'local' && update.source.via === 'edit')) continue;
        for (const [recordKey, delta] of Object.entries(update.updates)) {
          changes.push({
            key: recordKey,
            before: delta.type === 'delete' ? (delta.deletedItem as Json) : undefined,
            after: delta.type === 'delete' ? undefined : (shared.get(recordKey) as Json),
          });
        }
      }
      if (changes.length) listeners.forEach((listener) => listener(changes));
    },
    { isDeep: true },
  );

  const subscribeTexts = room.subscribe.bind(room) as unknown as (
    node: LiveMap<string, LiveText>,
    callback: (updates: StorageUpdate[]) => void,
    options: { isDeep: true },
  ) => () => void;
  const unsubscribeTexts = subscribeTexts(
    texts,
    (updates) => {
      for (const update of updates) {
        if (update.source.origin === 'local' && update.source.via === 'edit') continue;
        if (update.type === 'LiveText') {
          const textId = [...texts.entries()].find(([, node]) => node === update.node)?.[0];
          if (!textId) continue;
          const changes: TextChange[] = [];
          for (const change of update.updates) {
            if (change.type === 'insert') changes.push({ index: change.index, remove: 0, insert: change.text });
            else if (change.type === 'delete') changes.push({ index: change.index, remove: change.length, insert: '' });
          }
          if (changes.length) textListeners.forEach((listener) => listener(textId, update.node.toString(), changes));
        } else if (update.type === 'LiveMap') {
          for (const textId of Object.keys(update.updates)) {
            textListeners.forEach((listener) => listener(textId, texts.get(textId)?.toString() ?? '', null));
          }
        }
      }
    },
    { isDeep: true },
  );

  return {
    live: true,
    records: () => new Map([...shared.entries()].map(([recordKey, value]) => [recordKey, value as Json])),
    apply: write,
    seed(changes) {
      write(changes);
      room.history.clear();
    },
    undo: () => room.history.undo(),
    redo: () => room.history.redo(),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    readText: (textId) => texts.get(textId)?.toString() ?? '',
    editText(textId, change) {
      room.batch(() => {
        let node = texts.get(textId);
        if (!node) {
          node = new LiveText('');
          texts.set(textId, node);
        }
        node.replace(change.index, change.remove, change.insert);
      });
    },
    seedTexts(seed) {
      room.batch(() => {
        for (const [textId, text] of Object.entries(seed)) texts.set(textId, new LiveText(text));
      });
      room.history.clear();
    },
    onText(listener) {
      textListeners.add(listener);
      return () => textListeners.delete(listener);
    },
    setCursor(cursor) {
      room.updatePresence({ cursor });
    },
    onPeers(listener) {
      const send = () =>
        listener(
          room.getOthers().map((other) => ({
            key: String(other.connectionId),
            name: (other.info as { name?: string } | undefined)?.name ?? 'Someone',
            colour: colourFor(other.id ?? String(other.connectionId)),
            cursor: ((other.presence as { cursor?: Cursor | null }).cursor ?? null) as Cursor | null,
          })),
        );
      send();
      return room.subscribe('others', send);
    },
    destroy() {
      unsubscribe();
      unsubscribeTexts();
      listeners.clear();
      textListeners.clear();
    },
  };
}
