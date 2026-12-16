// One surface's live room: its shared document, who is connected, and what each of them may do.
// It speaks the standard Yjs sync and awareness protocol, so the browser uses the stock client. The host
// (a Cloudflare Durable Object in production, a small Node server in development) only carries bytes and
// gives the room somewhere to keep its document.

import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';

export const MESSAGE_SYNC = 0;
export const MESSAGE_AWARENESS = 1;
export const MESSAGE_QUERY_AWARENESS = 3;

/** Close codes the client takes as final (4400–4499): it asks the app for a new note, or stops. */
export const CLOSE_EXPIRED = 4401;
export const CLOSE_GONE = 4404;

export type Role = 'owner' | 'edit' | 'comment' | 'view';
/** Who is on the other end of a connection, as the app's signed note says. */
export type Identity = { userId: string; name: string; role: Role; expires: number };

/** One client's presence as a host keeps it through a rest: client id, clock, and the state as JSON. */
export type Presence = [client: number, clock: number, state: string];

/** A connection as the room sees it. `clients` are the Yjs client ids it has shown presence for. */
export interface Peer {
  readonly identity: Identity;
  readonly clients: Set<number>;
  send(data: Uint8Array): void;
  close(code: number, reason: string): void;
  /**
   * Called whenever the peer's client ids or presence change, so a host that rests can keep both with the
   * connection and hand them back on waking (see `join`).
   */
  remember?(presence: Presence[]): void;
}

/** Where a room keeps its document between sessions: a snapshot plus the updates since. */
export interface RoomStorage {
  load(): Promise<Uint8Array[]>;
  append(update: Uint8Array): Promise<void>;
  replace(state: Uint8Array): Promise<void>;
  clear(): Promise<void>;
}

const writes = (role: Role) => role === 'owner' || role === 'edit';
/** Edits are written out together after this long, as one entry. */
const FLUSH_MS = 750;
/** After this many entries, the room writes one snapshot in their place. */
const COMPACT_AFTER = 120;
/** The most one entry may hold. A snapshot is written in parts of this size, so a bigger edit goes into one. */
export const ENTRY_BYTES = 1_000_000;
/** Waits before writing again after storage turned a write down, the last one repeating. */
const RETRY_MS = [1_000, 5_000, 30_000];
const LOADING = Symbol('loading');
/** Presence handed back after a rest: taken in, but sent to nobody, since everyone still has it. */
const RESTORING = Symbol('restoring');
/** Longer presence is not kept through a rest; the client's next move brings it back. */
const KEPT_STATE_CHARS = 600;

function message(type: number, write: (encoder: encoding.Encoder) => void) {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, type);
  write(encoder);
  return encoding.toUint8Array(encoder);
}

/** An awareness update from client ids, clocks and states as JSON. */
function encodePresence(states: Presence[]) {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, states.length);
  for (const [client, clock, state] of states) {
    encoding.writeVarUint(encoder, client);
    encoding.writeVarUint(encoder, clock);
    encoding.writeVarString(encoder, state);
  }
  return encoding.toUint8Array(encoder);
}

export class SyncRoom {
  readonly doc: Y.Doc;
  readonly awareness: awarenessProtocol.Awareness;
  readonly peers = new Set<Peer>();
  private readonly storage: RoomStorage;
  private readonly now: () => number;
  private readonly owners = new Map<number, Peer>();
  private pending: Uint8Array[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private flushing: Promise<void> = Promise.resolve();
  private entries = 0;
  private failures = 0;
  private loading: Promise<void> | null = null;
  private removed = false;

  constructor(storage: RoomStorage, now: () => number = Date.now) {
    this.storage = storage;
    this.now = now;
    this.doc = new Y.Doc();
    this.awareness = new awarenessProtocol.Awareness(this.doc);
    // The library checks presence on a timer every few seconds. On Cloudflare a pending timer keeps a Durable
    // Object from hibernating, and every second it cannot is billed: the room stayed awake, and was paid for,
    // as long as anyone anywhere had it open. Clients no longer renew presence on a clock either (see
    // sync-client.ts): presence lasts as long as its connection, and goes when the connection does.
    clearInterval(this.awareness._checkInterval);
    // The server shows no presence of its own.
    this.awareness.setLocalState(null);
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === LOADING) return;
      this.queue(update);
      const data = message(MESSAGE_SYNC, (encoder) => syncProtocol.writeUpdate(encoder, update));
      for (const peer of this.peers) if (peer !== origin && this.current(peer)) peer.send(data);
    });
    this.awareness.on('update', ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
      const changed = [...added, ...updated, ...removed];
      if (!changed.length || origin === RESTORING) return;
      const data = message(MESSAGE_AWARENESS, (encoder) => encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(this.awareness, changed)));
      // Everyone hears it, the sender too: a tab opened before clients pinged counts that as the connection
      // being alive.
      for (const peer of this.peers) if (this.current(peer)) peer.send(data);
    });
  }

  /** Reads the stored document once; every later call waits for the same read. */
  load(): Promise<void> {
    this.loading ??= (async () => {
      const updates = await this.storage.load();
      Y.transact(this.doc, () => updates.forEach((update) => Y.applyUpdate(this.doc, update)), LOADING);
      this.entries = updates.length;
    })();
    return this.loading;
  }

  /**
   * A connection. A new one is greeted with the server's state and everyone's presence. A host waking from
   * a rest joins the connections it kept with `woke` and the presence it kept for each: those are greeted
   * with the state alone, so each client sends back anything the server missed, and are sent no presence,
   * which they all still have.
   */
  join(peer: Peer, { woke = false, presence = [] as Presence[] } = {}) {
    this.peers.add(peer);
    for (const client of peer.clients) this.owners.set(client, peer);
    const kept = presence
      .filter(([client]) => this.owners.get(client) === peer)
      .map(([client, clock, state]): Presence => [client, clock, JSON.stringify(this.stamped(peer, JSON.parse(state)))]);
    if (kept.length) awarenessProtocol.applyAwarenessUpdate(this.awareness, encodePresence(kept), RESTORING);
    peer.send(message(MESSAGE_SYNC, (encoder) => syncProtocol.writeSyncStep1(encoder, this.doc)));
    if (woke) return;
    const present = this.present();
    if (present.length) {
      peer.send(message(MESSAGE_AWARENESS, (encoder) => encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(this.awareness, present))));
    }
  }

  /**
   * Whether a connection's note still holds. One that has ended is closed: the client asks the app for a
   * new note, which also re-checks that the person still has access. Checked on what a connection sends
   * and on what it would be sent, so a quiet connection stops hearing once its note ends.
   */
  private current(peer: Peer): boolean {
    if (!this.ended.has(peer) && peer.identity.expires * 1000 > this.now()) return true;
    peer.close(CLOSE_EXPIRED, 'expired');
    return false;
  }

  /** Connections closed because their person's access changed: nothing more goes to them or is taken from them. */
  private readonly ended = new WeakSet<Peer>();

  /**
   * Someone's access to the surface changed: each of their connections closes as if its note had ended, so their
   * browser asks the app for a new one, which carries the access they have now, or none.
   */
  recheck(userId: string) {
    for (const peer of [...this.peers]) {
      if (peer.identity.userId !== userId) continue;
      this.ended.add(peer);
      peer.close(CLOSE_EXPIRED, 'access changed');
    }
  }

  receive(peer: Peer, data: Uint8Array) {
    if (this.removed || !this.current(peer)) return;
    const decoder = decoding.createDecoder(data);
    const type = decoding.readVarUint(decoder);
    if (type === MESSAGE_SYNC) {
      const step = decoding.peekVarUint(decoder);
      // Viewers and commenters read the document; their changes to it are never taken in.
      if (step !== syncProtocol.messageYjsSyncStep1 && !writes(peer.identity.role)) return;
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.readSyncMessage(decoder, encoder, this.doc, peer);
      if (encoding.length(encoder) > 1) peer.send(encoding.toUint8Array(encoder));
    } else if (type === MESSAGE_AWARENESS) {
      const update = this.ownStates(peer, decoding.readVarUint8Array(decoder));
      if (update) {
        awarenessProtocol.applyAwarenessUpdate(this.awareness, update, peer);
        this.remember(peer);
      }
    } else if (type === MESSAGE_QUERY_AWARENESS) {
      const present = this.present();
      peer.send(message(MESSAGE_AWARENESS, (encoder) => encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(this.awareness, present))));
    }
  }

  /** Clients with presence whose connection is still here, however long they have been quiet. */
  private present(): number[] {
    const states = this.awareness.getStates();
    return [...this.owners.keys()].filter((client) => states.has(client));
  }

  /** Hands the host a peer's presence to keep through a rest. Names are left out: they come from the note. */
  private remember(peer: Peer) {
    if (!peer.remember) return;
    const states = this.awareness.getStates();
    const kept: Presence[] = [];
    for (const client of peer.clients) {
      const meta = this.awareness.meta.get(client);
      const state = states.get(client);
      if (!meta || !state) continue;
      const own = Object.fromEntries(Object.entries(state).filter(([key]) => key !== 'user'));
      const json = JSON.stringify(own);
      kept.push([client, meta.clock, json.length <= KEPT_STATE_CHARS ? json : '{}']);
    }
    peer.remember(kept);
  }

  private stamped(peer: Peer, state: Record<string, unknown> | null) {
    return state === null ? null : { ...state, user: { id: peer.identity.userId, name: peer.identity.name } };
  }

  /**
   * Presence a connection may set: only for its own client id, and always under the name and id the app
   * vouched for. A connection is one browser document, so it owns one id: the first it shows presence for.
   * Clients built on the stock library also pass on everyone else's presence as they hear it; that is
   * ignored, and passing on someone's departure never claims their id. An id still held by another
   * connection of the same person moves over: it is that tab, reconnected before its old connection closed.
   */
  private ownStates(peer: Peer, update: Uint8Array): Uint8Array | null {
    const decoder = decoding.createDecoder(update);
    const count = decoding.readVarUint(decoder);
    const kept: Presence[] = [];
    for (let k = 0; k < count; k += 1) {
      const client = decoding.readVarUint(decoder);
      const clock = decoding.readVarUint(decoder);
      const state = JSON.parse(decoding.readVarString(decoder)) as Record<string, unknown> | null;
      const owner = this.owners.get(client);
      if (owner !== peer) {
        const free = !owner || owner.identity.userId === peer.identity.userId;
        if (!free || state === null || peer.clients.size) continue;
        if (owner) {
          owner.clients.delete(client);
          this.remember(owner);
        }
        this.owners.set(client, peer);
        peer.clients.add(client);
      }
      kept.push([client, clock, JSON.stringify(this.stamped(peer, state))]);
    }
    // A newly claimed id is remembered along with its presence (see `receive`).
    return kept.length ? encodePresence(kept) : null;
  }

  /** A connection ended: its presence goes, and once nobody is left the document is written out whole. */
  leave(peer: Peer) {
    if (!this.peers.delete(peer)) return;
    const clients = [...peer.clients].filter((client) => this.owners.get(client) === peer);
    clients.forEach((client) => this.owners.delete(client));
    awarenessProtocol.removeAwarenessStates(this.awareness, clients, null);
    if (!this.peers.size) void this.compact();
  }

  private queue(update: Uint8Array) {
    this.pending.push(update);
    this.flushTimer ??= setTimeout(() => {
      this.flushTimer = null;
      void this.flush();
    }, FLUSH_MS);
  }

  /** Writes what changed since the last write as one entry, and a snapshot when the entries pile up. */
  flush(): Promise<void> {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    this.flushing = this.flushing.then(async () => {
      if (!this.pending.length || this.removed) return;
      const update = Y.mergeUpdates(this.pending);
      this.pending = [];
      try {
        // An edit too big for one entry (a long paste, say) goes into a snapshot, which is stored in parts.
        if (update.length > ENTRY_BYTES) await this.writeSnapshot();
        else {
          await this.storage.append(update);
          this.entries += 1;
        }
        this.failures = 0;
      } catch (error) {
        // Nothing is dropped: the batch goes back ahead of anything newer and is written again shortly.
        this.pending.unshift(update);
        this.failures += 1;
        console.error(`room: a write failed (${this.failures} in a row), trying again`, error);
        const wait = RETRY_MS[Math.min(this.failures, RETRY_MS.length) - 1]!;
        this.flushTimer ??= setTimeout(() => {
          this.flushTimer = null;
          void this.flush();
        }, wait);
        return;
      }
      if (this.entries > COMPACT_AFTER) await this.snapshotOrKeepLog();
    });
    return this.flushing;
  }

  async compact(): Promise<void> {
    await this.flush();
    this.flushing = this.flushing.then(() => (this.removed || this.entries <= 1 ? undefined : this.snapshotOrKeepLog()));
    return this.flushing;
  }

  /** A snapshot only tidies the log, so when storage turns one down the log stays as it is and nothing is lost. */
  private async snapshotOrKeepLog() {
    try {
      await this.writeSnapshot();
    } catch (error) {
      console.error('room: a snapshot failed, keeping the log', error);
    }
  }

  private async writeSnapshot() {
    await this.storage.replace(Y.encodeStateAsUpdate(this.doc));
    this.entries = 1;
  }

  /** The surface was deleted: its document goes, and everyone connected is told so. */
  async remove(): Promise<void> {
    this.removed = true;
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.pending = [];
    await this.flushing.catch(() => {});
    await this.storage.clear();
    for (const peer of [...this.peers]) peer.close(CLOSE_GONE, 'deleted');
    this.peers.clear();
  }
}

/** Storage kept in memory, for tests. */
export function memoryStorage(): RoomStorage & { entries: Uint8Array[] } {
  const store = {
    entries: [] as Uint8Array[],
    load: async () => [...store.entries],
    append: async (update: Uint8Array) => {
      store.entries.push(update);
    },
    replace: async (state: Uint8Array) => {
      store.entries = [state];
    },
    clear: async () => {
      store.entries = [];
    },
  };
  return store;
}
