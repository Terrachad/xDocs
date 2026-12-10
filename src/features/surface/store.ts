// Where a surface's records live. The engine talks to this interface only, so the same board runs
// on Liveblocks for live editing or on this browser's storage when no live-sync key is set.

import { LiveMap, LiveText, type LsonObject, type Room, type StorageUpdate } from '@liveblocks/client';
import { applyChanges, diff, invert, type Change, type Json, type Records } from './records';
import { applyRichEdit, asRich, formatRich, insertRich, richText, sameRich, type Attrs, type Rich } from './rich';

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

/** Someone else's edits to a text, when known: null means take the whole text again, [] that only styles changed. */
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
  /** Runs several edits, records and words alike, as one step of undo. */
  group(edit: () => void): void;
  undo(): void;
  redo(): void;
  /** Changes that did not come from apply(): someone else, another tab, or undo and redo. */
  subscribe(listener: (changes: Change[]) => void): () => void;
  /** The words of a page title, block or table cell, by `page/block`. */
  readText(key: string): string;
  /** The same words with their inline styles. */
  readRich(key: string): Rich;
  /** One edit to a text, made here. What goes in takes the styles given. Typing in a run is one step of undo. */
  editText(key: string, change: TextChange, attrs?: Attrs): void;
  /** Puts styled words into a text at an offset. */
  insertRich(key: string, index: number, rich: Rich): void;
  /** Sets inline styles over a range; a style set to null comes off. */
  formatText(key: string, index: number, length: number, patch: Attrs): void;
  /** Forgets a text whose block is gone. Undo brings it back with the block. */
  dropText(key: string): void;
  /** A new surface's first texts, outside undo. */
  seedTexts(texts: Record<string, string | Rich>): void;
  /** Every text with its styles, by key: what a copy of the surface starts from. */
  allTexts(): Record<string, Rich>;
  /** Texts edited elsewhere, with the edits when known. */
  onText(listener: TextListener): () => void;
  /** Where this person's pointer is, for the others to see. */
  setCursor(cursor: Cursor | null): void;
  /** Everyone else here, now and whenever that changes. */
  onPeers(listener: (peers: Peer[]) => void): () => void;
  /** Tells everyone else here that the comments changed, so they fetch them again. */
  signalComments(): void;
  /** Someone else changed the comments. */
  onComments(listener: () => void): () => void;
  destroy(): void;
}

const HISTORY_DEPTH = 120;
const SEED_PART_BYTES = 300_000;

/** Changes in runs of about a set size, so no single message to the room is too large. */
export function inParts(changes: Change[], limit = SEED_PART_BYTES): Change[][] {
  const parts: Change[][] = [];
  let part: Change[] = [];
  let size = 0;
  for (const change of changes) {
    const bytes = JSON.stringify(change.after ?? null).length + change.key.length;
    if (part.length && size + bytes > limit) {
      parts.push(part);
      part = [];
      size = 0;
    }
    part.push(change);
    size += bytes;
  }
  if (part.length) parts.push(part);
  return parts;
}
/** Typing that stops for this long ends one step of undo. */
const TYPING_STEP_MS = 800;

type TextStep = { key: string; before: Rich; after: Rich };
type Step = { records: Change[]; texts: TextStep[] };

const noteText = (step: Step, key: string, before: Rich, after: Rich) => {
  const known = step.texts.find((text) => text.key === key);
  if (known) known.after = after;
  else step.texts.push({ key, before, after });
};

/** Records and words in this browser's localStorage. Other tabs of the same surface follow along. */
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
  // Words were plain strings before they had styles; both shapes read the same.
  const readTexts = (): Map<string, Rich> => {
    try {
      return new Map(Object.entries(JSON.parse(localStorage.getItem(textKey) ?? '{}') as Record<string, unknown>).map(([id, value]) => [id, asRich(value)]));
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
  const undoStack: Step[] = [];
  const redoStack: Step[] = [];
  const listeners = new Set<(changes: Change[]) => void>();
  let grouping: Step | null = null;
  let typing: Step | null = null;
  let typingTimer = 0;

  const save = () => {
    try {
      localStorage.setItem(key, JSON.stringify([...records]));
    } catch {
      // Storage can be full or unavailable in a private window; the surface then lasts for this visit.
    }
  };
  const emit = (changes: Change[]) => changes.length && listeners.forEach((listener) => listener(changes));
  const emitText = (textId: string) => textListeners.forEach((listener) => listener(textId, richText(texts.get(textId) ?? []), null));
  const endTyping = () => {
    window.clearTimeout(typingTimer);
    typing = null;
  };
  // A step is pushed before its edits land in it, so an empty step only ever comes from an empty group.
  const push = (step: Step) => {
    undoStack.push(step);
    if (undoStack.length > HISTORY_DEPTH) undoStack.shift();
    redoStack.length = 0;
  };
  /** Where an edit's undo goes: the open group, the run of typing, or a step of its own. */
  const stepFor = (keepTyping: boolean): Step => {
    if (grouping) return grouping;
    if (keepTyping && typing) {
      window.clearTimeout(typingTimer);
      typingTimer = window.setTimeout(endTyping, TYPING_STEP_MS);
      return typing;
    }
    endTyping();
    const step: Step = { records: [], texts: [] };
    push(step);
    if (keepTyping) {
      typing = step;
      typingTimer = window.setTimeout(endTyping, TYPING_STEP_MS);
    }
    return step;
  };
  const setText = (textId: string, next: Rich, keepTyping: boolean) => {
    const before = texts.get(textId) ?? [];
    if (sameRich(before, next)) return;
    texts.set(textId, next);
    saveTexts();
    noteText(stepFor(keepTyping), textId, before, next);
  };
  const replay = (step: Step, direction: 'forward' | 'back') => {
    const changes = direction === 'forward' ? step.records : invert(step.records);
    applyChanges(records, changes);
    for (const text of step.texts) texts.set(text.key, direction === 'forward' ? text.after : text.before);
    save();
    saveTexts();
    emit(changes);
    step.texts.forEach((text) => emitText(text.key));
  };

  const onStorage = (event: StorageEvent) => {
    if (event.key === textKey) {
      const next = readTexts();
      for (const [textId, rich] of next) {
        const before = texts.get(textId) ?? [];
        if (sameRich(before, rich)) continue;
        const change = textChange(richText(before), richText(rich));
        texts.set(textId, rich);
        textListeners.forEach((listener) => listener(textId, richText(rich), change ? [change] : []));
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
      stepFor(false).records.push(...changes);
      save();
    },
    seed(changes) {
      applyChanges(records, changes);
      save();
    },
    group(edit) {
      if (grouping) {
        edit();
        return;
      }
      endTyping();
      const step: Step = { records: [], texts: [] };
      grouping = step;
      try {
        edit();
      } finally {
        grouping = null;
        if (step.records.length || step.texts.length) push(step);
      }
    },
    undo() {
      endTyping();
      const step = undoStack.pop();
      if (!step) return;
      replay(step, 'back');
      redoStack.push(step);
    },
    redo() {
      endTyping();
      const step = redoStack.pop();
      if (!step) return;
      replay(step, 'forward');
      undoStack.push(step);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    readText: (textId) => richText(texts.get(textId) ?? []),
    readRich: (textId) => texts.get(textId) ?? [],
    editText(textId, change, attrs) {
      setText(textId, applyRichEdit(texts.get(textId) ?? [], { ...change, attrs }), true);
    },
    insertRich(textId, index, rich) {
      const before = texts.get(textId) ?? [];
      let next = before;
      let at = index;
      for (const [text, attrs] of rich) {
        next = insertRich(next, at, text, attrs);
        at += text.length;
      }
      setText(textId, next, false);
    },
    formatText(textId, index, length, patch) {
      setText(textId, formatRich(texts.get(textId) ?? [], index, length, patch), false);
    },
    dropText(textId) {
      if (!texts.has(textId)) return;
      setText(textId, [], false);
      texts.delete(textId);
      saveTexts();
    },
    seedTexts(seed) {
      for (const [textId, text] of Object.entries(seed)) texts.set(textId, asRich(text));
      saveTexts();
    },
    allTexts: () => Object.fromEntries(texts),
    onText(listener) {
      textListeners.add(listener);
      return () => textListeners.delete(listener);
    },
    // Nobody else can be here without live sync.
    setCursor() {},
    onPeers: () => () => {},
    // Other tabs of this browser hear about new comments through storage.
    signalComments() {
      try {
        localStorage.setItem(`${key}-comments`, String(Date.now()));
      } catch {
        // Without storage the other tabs see new comments when they come back into view.
      }
    },
    onComments(listener) {
      const heard = (event: StorageEvent) => event.key === `${key}-comments` && listener();
      window.addEventListener('storage', heard);
      return () => window.removeEventListener('storage', heard);
    },
    destroy() {
      endTyping();
      window.removeEventListener('storage', onStorage);
      listeners.clear();
      textListeners.clear();
    },
  };
}

type RecordMap = LiveMap<string, Json>;
type TextMap = LiveMap<string, LiveText>;
// room.subscribe's overloads are too deep for the type checker with a plain LiveMap; this is the one we use.
type SubscribeDeep = <Node>(node: Node, callback: (updates: StorageUpdate[]) => void, options: { isDeep: true }) => () => void;

/** Records and words in a Liveblocks room: everyone in the room sees each change as it lands. */
export async function liveStore(room: Room): Promise<SurfaceStore> {
  const { root } = await room.getStorage();
  let map = root.get('records') as RecordMap | undefined;
  if (!map) {
    map = new LiveMap<string, Json>();
    root.set('records', map as unknown as LsonObject[string]);
  }
  const shared: RecordMap = map;
  let textMap = root.get('texts') as TextMap | undefined;
  if (!textMap) {
    textMap = new LiveMap<string, LiveText>();
    root.set('texts', textMap as unknown as LsonObject[string]);
  }
  const texts = textMap;
  const textListeners = new Set<TextListener>();
  const listeners = new Set<(changes: Change[]) => void>();
  let grouping = false;
  let typingTimer = 0;
  let commentsTick = 0;
  // While someone types, the room's history holds the keystrokes back and lands them as one step.
  const endTyping = () => {
    if (!typingTimer) return;
    window.clearTimeout(typingTimer);
    typingTimer = 0;
    room.history.resume();
  };
  const keepTyping = () => {
    if (grouping) return;
    if (!typingTimer) room.history.pause();
    window.clearTimeout(typingTimer);
    typingTimer = window.setTimeout(endTyping, TYPING_STEP_MS);
  };
  const write = (changes: Change[]) =>
    room.batch(() => {
      for (const change of changes) {
        if (change.after === undefined) shared.delete(change.key);
        else shared.set(change.key, change.after);
      }
    });
  const textNode = (textId: string) => {
    let node = texts.get(textId);
    if (!node) {
      node = new LiveText('');
      texts.set(textId, node);
    }
    return node;
  };
  // Styles switched off travel as null in a patch; new text simply goes in without them.
  const styles = (attrs: Attrs | undefined) => {
    const on = Object.entries(attrs ?? {}).filter(([, value]) => value !== null && value !== false && value !== undefined);
    return on.length ? Object.fromEntries(on) : undefined;
  };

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

  const unsubscribeTexts = subscribeDeep(
    texts,
    (updates) => {
      for (const update of updates) {
        if (update.source.origin === 'local' && update.source.via === 'edit') continue;
        if (update.type === 'LiveText') {
          const textId = [...texts.entries()].find(([, node]) => node === update.node)?.[0];
          if (!textId) continue;
          // Style changes move no text, so they come through as an empty list of edits.
          const changes: TextChange[] = [];
          for (const change of update.updates) {
            if (change.type === 'insert') changes.push({ index: change.index, remove: 0, insert: change.text });
            else if (change.type === 'delete') changes.push({ index: change.index, remove: change.length, insert: '' });
          }
          textListeners.forEach((listener) => listener(textId, update.node.toString(), changes));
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
    apply(changes) {
      endTyping();
      write(changes);
    },
    seed(changes) {
      // A copy of a surface with images can be megabytes: it goes in a few hundred kilobytes at a time.
      for (const part of inParts(changes)) write(part);
      room.history.clear();
    },
    group(edit) {
      if (grouping) {
        edit();
        return;
      }
      endTyping();
      grouping = true;
      try {
        room.batch(edit);
      } finally {
        grouping = false;
      }
    },
    undo() {
      endTyping();
      room.history.undo();
    },
    redo() {
      endTyping();
      room.history.redo();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    readText: (textId) => texts.get(textId)?.toString() ?? '',
    readRich: (textId) => {
      const node = texts.get(textId);
      return node ? asRich(node.toJSON()) : [];
    },
    editText(textId, change, attrs) {
      keepTyping();
      room.batch(() => textNode(textId).replace(change.index, change.remove, change.insert, styles(attrs)));
    },
    insertRich(textId, index, rich) {
      endTyping();
      room.batch(() => {
        const node = textNode(textId);
        let at = Math.min(index, node.length);
        for (const [text, attrs] of rich) {
          node.insert(at, text, styles(attrs));
          at += text.length;
        }
      });
    },
    formatText(textId, index, length, patch) {
      if (length <= 0) return;
      endTyping();
      room.batch(() => textNode(textId).format(index, length, patch));
    },
    dropText(textId) {
      if (!texts.has(textId)) return;
      endTyping();
      room.batch(() => texts.delete(textId));
    },
    allTexts: () => Object.fromEntries([...texts.entries()].map(([textId, node]) => [textId, asRich(node.toJSON())])),
    seedTexts(seed) {
      room.batch(() => {
        for (const [textId, text] of Object.entries(seed)) texts.set(textId, new LiveText(typeof text === 'string' ? text : asRich(text)));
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
    // A count in presence rather than a broadcast: people who may only comment can always write presence.
    signalComments() {
      commentsTick += 1;
      room.updatePresence({ comments: commentsTick });
    },
    onComments(listener) {
      const seen = new Map<number, number>();
      const check = () => {
        let changed = false;
        for (const other of room.getOthers()) {
          const tick = (other.presence as { comments?: number }).comments;
          if (typeof tick !== 'number') continue;
          if (seen.get(other.connectionId) !== tick) changed = true;
          seen.set(other.connectionId, tick);
        }
        if (changed) listener();
      };
      return room.subscribe('others', check);
    },
    destroy() {
      endTyping();
      unsubscribe();
      unsubscribeTexts();
      listeners.clear();
      textListeners.clear();
    },
  };
}
