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

/** A connection as the room sees it. `clients` are the Yjs client ids it has shown presence for. */
export interface Peer {
  readonly identity: Identity;
  readonly clients: Set<number>;
  send(data: Uint8Array): void;
  close(code: number, reason: string): void;
  /** Called when the peer claims a new client id, so a host can remember it across restarts. */
  claimed?(): void;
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
const LOADING = Symbol('loading');

function message(type: number, write: (encoder: encoding.Encoder) => void) {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, type);
  write(encoder);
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
  private loading: Promise<void> | null = null;
  private removed = false;

  constructor(storage: RoomStorage, now: () => number = Date.now) {
    this.storage = storage;
    this.now = now;
    this.doc = new Y.Doc();
    this.awareness = new awarenessProtocol.Awareness(this.doc);
    // The library checks presence on a timer every few seconds. On Cloudflare a pending timer keeps a Durable
    // Object from hibernating, and every second it cannot is billed: the room stayed awake, and was paid for,
    // as long as anyone anywhere had it open. Presence gone quiet is left out when it is sent instead.
    clearInterval(this.awareness._checkInterval);
    // The server shows no presence of its own.
    this.awareness.setLocalState(null);
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === LOADING) return;
      this.queue(update);
      const data = message(MESSAGE_SYNC, (encoder) => syncProtocol.writeUpdate(encoder, update));
      for (const peer of this.peers) if (peer !== origin && this.current(peer)) peer.send(data);
    });
    this.awareness.on('update', ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }) => {
      const changed = [...added, ...updated, ...removed];
      if (!changed.length) return;
      const data = message(MESSAGE_AWARENESS, (encoder) => encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(this.awareness, changed)));
      // Everyone hears it, the sender too: the client counts that as the connection being alive.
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
   * A new connection. `greet` sends the server's state first; a host that wakes from rest greets the
   * connections it already had too, so each client sends back anything the server missed.
   */
  join(peer: Peer, { greet = true } = {}) {
    this.peers.add(peer);
    for (const client of peer.clients) this.owners.set(client, peer);
    if (!greet) return;
    peer.send(message(MESSAGE_SYNC, (encoder) => syncProtocol.writeSyncStep1(encoder, this.doc)));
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
    if (peer.identity.expires * 1000 > this.now()) return true;
    peer.close(CLOSE_EXPIRED, 'expired');
    return false;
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
      if (update) awarenessProtocol.applyAwarenessUpdate(this.awareness, update, peer);
    } else if (type === MESSAGE_QUERY_AWARENESS) {
      const present = this.present();
      peer.send(message(MESSAGE_AWARENESS, (encoder) => encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(this.awareness, present))));
    }
  }

  /**
   * Clients whose presence is current. Each client renews its own every 15 seconds; one not heard from within
   * the library's timeout (30 seconds) has gone quiet, and its own browser has already dropped it for others.
   */
  private present(): number[] {
    const now = Date.now();
    return [...this.awareness.getStates().keys()].filter((client) => {
      const meta = this.awareness.meta.get(client);
      return meta !== undefined && now - meta.lastUpdated < awarenessProtocol.outdatedTimeout;
    });
  }

  /**
   * Presence a connection may set: only for its own client ids (the first connection to show an id owns
   * it), and always under the name and id the app vouched for.
   */
  private ownStates(peer: Peer, update: Uint8Array): Uint8Array | null {
    const decoder = decoding.createDecoder(update);
    const count = decoding.readVarUint(decoder);
    const kept: [number, number, string][] = [];
    let claimed = false;
    for (let k = 0; k < count; k += 1) {
      const client = decoding.readVarUint(decoder);
      const clock = decoding.readVarUint(decoder);
      const state = JSON.parse(decoding.readVarString(decoder)) as Record<string, unknown> | null;
      const owner = this.owners.get(client);
      if (owner && owner !== peer) continue;
      if (!owner) {
        this.owners.set(client, peer);
        peer.clients.add(client);
        claimed = true;
      }
      const stamped = state === null ? null : { ...state, user: { id: peer.identity.userId, name: peer.identity.name } };
      kept.push([client, clock, JSON.stringify(stamped)]);
    }
    if (claimed && peer.claimed) peer.claimed();
    if (!kept.length) return null;
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, kept.length);
    for (const [client, clock, state] of kept) {
      encoding.writeVarUint(encoder, client);
      encoding.writeVarUint(encoder, clock);
      encoding.writeVarString(encoder, state);
    }
    return encoding.toUint8Array(encoder);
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
      await this.storage.append(update);
      this.entries += 1;
      if (this.entries > COMPACT_AFTER) await this.writeSnapshot();
    });
    return this.flushing;
  }

  async compact(): Promise<void> {
    await this.flush();
    this.flushing = this.flushing.then(() => (this.removed || this.entries <= 1 ? undefined : this.writeSnapshot()));
    return this.flushing;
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
