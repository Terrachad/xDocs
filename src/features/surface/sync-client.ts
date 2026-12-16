// Opening a surface's live room on the sync server: a note from the app first, then the standard Yjs
// connection, which reconnects by itself. When the server ends a note, a new one is fetched; when the
// surface is gone, or access was taken away or changed, the surface is told.
//
// Someone who may write keeps a copy of the surface in this browser (IndexedDB), opened before the connection:
// edits made while cut off outlive a reload or a closed tab, and go to the room on the next connection.
//
// A room on the server is billed for every second it is awake, so an open tab that nobody is using sends
// nothing that would wake it. The library's own clocks are stopped: it would renew this tab's presence every
// 15 seconds and drop a connection that heard nothing for 30. Presence instead lasts as long as the
// connection (the server clears it when a connection ends), and the connection is checked with a ping
// that the server's host answers without waking the room.

import * as encoding from 'lib0/encoding';
import * as awarenessProtocol from 'y-protocols/awareness';
import { IndexeddbPersistence } from 'y-indexeddb';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';
import { copyName, forgetCopiesOf, forgetCopy } from '@/lib/device-copies';
import { CLOSE_OUTDATED, SYNC_VERSION } from '@/lib/sync-token';
import { yjsStore, type SurfaceStore } from './store';

/** Codes the sync server closes with (sync/room.ts). */
const CLOSE_EXPIRED = 4401;
const CLOSE_GONE = 4404;
/** How long the first sync may take before the surface says it could not connect. */
const FIRST_SYNC_MS = 20_000;
/** The subprotocol the sync server answers with (sync/worker.ts). */
const PROTOCOL = 'xdocs';
/** The protocol's presence message (sync/room.ts). */
const MESSAGE_AWARENESS = 1;
/** The connection check, answered by the server's host without waking the room (sync/worker.ts). */
const PING = 'ping';
/** How often an open connection is checked. The server drops one it has not heard from in three minutes. */
const PING_EVERY_MS = 30_000;
/** A ping unanswered for this long means the connection is gone: it is dropped and made again. */
const PONG_WITHIN_MS = 20_000;
/** Waits between tries for a new note while the app cannot be reached. */
const RENEW_FIRST_MS = 3_000;
const RENEW_MOST_MS = 60_000;
/** How long this browser's copy may take to open; past it, the surface opens without one. */
const COPY_WAIT_MS = 1500;

/** Why a room is given up: the surface was deleted, access was taken away or changed, the person was signed out, or the code is old. */
export type Lost = 'deleted' | 'no-access' | 'changed' | 'signed-out' | 'outdated';

type Note = { url: string; token: string; access: string; user: string; until: string | null };

const writes = (access: string) => access === 'owner' || access === 'edit';

async function note(surfaceId: string): Promise<Note> {
  const response = await fetch(`/api/surfaces/${encodeURIComponent(surfaceId)}/sync`, { cache: 'no-store' });
  // Signed out is told apart: the access may still be there, and so may edits kept for when they are back.
  if (response.status === 401) throw Object.assign(new Error('signed out'), { lost: 'signed-out' as Lost });
  if (response.status === 403) throw Object.assign(new Error('no access'), { lost: 'no-access' as Lost });
  if (!response.ok) throw new Error('offline');
  return response.json();
}

/** This browser's copy of the surface, with what it held already put into the document; null where none can be kept. */
async function keepCopy(name: string, doc: Y.Doc): Promise<IndexeddbPersistence | null> {
  if (typeof indexedDB === 'undefined') return null;
  const copy = new IndexeddbPersistence(name, doc);
  const opened = await Promise.race([
    copy.whenSynced.then(() => true),
    new Promise<false>((resolve) => window.setTimeout(() => resolve(false), COPY_WAIT_MS)),
  ]);
  if (opened) return copy;
  await copy.destroy().catch(() => {});
  return null;
}

type HeardSocket = WebSocket & { lastHeard: number };

/**
 * The browser's WebSocket, noting when anything last arrived. The server's answers to pings are text; they are
 * kept from the library, which reads every message as a Yjs one. Made on first use, since the server renders
 * this module too.
 */
function heardSocket(): typeof WebSocket {
  return class HeardWebSocket extends WebSocket {
    lastHeard = Date.now();
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
      // Listens before the library's own handler, which is set after the socket is made.
      this.addEventListener('message', (event) => {
        this.lastHeard = Date.now();
        if (typeof event.data === 'string') event.stopImmediatePropagation();
      });
    }
  };
}

export type Room = {
  store: SurfaceStore;
  leave: () => void;
  /** Whether edits are kept in this browser while cut off, so leaving the tab loses none. */
  keepsCopy: boolean;
  /** When this person's access, given for a call, runs out, as an ISO time; null when it is theirs for good. */
  until: string | null;
  /** Hears whether the connection to the sync server is up; edits made meanwhile wait in this tab. */
  onConnection: (listener: (connected: boolean) => void) => () => void;
};

/** `keep` is false for a surface opened only to be read once, as the original of a copy. */
export async function openRoom(surfaceId: string, onLost: (why: Lost) => void = () => {}, { keep = true } = {}): Promise<Room> {
  const first = await note(surfaceId).catch(async (error: { lost?: Lost }) => {
    // Closed to this person, or gone, since a copy was last kept here: the copy goes too.
    if (error.lost === 'no-access' || error.lost === 'deleted') await forgetCopiesOf(surfaceId);
    throw error;
  });
  const doc = new Y.Doc();
  const name = copyName(first.user, surfaceId);
  const copy = keep && writes(first.access) ? await keepCopy(name, doc) : null;
  // Lowered to view or comment since a copy was kept: its unsent edits must never go out, should they write again.
  if (keep && !writes(first.access)) void forgetCopy(name);
  // A copy that should no longer be here: the surface is gone, or its person may no longer write.
  const forget = async () => {
    if (!copy) return;
    await copy.destroy().catch(() => {});
    await forgetCopy(name);
  };
  // Tabs in one browser meet on the server like anyone else, so what is tested is what people get.
  // The note goes as a WebSocket subprotocol, so it never shows in an address or a request log. The version
  // lets the server turn away tabs still running older code.
  const provider = new WebsocketProvider(`${first.url}/rooms`, surfaceId, doc, {
    protocols: [PROTOCOL, first.token],
    params: { v: SYNC_VERSION },
    disableBc: true,
    WebSocketPolyfill: heardSocket(),
  });
  const { awareness } = provider;
  // The library's clocks: presence renewed every 15 seconds, and a connection dropped after 30 without a message.
  clearInterval(awareness._checkInterval);
  clearInterval(provider._checkInterval);
  // The library sends every presence change it hears, everyone else's too; the room keeps only a client's own,
  // so the rest only woke it. This tab sends its own presence alone.
  awareness.off('update', provider._awarenessUpdateHandler);
  const sendOwn = (_change: unknown, origin: unknown) => {
    const socket = provider.ws;
    if (origin !== 'local' || !provider.wsconnected || !socket || socket.readyState !== WebSocket.OPEN) return;
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
    encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(awareness, [doc.clientID]));
    socket.send(encoding.toUint8Array(encoder));
  };
  awareness.on('update', sendOwn);
  // Someone who left may come back with the same id and the clock they left at; forgetting their clock lets
  // them in again. That includes everyone, when this tab's own connection drops and is made again.
  const forgetLeavers = ({ removed }: { removed: number[] }) => {
    for (const client of removed) if (client !== doc.clientID) awareness.meta.delete(client);
  };
  awareness.on('update', forgetLeavers);
  let left = false;
  const connectionListeners = new Set<(connected: boolean) => void>();
  provider.on('status', ({ status }: { status: 'connected' | 'disconnected' | 'connecting' }) => {
    // Presence is announced once per connection, with a clock past any this tab used before, so the room and
    // everyone in it take it: a tab that has only just opened, or reconnected, shows without being renewed.
    if (status === 'connected') {
      const own = awareness.meta.get(doc.clientID);
      if (own) awareness.meta.set(doc.clientID, { clock: own.clock + 1, lastUpdated: own.lastUpdated });
    }
    for (const listener of connectionListeners) listener(status === 'connected');
  });

  // The connection check. A ping is sent on each round; one still unanswered a round later, and at least
  // PONG_WITHIN_MS old, means the connection died without closing (a closed laptop, a changed network).
  let pingedAt = 0;
  const check = () => {
    const socket = provider.ws as HeardSocket | null;
    if (left || !provider.wsconnected || !socket || socket.readyState !== WebSocket.OPEN) {
      pingedAt = 0;
      return;
    }
    if (pingedAt && socket.lastHeard < pingedAt) {
      if (Date.now() - pingedAt < PONG_WITHIN_MS) return;
      pingedAt = 0;
      provider.disconnect();
      provider.connect();
      return;
    }
    pingedAt = Date.now();
    socket.send(PING);
  };
  const checking = setInterval(check, PING_EVERY_MS);
  // Coming back to the tab or the network, the connection is checked straight away.
  let followUp = 0;
  const recheck = () => {
    if (document.visibilityState !== 'visible') return;
    check();
    window.clearTimeout(followUp);
    followUp = window.setTimeout(check, PONG_WITHIN_MS + 1000);
  };
  document.addEventListener('visibilitychange', recheck);
  window.addEventListener('online', recheck);

  // The room is gone for good: the surface is told, and so is the first sync if it is still waiting.
  let failFirst: ((why: Lost) => void) | null = null;
  const lose = (why: Lost) => {
    if (why === 'deleted' || why === 'no-access') void forget();
    failFirst?.(why);
    onLost(why);
  };

  // An ended note: a new one is fetched before connecting again, never the old one retried.
  let renewing = 0;
  let renewWait = RENEW_FIRST_MS;
  const renew = () => {
    note(surfaceId).then(
      async (next) => {
        if (left) return;
        // The owner changed what this person may do: the surface is made again for the new access.
        if (next.access !== first.access) {
          if (!writes(next.access)) await forget();
          lose('changed');
          return;
        }
        renewWait = RENEW_FIRST_MS;
        provider.protocols = [PROTOCOL, next.token];
        provider.connect();
      },
      (error: { lost?: Lost }) => {
        if (left) return;
        if (error.lost) {
          lose(error.lost);
          return;
        }
        // The app cannot be reached for now: ask again, less often each time.
        renewing = window.setTimeout(renew, renewWait);
        renewWait = Math.min(renewWait * 2, RENEW_MOST_MS);
      },
    );
  };
  provider.on('closed', (event: { code: number }) => {
    if (left) return;
    if (event.code === CLOSE_GONE) lose('deleted');
    else if (event.code === CLOSE_OUTDATED) lose('outdated');
    else if (event.code === CLOSE_EXPIRED) renew();
  });

  const leave = () => {
    left = true;
    clearInterval(checking);
    window.clearTimeout(followUp);
    window.clearTimeout(renewing);
    document.removeEventListener('visibilitychange', recheck);
    window.removeEventListener('online', recheck);
    awareness.off('update', sendOwn);
    awareness.off('update', forgetLeavers);
    provider.destroy();
    doc.destroy();
  };
  await new Promise<void>((resolve, reject) => {
    if (provider.synced) {
      resolve();
      return;
    }
    const timer = setTimeout(() => reject(new Error('the room did not answer')), FIRST_SYNC_MS);
    failFirst = (why) => {
      clearTimeout(timer);
      reject(Object.assign(new Error(why), { lost: why }));
    };
    provider.once('sync', () => {
      clearTimeout(timer);
      failFirst = null;
      resolve();
    });
  }).catch((error) => {
    leave();
    throw error;
  });
  return {
    store: yjsStore(doc, provider.awareness),
    leave,
    keepsCopy: Boolean(copy),
    until: first.until ?? null,
    onConnection: (listener) => {
      connectionListeners.add(listener);
      return () => connectionListeners.delete(listener);
    },
  };
}
