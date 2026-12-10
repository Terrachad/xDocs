// Where a surface's records live. The engine talks to this interface only, so the same board runs
// on Liveblocks for live editing or on this browser's storage when no live-sync key is set.

import { LiveMap, type LsonObject, type Room, type StorageUpdate } from '@liveblocks/client';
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
    // Nobody else can be here without live sync.
    setCursor() {},
    onPeers: () => () => {},
    destroy() {
      window.removeEventListener('storage', onStorage);
      listeners.clear();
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
      listeners.clear();
    },
  };
}
