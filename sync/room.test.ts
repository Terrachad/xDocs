import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { CLOSE_EXPIRED, CLOSE_GONE, ENTRY_BYTES, MESSAGE_AWARENESS, MESSAGE_SYNC, memoryStorage, SyncRoom, type Identity, type Peer, type Presence, type Role } from './room';

const SERVER = 'server';
const later = () => Math.floor(Date.now() / 1000) + 600;

function frame(type: number, write: (encoder: encoding.Encoder) => void) {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, type);
  write(encoder);
  return encoding.toUint8Array(encoder);
}

/** A client the way a browser is one: a document, presence, and the standard protocol over a pretend socket. */
function connect(first: SyncRoom, name: string, role: Role, expires = later()) {
  // The room this client talks to; a test can hand the connection over to another, as after a rest.
  let room = first;
  const doc = new Y.Doc();
  const awareness = new awarenessProtocol.Awareness(doc);
  awareness.setLocalState(null);
  let closed: number | null = null;
  let heard = 0;
  // What a host keeps with the connection through a rest: the client ids and their presence.
  let kept: { clients: number[]; presence: Presence[] } = { clients: [], presence: [] };
  const identity: Identity = { userId: `id-${name}`, name, role, expires };
  const makePeer = (clients: number[]): Peer => ({
    identity,
    clients: new Set(clients),
    send(data) {
      const decoder = decoding.createDecoder(data);
      const type = decoding.readVarUint(decoder);
      if (type === MESSAGE_SYNC) {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_SYNC);
        syncProtocol.readSyncMessage(decoder, encoder, doc, SERVER);
        if (encoding.length(encoder) > 1) room.receive(peer, encoding.toUint8Array(encoder));
      } else if (type === MESSAGE_AWARENESS) {
        heard += 1;
        awarenessProtocol.applyAwarenessUpdate(awareness, decoding.readVarUint8Array(decoder), SERVER);
      }
    },
    close(code) {
      closed = code;
    },
    remember(presence) {
      kept = { clients: [...peer.clients], presence };
    },
  });
  let peer = makePeer([]);
  doc.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin !== SERVER) room.receive(peer, frame(MESSAGE_SYNC, (encoder) => syncProtocol.writeUpdate(encoder, update)));
  });
  room.join(peer);
  room.receive(peer, frame(MESSAGE_SYNC, (encoder) => syncProtocol.writeSyncStep1(encoder, doc)));
  const present = (state: Record<string, unknown> | null, clientId = doc.clientID) => {
    if (clientId === doc.clientID) awareness.setLocalState(state);
    const update = clientId === doc.clientID ? awarenessProtocol.encodeAwarenessUpdate(awareness, [clientId]) : forged(clientId, state);
    room.receive(peer, frame(MESSAGE_AWARENESS, (encoder) => encoding.writeVarUint8Array(encoder, update)));
  };
  /** A new connection from the same tab, the way the browser makes one: presence announced with its clock moved on. */
  const reconnect = () => {
    peer = makePeer([]);
    room.join(peer);
    room.receive(peer, frame(MESSAGE_SYNC, (encoder) => syncProtocol.writeSyncStep1(encoder, doc)));
    const own = awareness.meta.get(doc.clientID);
    if (own) awareness.meta.set(doc.clientID, { clock: own.clock + 1, lastUpdated: own.lastUpdated });
    const update = awarenessProtocol.encodeAwarenessUpdate(awareness, [doc.clientID]);
    room.receive(peer, frame(MESSAGE_AWARENESS, (encoder) => encoding.writeVarUint8Array(encoder, update)));
  };
  /** The room rested and woke as `next`: the connection comes back as the host kept it. */
  const moveTo = (next: SyncRoom) => {
    room = next;
    peer = makePeer(kept.clients);
    next.join(peer, { woke: true, presence: kept.presence });
  };
  return {
    doc,
    awareness,
    get peer() {
      return peer;
    },
    present,
    reconnect,
    moveTo,
    closed: () => closed,
    heard: () => heard,
    text: () => doc.getText('t').toString(),
  };
}

/** A presence update claiming someone else's client id. */
function forged(clientId: number, state: unknown) {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, 1);
  encoding.writeVarUint(encoder, clientId);
  encoding.writeVarUint(encoder, 99);
  encoding.writeVarString(encoder, JSON.stringify(state));
  return encoding.toUint8Array(encoder);
}

describe('a live room', () => {
  it('keeps two people in step, and its document outlives the room', async () => {
    const storage = memoryStorage();
    const room = new SyncRoom(storage);
    await room.load();
    const a = connect(room, 'Ada', 'edit');
    const b = connect(room, 'Bea', 'owner');
    a.doc.getText('t').insert(0, 'Hello');
    b.doc.getText('t').insert(5, ' there');
    expect(a.text()).toBe('Hello there');
    expect(b.text()).toBe('Hello there');
    await room.flush();
    const again = new SyncRoom(storage);
    await again.load();
    expect(again.doc.getText('t').toString()).toBe('Hello there');
    // Someone joining later gets everything at once.
    const c = connect(again, 'Cy', 'view');
    expect(c.text()).toBe('Hello there');
  });

  it('never takes changes from people who may only view or comment', async () => {
    const room = new SyncRoom(memoryStorage());
    await room.load();
    const owner = connect(room, 'Ada', 'owner');
    owner.doc.getText('t').insert(0, 'Kept');
    for (const role of ['view', 'comment'] as const) {
      const reader = connect(room, role, role);
      expect(reader.text()).toBe('Kept');
      reader.doc.getText('t').insert(0, 'Sneaked ');
      expect(room.doc.getText('t').toString()).toBe('Kept');
      expect(owner.text()).toBe('Kept');
    }
  });

  it('keeps no timer running, so the host can rest between messages', async () => {
    vi.useFakeTimers();
    try {
      const room = new SyncRoom(memoryStorage());
      await room.load();
      expect(vi.getTimerCount()).toBe(0);
      const peer: Peer = { identity: { userId: 'id-Ada', name: 'Ada', role: 'edit', expires: later() }, clients: new Set(), send() {}, close() {} };
      room.join(peer);
      room.receive(peer, frame(MESSAGE_AWARENESS, (encoder) => encoding.writeVarUint8Array(encoder, forged(7, { cursor: { x: 1, y: 1 } }))));
      expect(vi.getTimerCount()).toBe(0);
      // An edit is written out shortly after, and then nothing is left waiting.
      const edit = new Y.Doc();
      edit.getText('t').insert(0, 'Hi');
      room.receive(peer, frame(MESSAGE_SYNC, (encoder) => syncProtocol.writeUpdate(encoder, Y.encodeStateAsUpdate(edit))));
      expect(vi.getTimerCount()).toBe(1);
      await vi.runAllTimersAsync();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('tells a newcomer about everyone still connected, however long they have been quiet', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const room = new SyncRoom(memoryStorage());
      await room.load();
      const a = connect(room, 'Ada', 'edit');
      a.present({ cursor: { x: 1, y: 2 } });
      // Clients no longer renew presence on a clock: an hour of quiet is just a quiet hour.
      vi.setSystemTime(Date.now() + 60 * 60_000);
      const b = connect(room, 'Bea', 'edit');
      expect(b.awareness.getStates().get(a.doc.clientID)).toEqual({ cursor: { x: 1, y: 2 }, user: { id: 'id-Ada', name: 'Ada' } });
      // Once her connection goes, so does she, for those here and anyone who comes after.
      room.leave(a.peer);
      expect(b.awareness.getStates().has(a.doc.clientID)).toBe(false);
      const c = connect(room, 'Cy', 'edit');
      expect(c.awareness.getStates().has(a.doc.clientID)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows a tab again when it reconnects, and never hands its id to whoever passed on its departure', async () => {
    const room = new SyncRoom(memoryStorage());
    await room.load();
    const a = connect(room, 'Ada', 'edit');
    const b = connect(room, 'Bea', 'edit');
    a.present({ cursor: null });
    b.present({ cursor: null });
    room.leave(a.peer);
    expect(b.awareness.getStates().has(a.doc.clientID)).toBe(false);
    // The stock client passes on what it hears: Ada's departure, and a late move of hers.
    b.present(null, a.doc.clientID);
    b.present({ cursor: { x: 9, y: 9 } }, a.doc.clientID);
    expect(b.awareness.getStates().has(a.doc.clientID)).toBe(false);
    // Ada's tab connects again and, without moving, is shown again under her own name.
    a.reconnect();
    expect(b.awareness.getStates().get(a.doc.clientID)).toEqual({ cursor: null, user: { id: 'id-Ada', name: 'Ada' } });
    const c = connect(room, 'Cy', 'edit');
    expect(c.awareness.getStates().get(a.doc.clientID)).toEqual({ cursor: null, user: { id: 'id-Ada', name: 'Ada' } });
  });

  it("moves an id to the same person's new connection when the old one has not closed yet", async () => {
    const room = new SyncRoom(memoryStorage());
    await room.load();
    const a = connect(room, 'Ada', 'edit');
    const b = connect(room, 'Bea', 'edit');
    a.present({ cursor: { x: 1, y: 1 } });
    const old = a.peer;
    a.reconnect();
    a.present({ cursor: { x: 2, y: 2 } });
    expect(b.awareness.getStates().get(a.doc.clientID)).toMatchObject({ cursor: { x: 2, y: 2 } });
    // The old connection closing at last does not take her away.
    room.leave(old);
    expect(b.awareness.getStates().get(a.doc.clientID)).toMatchObject({ cursor: { x: 2, y: 2 } });
  });

  it('keeps presence through a rest without sending it again, and still clears it when someone leaves', async () => {
    const storage = memoryStorage();
    const room = new SyncRoom(storage);
    await room.load();
    const a = connect(room, 'Ada', 'edit');
    const b = connect(room, 'Bea', 'view');
    a.present({ cursor: { x: 4, y: 2 }, call: 'call-ada' });
    b.present({ cursor: null });
    const woken = new SyncRoom(storage);
    await woken.load();
    const heardBefore = b.heard();
    a.moveTo(woken);
    b.moveTo(woken);
    // Waking sends nobody presence they already have.
    expect(b.heard()).toBe(heardBefore);
    // A newcomer after the rest is shown both, under the names their notes vouch for.
    const c = connect(woken, 'Cy', 'edit');
    expect(c.awareness.getStates().get(a.doc.clientID)).toEqual({ cursor: { x: 4, y: 2 }, call: 'call-ada', user: { id: 'id-Ada', name: 'Ada' } });
    expect(c.awareness.getStates().get(b.doc.clientID)).toEqual({ cursor: null, user: { id: 'id-Bea', name: 'Bea' } });
    // Ada's ids stay hers after the rest: nobody else may speak for them.
    c.present({ cursor: { x: 0, y: 0 } }, a.doc.clientID);
    expect(b.awareness.getStates().get(a.doc.clientID)).toMatchObject({ cursor: { x: 4, y: 2 } });
    // She leaves while the room is awake again: everyone still here sees her go.
    woken.leave(a.peer);
    expect(b.awareness.getStates().has(a.doc.clientID)).toBe(false);
    expect(c.awareness.getStates().has(a.doc.clientID)).toBe(false);
  });

  it('puts the vouched-for name on presence, and lets nobody speak for someone else', async () => {
    const room = new SyncRoom(memoryStorage());
    await room.load();
    const a = connect(room, 'Ada', 'edit');
    const b = connect(room, 'Bea', 'comment');
    const heardBefore = a.heard();
    a.present({ cursor: { x: 1, y: 2 }, user: { id: 'id-Bea', name: 'Someone else' } });
    expect(b.awareness.getStates().get(a.doc.clientID)).toEqual({ cursor: { x: 1, y: 2 }, user: { id: 'id-Ada', name: 'Ada' } });
    // Ada hears her own presence back too, which is how her client knows the connection is alive.
    expect(a.heard()).toBe(heardBefore + 1);
    b.present({ cursor: { x: 5, y: 5 } });
    a.present({ cursor: { x: 0, y: 0 }, user: { name: 'Bea' } }, b.doc.clientID);
    expect(a.awareness.getStates().get(b.doc.clientID)).toEqual({ cursor: { x: 5, y: 5 }, user: { id: 'id-Bea', name: 'Bea' } });
    room.leave(a.peer);
    expect(b.awareness.getStates().has(a.doc.clientID)).toBe(false);
  });

  it('closes a connection whose note has ended, and everyone once the surface is deleted', async () => {
    let now = Date.now();
    const storage = memoryStorage();
    const room = new SyncRoom(storage, () => now);
    await room.load();
    const a = connect(room, 'Ada', 'edit', Math.floor(now / 1000) + 60);
    const b = connect(room, 'Bea', 'edit');
    a.doc.getText('t').insert(0, 'x');
    await room.flush();
    now += 61_000;
    a.doc.getText('t').insert(1, 'y');
    expect(a.closed()).toBe(CLOSE_EXPIRED);
    expect(room.doc.getText('t').toString()).toBe('x');
    await room.remove();
    expect(b.closed()).toBe(CLOSE_GONE);
    expect(storage.entries).toEqual([]);
  });

  it("closes someone's connections when their access changes, and takes nothing more from them", async () => {
    const room = new SyncRoom(memoryStorage());
    await room.load();
    const a = connect(room, 'Ada', 'edit');
    const b = connect(room, 'Bea', 'edit');
    a.doc.getText('t').insert(0, 'x');
    room.recheck('id-Ada');
    expect(a.closed()).toBe(CLOSE_EXPIRED);
    expect(b.closed()).toBeNull();
    a.doc.getText('t').insert(1, 'y');
    expect(room.doc.getText('t').toString()).toBe('x');
    b.doc.getText('t').insert(1, 'z');
    expect(room.doc.getText('t').toString()).toBe('xz');
  });

  it('writes edits in batches, then one snapshot in their place', async () => {
    const storage = memoryStorage();
    const room = new SyncRoom(storage);
    await room.load();
    const a = connect(room, 'Ada', 'edit');
    for (let k = 0; k < 130; k += 1) {
      a.doc.getText('t').insert(k, 'a');
      await room.flush();
    }
    expect(storage.entries.length).toBeLessThan(130);
    room.leave(a.peer);
    await room.compact();
    expect(storage.entries).toHaveLength(1);
    const again = new SyncRoom(storage);
    await again.load();
    expect(again.doc.getText('t').toString()).toBe('a'.repeat(130));
  });

  it('after a rest, greets the connections it kept, which send back what was never written out', async () => {
    const storage = memoryStorage();
    const room = new SyncRoom(storage);
    await room.load();
    const a = connect(room, 'Ada', 'edit');
    const b = connect(room, 'Bea', 'edit');
    a.doc.getText('t').insert(0, 'Written');
    await room.flush();
    // This edit reaches the room but the room rests before writing it out.
    a.doc.getText('t').insert(7, ' and not yet');
    const woken = new SyncRoom(storage);
    await woken.load();
    expect(woken.doc.getText('t').toString()).toBe('Written');
    a.moveTo(woken);
    b.moveTo(woken);
    expect(woken.doc.getText('t').toString()).toBe('Written and not yet');
    b.doc.getText('t').insert(0, '> ');
    expect(a.text()).toBe('> Written and not yet');
  });
});

describe('a room whose storage fails', () => {
  it('keeps a batch storage turned down and writes it on the next try, and keeps saving after that', async () => {
    const storage = memoryStorage();
    const append = storage.append;
    let refuse = 1;
    storage.append = async (update) => {
      if (refuse > 0) {
        refuse -= 1;
        throw new Error('storage unavailable');
      }
      await append(update);
    };
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const room = new SyncRoom(storage);
    await room.load();
    const a = connect(room, 'Ada', 'edit');
    a.doc.getText('t').insert(0, 'First');
    await room.flush();
    expect(storage.entries).toHaveLength(0);
    a.doc.getText('t').insert(5, ' and second');
    await room.flush();
    const again = new SyncRoom(storage);
    await again.load();
    expect(again.doc.getText('t').toString()).toBe('First and second');
    quiet.mockRestore();
  });

  it('writes an edit too big for one entry as a snapshot in parts', async () => {
    const storage = memoryStorage();
    const room = new SyncRoom(storage);
    await room.load();
    const a = connect(room, 'Ada', 'edit');
    a.doc.getText('t').insert(0, 'x'.repeat(ENTRY_BYTES + 10));
    await room.flush();
    const again = new SyncRoom(storage);
    await again.load();
    expect(again.doc.getText('t').length).toBe(ENTRY_BYTES + 10);
  });

  it('keeps its log when a snapshot fails, and loses nothing', async () => {
    const storage = memoryStorage();
    storage.replace = async () => {
      throw new Error('storage unavailable');
    };
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const room = new SyncRoom(storage);
    await room.load();
    const a = connect(room, 'Ada', 'edit');
    for (let k = 0; k < 125; k += 1) {
      a.doc.getText('t').insert(k, 'a');
      await room.flush();
    }
    a.doc.getText('t').insert(0, 'b');
    await room.flush();
    const again = new SyncRoom(storage);
    await again.load();
    expect(again.doc.getText('t').toString()).toBe('b' + 'a'.repeat(125));
    quiet.mockRestore();
  });
});
