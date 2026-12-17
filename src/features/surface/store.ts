// Where a surface's records live. The engine talks to this interface only, so the same board runs on
// a shared Yjs document kept in step by the sync server, or on this browser's storage when there is none.

import type { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { applyChanges, diff, invert, same, type Change, type Json, type Records } from './records';
import { applyRichEdit, asRich, formatRich, insertRich, richText, sameRich, type Attrs, type Rich } from './rich';

/** A pointer on a board, in the store's canonical units. */
export type Cursor = { space: string; x: number; y: number };
/** The part of a board someone has on their screen, in the board's own units: shared in a call, for following them. */
export type View = { space: string; x: number; y: number; w: number; h: number };
/** Someone else here now. Their colour is one of the board palette's names. */
/** call: their id in a MeetSphere call, when the surface is open inside one; it ties their voice to their pointer. */
export type Peer = { key: string; name: string; colour: string; cursor: Cursor | null; call: string | null; view: View | null };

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
  /** Whether there is a step of one's own to undo, and one to redo, now and whenever that changes. */
  onHistory(listener: (can: { undo: boolean; redo: boolean }) => void): () => void;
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
  /** Makes empty texts for new blocks, outside undo, so the first words typed in them never race. */
  ensureTexts(keys: string[]): void;
  /** A new surface's first texts, outside undo. */
  seedTexts(texts: Record<string, string | Rich>): void;
  /** Every text with its styles, by key: what a copy of the surface starts from. */
  allTexts(): Record<string, Rich>;
  /** Texts edited elsewhere, with the edits when known. */
  onText(listener: TextListener): () => void;
  /** Where this person's pointer is, for the others to see. */
  setCursor(cursor: Cursor | null): void;
  /** This person's id in the call the surface is open in, for the others to match their voice to their pointer. */
  setCallIdentity(identity: string): void;
  /** What of the board this person sees, in a call, so the others can follow them. */
  setView(view: View | null): void;
  /** Everyone else here, now and whenever that changes. */
  onPeers(listener: (peers: Peer[]) => void): () => void;
  /** Tells everyone else here that the comments changed, so they fetch them again. */
  signalComments(): void;
  /** Someone else changed the comments. */
  onComments(listener: () => void): () => void;
  destroy(): void;
}

const HISTORY_DEPTH = 120;
/** Typing that stops for this long ends one step of undo. */
const TYPING_STEP_MS = 800;
type TextStep = { key: string; before: Rich; after: Rich };
type Step = { records: Change[]; texts: TextStep[] };

const noteText = (step: Step, key: string, before: Rich, after: Rich) => {
  const known = step.texts.find((text) => text.key === key);
  if (known) known.after = after;
  else step.texts.push({ key, before, after });
};

/**
 * Records and words in this browser's localStorage. Other tabs of the same surface follow along. onFull hears
 * when the browser refuses to keep a change (storage full, or none in a private window) and when it keeps one again.
 */
export function localStore(surfaceId: string, onFull?: (full: boolean) => void): SurfaceStore {
  const key = `xdocs-surface-${surfaceId}`;
  let full = false;
  const kept = (ok: boolean) => {
    if (full === !ok) return;
    full = !ok;
    onFull?.(full);
  };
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
      kept(true);
    } catch {
      // As with the records: the words then last for this visit.
      kept(false);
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
      kept(true);
    } catch {
      // Storage can be full or unavailable in a private window; the surface then lasts for this visit, and says so.
      kept(false);
    }
  };
  const emit = (changes: Change[]) => changes.length && listeners.forEach((listener) => listener(changes));
  const emitText = (textId: string) => textListeners.forEach((listener) => listener(textId, richText(texts.get(textId) ?? []), null));
  const endTyping = () => {
    window.clearTimeout(typingTimer);
    typing = null;
  };
  // A step is pushed before its edits land in it, so an empty step only ever comes from an empty group.
  const historyListeners = new Set<(can: { undo: boolean; redo: boolean }) => void>();
  const tellHistory = () => historyListeners.forEach((listener) => listener({ undo: undoStack.length > 0, redo: redoStack.length > 0 }));
  const push = (step: Step) => {
    undoStack.push(step);
    if (undoStack.length > HISTORY_DEPTH) undoStack.shift();
    redoStack.length = 0;
    tellHistory();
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
      tellHistory();
    },
    redo() {
      endTyping();
      const step = redoStack.pop();
      if (!step) return;
      replay(step, 'forward');
      undoStack.push(step);
      tellHistory();
    },
    onHistory(listener) {
      historyListeners.add(listener);
      listener({ undo: undoStack.length > 0, redo: redoStack.length > 0 });
      return () => historyListeners.delete(listener);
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
    // One screen at a time writes here: nothing can race.
    ensureTexts() {},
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
    setCallIdentity() {},
    setView() {},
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

/** Edits made here, on this screen. Everything else (other people, undo and redo) is drawn on arrival. */
const LOCAL = Symbol('local');
/** A new surface's first content: written once, never undone. */
const SEED = Symbol('seed');
/** Pointers move often; the room hears about them at most this often. */
const CURSOR_EVERY_MS = 60;
/** The undo manager's own news of its steps coming and going. */
const HISTORY_EVENTS = ['stack-item-added', 'stack-item-popped', 'stack-cleared'] as const;
/** A view moves with every frame of a pan; the others need it only a few times a second. */
const VIEW_EVERY_MS = 200;

type Delta = { insert?: unknown; retain?: number; delete?: number; attributes?: Attrs }[];

/** Words with their styles from a shared text. */
const richFromText = (text: Y.Text): Rich =>
  asRich((text.toDelta() as Delta).filter((op) => typeof op.insert === 'string').map((op) => (op.attributes ? [op.insert, op.attributes] : [op.insert])));

/** Yjs gives new text the styles of the text before it unless told otherwise, so it is always told. */
const exactly = (attrs: Attrs | undefined): Attrs => Object.fromEntries(Object.entries(attrs ?? {}).filter(([, value]) => value !== null && value !== false && value !== undefined));

type JsonObject = { [field: string]: Json };
/** A record kept as a map of its fields: any record that is a plain object. */
const isFieldMap = (value: Json | undefined): value is JsonObject => typeof value === 'object' && value !== null && !Array.isArray(value);
/** A record as plain JSON, whether it is kept as a map of fields or, written by older code, as one value. */
const plain = (value: unknown): Json | undefined => (value instanceof Y.Map ? (value.toJSON() as Json) : (value as Json | undefined));

/**
 * Records and words in a Yjs document kept in step by the sync server. `records` is a map of the
 * surface's records; `texts` a map of shared texts with inline styles. Undo and redo are this person's
 * own, and a run of typing is one step.
 */
export function yjsStore(doc: Y.Doc, awareness: Awareness): SurfaceStore {
  const shared = doc.getMap<Json | Y.Map<Json>>('records');
  const texts = doc.getMap<Y.Text>('texts');
  const undoManager = new Y.UndoManager([shared, texts], { trackedOrigins: new Set([LOCAL]), captureTimeout: TYPING_STEP_MS });
  const listeners = new Set<(changes: Change[]) => void>();
  const textListeners = new Set<TextListener>();
  let grouping = false;
  // Steps other than typing stand on their own: no merging with the typing before or after them.
  const ownStep = (edit: () => void) => {
    if (grouping) {
      edit();
      return;
    }
    undoManager.stopCapturing();
    doc.transact(edit, LOCAL);
    undoManager.stopCapturing();
  };
  const textNode = (textId: string) => {
    let node = texts.get(textId);
    if (!node) {
      node = new Y.Text();
      texts.set(textId, node);
    }
    return node;
  };
  // A record is a map of its fields, so two people changing different fields of one thing in the same instant both
  // keep theirs, and undoing one field leaves the others. Only the fields a change touches are written. A record
  // written by older code is one plain value: it is read as it is and becomes a map on its first change here.
  const write = (changes: Change[]) => {
    for (const change of changes) {
      const { key, before, after } = change;
      if (after === undefined) {
        shared.delete(key);
        continue;
      }
      const current = shared.get(key);
      if (!isFieldMap(after)) {
        shared.set(key, after);
        continue;
      }
      if (!(current instanceof Y.Map)) {
        const fields = new Y.Map<Json>();
        for (const [field, value] of Object.entries(after)) if (value !== undefined) fields.set(field, value);
        shared.set(key, fields);
        continue;
      }
      const was = isFieldMap(before) ? before : {};
      for (const field of new Set([...Object.keys(was), ...Object.keys(after)])) {
        const value = after[field];
        if (value === undefined) {
          if (current.has(field)) current.delete(field);
        } else if (!same(value, was[field]) || !current.has(field)) current.set(field, value);
      }
    }
  };

  // What this screen wrote itself (its edits, and a new surface's first content) is already on its screen.
  const ownWriting = (transaction: Y.Transaction) => transaction.origin === LOCAL || transaction.origin === SEED;
  const onRecords = (events: Y.YEvent<Y.AbstractType<unknown>>[], transaction: Y.Transaction) => {
    if (ownWriting(transaction)) return;
    // Each changed record once, whole: a record replaced or removed, or fields of one changed in place.
    const before = new Map<string, Json | undefined>();
    for (const event of events) {
      if (event.target !== shared) continue;
      (event as Y.YMapEvent<unknown>).changes.keys.forEach((change, key) => {
        before.set(key, change.action === 'add' ? undefined : plain(change.oldValue));
      });
    }
    for (const event of events) {
      const key = event.path[0];
      if (event.target === shared || typeof key !== 'string' || before.has(key)) continue;
      const was: JsonObject = { ...(plain(shared.get(key)) as JsonObject) };
      (event as Y.YMapEvent<unknown>).changes.keys.forEach((change, field) => {
        if (change.action === 'add') delete was[field];
        else was[field] = change.oldValue as Json;
      });
      before.set(key, was);
    }
    const changes: Change[] = [...before].map(([key, was]) => ({ key, before: was, after: plain(shared.get(key)) }));
    if (changes.length) listeners.forEach((listener) => listener(changes));
  };
  shared.observeDeep(onRecords);

  const onTexts = (events: Y.YEvent<Y.AbstractType<unknown>>[], transaction: Y.Transaction) => {
    if (ownWriting(transaction)) return;
    for (const event of events) {
      if (event.target === texts) {
        for (const textId of (event as Y.YMapEvent<Y.Text>).keysChanged) {
          textListeners.forEach((listener) => listener(textId, texts.get(textId)?.toString() ?? '', null));
        }
        continue;
      }
      const textId = event.path[0];
      if (typeof textId !== 'string' || !(event.target instanceof Y.Text)) continue;
      // Style changes move no text, so they come through as an empty list of edits.
      const changes: TextChange[] = [];
      let index = 0;
      for (const op of event.delta as Delta) {
        if (op.retain) index += op.retain;
        else if (typeof op.insert === 'string') {
          changes.push({ index, remove: 0, insert: op.insert });
          index += op.insert.length;
        } else if (op.delete) changes.push({ index, remove: op.delete, insert: '' });
      }
      textListeners.forEach((listener) => listener(textId, event.target.toString(), changes));
    }
  };
  texts.observeDeep(onTexts);

  let cursorTimer: ReturnType<typeof setTimeout> | null = null;
  let nextCursor: Cursor | null = null;
  let viewTimer: ReturnType<typeof setTimeout> | null = null;
  let nextView: View | null = null;
  let commentsTick = 0;

  return {
    live: true,
    records: () => new Map([...shared.entries()].map(([key, value]) => [key, plain(value)!])),
    apply(changes) {
      if (changes.length) ownStep(() => write(changes));
    },
    seed(changes) {
      doc.transact(() => write(changes), SEED);
    },
    group(edit) {
      if (grouping) {
        edit();
        return;
      }
      undoManager.stopCapturing();
      grouping = true;
      try {
        doc.transact(edit, LOCAL);
      } finally {
        grouping = false;
        undoManager.stopCapturing();
      }
    },
    undo: () => {
      undoManager.undo();
    },
    redo: () => {
      undoManager.redo();
    },
    onHistory(listener) {
      const send = () => listener({ undo: undoManager.undoStack.length > 0, redo: undoManager.redoStack.length > 0 });
      send();
      for (const name of HISTORY_EVENTS) undoManager.on(name, send);
      return () => {
        for (const name of HISTORY_EVENTS) undoManager.off(name, send);
      };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    readText: (textId) => texts.get(textId)?.toString() ?? '',
    readRich: (textId) => {
      const node = texts.get(textId);
      return node ? richFromText(node) : [];
    },
    editText(textId, change, attrs) {
      // Typing in a run stays one step: no stop around it.
      doc.transact(() => {
        const node = textNode(textId);
        if (change.remove) node.delete(change.index, change.remove);
        if (change.insert) node.insert(change.index, change.insert, exactly(attrs));
      }, LOCAL);
    },
    insertRich(textId, index, rich) {
      ownStep(() => {
        const node = textNode(textId);
        let at = Math.min(index, node.length);
        for (const [text, attrs] of rich) {
          node.insert(at, text, exactly(attrs));
          at += text.length;
        }
      });
    },
    formatText(textId, index, length, patch) {
      if (length > 0) ownStep(() => textNode(textId).format(index, length, patch));
    },
    dropText(textId) {
      if (texts.has(textId)) ownStep(() => texts.delete(textId));
    },
    ensureTexts(keys) {
      const missing = keys.filter((textId) => !texts.has(textId));
      // Made by whoever makes the block, so two people's first keystrokes never each make their own.
      if (missing.length) doc.transact(() => missing.forEach((textId) => texts.set(textId, new Y.Text())), SEED);
    },
    seedTexts(seed) {
      doc.transact(() => {
        for (const [textId, text] of Object.entries(seed)) {
          const node = new Y.Text();
          texts.set(textId, node);
          let at = 0;
          for (const [words, attrs] of asRich(text)) {
            node.insert(at, words, exactly(attrs));
            at += words.length;
          }
        }
      }, SEED);
      undoManager.clear();
    },
    allTexts: () => Object.fromEntries([...texts.entries()].map(([textId, node]) => [textId, richFromText(node)])),
    onText(listener) {
      textListeners.add(listener);
      return () => textListeners.delete(listener);
    },
    setCursor(cursor) {
      nextCursor = cursor;
      if (cursorTimer) return;
      awareness.setLocalStateField('cursor', nextCursor);
      cursorTimer = setTimeout(() => {
        cursorTimer = null;
        if (JSON.stringify(awareness.getLocalState()?.cursor ?? null) !== JSON.stringify(nextCursor)) awareness.setLocalStateField('cursor', nextCursor);
      }, CURSOR_EVERY_MS);
    },
    setCallIdentity(identity) {
      awareness.setLocalStateField('call', identity);
    },
    setView(view) {
      nextView = view;
      if (viewTimer) return;
      awareness.setLocalStateField('view', nextView);
      viewTimer = setTimeout(() => {
        viewTimer = null;
        if (JSON.stringify(awareness.getLocalState()?.view ?? null) !== JSON.stringify(nextView)) awareness.setLocalStateField('view', nextView);
      }, VIEW_EVERY_MS);
    },
    onPeers(listener) {
      const send = () =>
        listener(
          [...awareness.getStates()]
            .filter(([client, state]) => client !== doc.clientID && state && (state as { user?: unknown }).user)
            .map(([client, state]) => {
              const { user, cursor, call, view } = state as { user: { id: string; name: string }; cursor?: Cursor | null; call?: unknown; view?: View | null };
              return {
                key: String(client),
                name: user.name || 'Someone',
                colour: colourFor(user.id),
                cursor: cursor ?? null,
                call: typeof call === 'string' ? call : null,
                view: view ?? null,
              };
            }),
        );
      send();
      awareness.on('change', send);
      return () => awareness.off('change', send);
    },
    // A count in presence: everyone who can open the surface may write presence, commenters included.
    signalComments() {
      commentsTick += 1;
      awareness.setLocalStateField('comments', commentsTick);
    },
    onComments(listener) {
      const seen = new Map<number, number>();
      const check = () => {
        let changed = false;
        for (const [client, state] of awareness.getStates()) {
          if (client === doc.clientID) continue;
          const tick = (state as { comments?: number } | null)?.comments;
          if (typeof tick !== 'number') continue;
          if (seen.get(client) !== tick) changed = true;
          seen.set(client, tick);
        }
        if (changed) listener();
      };
      awareness.on('change', check);
      return () => awareness.off('change', check);
    },
    destroy() {
      if (cursorTimer) clearTimeout(cursorTimer);
      shared.unobserveDeep(onRecords);
      texts.unobserveDeep(onTexts);
      undoManager.destroy();
      listeners.clear();
      textListeners.clear();
    },
  };
}
