// The sync server on Cloudflare: one Durable Object per surface, holding its live room.
//
// A Durable Object is billed for every second it is awake and unable to hibernate, and the free plan has a
// daily allowance, so a room sleeps whenever nobody is doing anything:
// - Connections use the WebSocket Hibernation API, and nothing here sets a timer while a room is quiet.
// - Open tabs check the connection with a "ping" that Cloudflare answers itself, without waking the room.
// - Presence is never renewed on a clock; it is kept with each connection through a rest.
// - Notes are checked before a room is reached, so an ended or forged note never wakes one.
// Locally the same code runs under `wrangler dev`.

import { DurableObject } from 'cloudflare:workers';
import { CLOSE_OUTDATED, isRoomName, readToken, SYNC_VERSION } from '../src/lib/sync-token';
import { CLOSE_EXPIRED, ENTRY_BYTES, SyncRoom, type Peer, type Presence, type Role, type RoomStorage } from './room';

interface Env {
  ROOMS: DurableObjectNamespace<SurfaceRoom>;
  SYNC_SECRET: string;
}

/**
 * What a connection carries through a rest: who it is, what it may do, its client ids and their presence, and
 * the version of the browser code it came from (none before versions were sent).
 */
type Attachment = { u: string; n: string; r: Role; e: number; c: number[]; p?: Presence[]; v?: string };

/** Close code for a note that is not for this room. */
const CLOSE_WRONG_ROOM = 4403;
/** Close code for a connection that stopped answering; the client reconnects if it is still there. */
const CLOSE_QUIET = 4000;
/** What a client sends to check its connection, and what Cloudflare answers for the room (sync-client.ts). */
const PING = 'ping';
const PONG = 'pong';
/**
 * A connection with no ping and no message for this long is gone (a closed laptop, a dropped network). Clients
 * ping every 30 seconds, and a background tab's timers may run only once a minute.
 */
const QUIET_MS = 3 * 60_000;
/** A room awake for other reasons looks for connections gone quiet at most this often. */
const SWEEP_EVERY_MS = 30_000;
/** Cloudflare keeps at most 2,048 bytes with a connection; presence is left out past this many characters. */
const ATTACHMENT_CHARS = 1_500;
/** Stored values stay well under Cloudflare's 8 MB per key and value. */
const CHUNK_BYTES = ENTRY_BYTES;
/** Keys per storage call, under Cloudflare's 128. */
const KEYS_PER_CALL = 100;
const MIN_SECRET = 32;
/** The subprotocol the client asks for; the server answers with it alone, never echoing the note. */
const PROTOCOL = 'xdocs';

const logKey = (n: number) => `log:${String(n).padStart(10, '0')}`;

function inGroups<T>(list: T[], size: number): T[][] {
  const groups: T[][] = [];
  for (let k = 0; k < list.length; k += size) groups.push(list.slice(k, k + size));
  return groups;
}

/** A room's document in the object's own storage: a snapshot in chunks, and a log of updates since. */
function objectStorage(storage: DurableObjectStorage): RoomStorage {
  let next = 0;
  return {
    async load() {
      const meta = (await storage.get<{ chunks: number }>('meta')) ?? { chunks: 0 };
      const updates: Uint8Array[] = [];
      if (meta.chunks) {
        const keys = Array.from({ length: meta.chunks }, (_, k) => `snap:${k}`);
        const parts: Uint8Array[] = [];
        for (const group of inGroups(keys, KEYS_PER_CALL)) {
          const found = await storage.get<Uint8Array>(group);
          for (const key of group) parts.push(found.get(key) ?? new Uint8Array());
        }
        const whole = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
        let at = 0;
        for (const part of parts) {
          whole.set(part, at);
          at += part.length;
        }
        updates.push(whole);
      }
      const log = await storage.list<Uint8Array>({ prefix: 'log:' });
      for (const [key, update] of log) {
        updates.push(update);
        next = Math.max(next, Number(key.slice(4)));
      }
      return updates;
    },
    async append(update) {
      next += 1;
      await storage.put(logKey(next), update);
    },
    async replace(state) {
      // The snapshot goes in first; the log it replaces goes after. Applying an update twice changes
      // nothing in Yjs, so a stop between the two loses nothing.
      const chunks: Record<string, Uint8Array> = {};
      let count = 0;
      for (let at = 0; at < state.length || count === 0; at += CHUNK_BYTES) {
        chunks[`snap:${count}`] = state.slice(at, at + CHUNK_BYTES);
        count += 1;
      }
      for (const group of inGroups(Object.entries(chunks), KEYS_PER_CALL)) await storage.put(Object.fromEntries(group));
      await storage.put('meta', { chunks: count });
      const old = [...(await storage.list({ prefix: 'log:' })).keys()];
      for (const group of inGroups(old, KEYS_PER_CALL)) await storage.delete(group);
    },
    async clear() {
      next = 0;
      await storage.deleteAll();
    },
  };
}

/** The note a request carries: browsers send it as the WebSocket's second subprotocol, the app as a bearer token. */
function noteOf(request: Request): string {
  // Browsers cannot set headers on a WebSocket, so the note comes as its second subprotocol ("xdocs", then
  // the note); the app's own requests carry it as a bearer token.
  const offered = (request.headers.get('sec-websocket-protocol') ?? '').split(',').map((part) => part.trim());
  return offered[0] === PROTOCOL ? (offered[1] ?? '') : (request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '');
}

type Claims = Awaited<ReturnType<typeof readToken>>;

/** Why a request may not reach a room, or null when it may. */
function refusal(request: Request, room: string, note: string, claims: Claims): { status: number; code: number; reason: string } | null {
  // The app's own requests: DELETE removes a room, POST asks it to recheck someone's access.
  if (request.method === 'DELETE' || request.method === 'POST') {
    if (claims && claims.r === 'admin' && claims.s === room) return null;
    const reason = !note ? 'no note' : !claims ? 'note not valid' : claims.r !== 'admin' ? 'not the app' : 'another room';
    return { status: 403, code: 0, reason: `Not allowed: ${reason}` };
  }
  if (request.headers.get('upgrade') !== 'websocket') return { status: 426, code: 0, reason: 'Expected a WebSocket' };
  // A tab running older code renewed its presence every 15 seconds, which kept its room awake: it is told to
  // reload, whatever its note.
  if (new URL(request.url).searchParams.get('v') !== SYNC_VERSION) return { status: 101, code: CLOSE_OUTDATED, reason: 'outdated' };
  if (!claims || claims.r === 'admin') return { status: 101, code: CLOSE_EXPIRED, reason: 'not allowed' };
  if (claims.s !== room) return { status: 101, code: CLOSE_WRONG_ROOM, reason: 'not allowed' };
  return null;
}

/**
 * A refused WebSocket still gets a socket, closed with a code the client takes as final: it then asks the app
 * for a new note instead of retrying the old one. `accept` hands the socket over: the plain one in the Worker,
 * the hibernating one in a room, where the plain kind would keep the room from ever resting.
 */
function refused({ status, code, reason }: { status: number; code: number; reason: string }, accept: (socket: WebSocket) => void): Response {
  if (status !== 101) return new Response(reason, { status });
  const pair = new WebSocketPair();
  const [client, server] = [pair[0], pair[1]];
  accept(server);
  server.close(code, reason);
  return new Response(null, { status: 101, webSocket: client, headers: { 'sec-websocket-protocol': PROTOCOL } });
}

export class SurfaceRoom extends DurableObject<Env> {
  private room: SyncRoom;
  private readonly peers = new WeakMap<WebSocket, Peer>();
  /** When each connection last sent a message while the room was awake. */
  private readonly heard = new WeakMap<WebSocket, number>();
  private readonly wokeAt = Date.now();
  private sweptAt = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Cloudflare answers a client's ping itself: an open tab can check its connection without waking the room.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
    this.room = new SyncRoom(objectStorage(ctx.storage));
    void ctx.blockConcurrencyWhile(async () => {
      await this.room.load();
      // Connections kept through a rest come back as they were, with their presence. Each is sent the
      // room's state, so a client sends back anything the room had not written out.
      const kept = ctx.getWebSockets();
      for (const socket of kept) {
        const peer = this.peerFor(socket);
        const carried = socket.deserializeAttachment() as Attachment | null;
        if (peer) this.room.join(peer, { woke: true, presence: carried?.p ?? [] });
      }
      if (kept.length) console.log(JSON.stringify({ event: 'room-woke', connections: kept.length }));
    });
  }

  /** The room's view of a connection; none for a refused one, and none for one from older browser code, which is closed. */
  private peerFor(socket: WebSocket): Peer | null {
    const known = this.peers.get(socket);
    if (known) return known;
    const carried = socket.deserializeAttachment() as Attachment | null;
    if (!carried) return null;
    if (carried.v !== SYNC_VERSION) {
      try {
        socket.close(CLOSE_OUTDATED, 'outdated');
      } catch {
        // Already closed.
      }
      return null;
    }
    const peer: Peer = {
      identity: { userId: carried.u, name: carried.n, role: carried.r, expires: carried.e },
      clients: new Set(carried.c),
      send(data) {
        try {
          socket.send(data);
        } catch {
          // A socket that is closing takes nothing more.
        }
      },
      close(code, reason) {
        try {
          socket.close(code, reason);
        } catch {
          // Already closed.
        }
      },
      remember(presence) {
        const next: Attachment = { ...carried, c: [...peer.clients], p: presence };
        if (JSON.stringify(next).length > ATTACHMENT_CHARS) next.p = [];
        try {
          socket.serializeAttachment(next);
        } catch {
          // Closed meanwhile.
        }
      },
    };
    this.peers.set(socket, peer);
    return peer;
  }

  /**
   * Closes connections gone quiet, so nobody is shown as here who left without saying so. It runs only when the
   * room is awake anyway. A client's last ping is known even after a rest; one that has not pinged since it
   * connected is counted from its last message, or from when the room woke.
   */
  private sweep() {
    const now = Date.now();
    if (now - this.sweptAt < SWEEP_EVERY_MS) return;
    this.sweptAt = now;
    for (const socket of this.ctx.getWebSockets()) {
      const pinged = this.ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime();
      const last = Math.max(pinged ?? this.wokeAt, this.heard.get(socket) ?? 0);
      if (now - last < QUIET_MS) continue;
      const peer = this.peerFor(socket);
      if (peer) this.room.leave(peer);
      try {
        socket.close(CLOSE_QUIET, 'quiet');
      } catch {
        // Already closed.
      }
    }
  }

  async fetch(request: Request): Promise<Response> {
    const room = new URL(request.url).pathname.split('/').pop() ?? '';
    const note = noteOf(request);
    const claims = await readToken(note, this.env.SYNC_SECRET);
    // The Worker already turned these away; this holds even if something reaches the room another way.
    const no = refusal(request, room, note, claims);
    if (no) return refused(no, (socket) => this.ctx.acceptWebSocket(socket));

    if (request.method === 'DELETE') {
      await this.room.remove();
      this.room = new SyncRoom(objectStorage(this.ctx.storage));
      await this.room.load();
      return new Response(null, { status: 204 });
    }
    if (request.method === 'POST') {
      const body = (await request.json().catch(() => null)) as { recheck?: unknown } | null;
      if (typeof body?.recheck !== 'string') return new Response('Nothing to do', { status: 400 });
      this.room.recheck(body.recheck);
      return new Response(null, { status: 204 });
    }
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    const attachment: Attachment = { u: claims!.u, n: claims!.n, r: claims!.r as Role, e: claims!.e, c: [], v: SYNC_VERSION };
    server.serializeAttachment(attachment);
    this.heard.set(server, Date.now());
    this.sweep();
    this.room.join(this.peerFor(server)!);
    return new Response(null, { status: 101, webSocket: client, headers: { 'sec-websocket-protocol': PROTOCOL } });
  }

  async webSocketMessage(socket: WebSocket, message: ArrayBuffer | string) {
    this.heard.set(socket, Date.now());
    this.sweep();
    const peer = this.peerFor(socket);
    if (typeof message === 'string' || !peer) return;
    this.room.receive(peer, new Uint8Array(message));
  }

  async webSocketClose(socket: WebSocket, code: number, reason: string) {
    const peer = this.peerFor(socket);
    if (peer) this.room.leave(peer);
    try {
      socket.close(code, reason);
    } catch {
      // Already closed.
    }
  }

  async webSocketError(socket: WebSocket) {
    const peer = this.peerFor(socket);
    if (peer) this.room.leave(peer);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/health') return new Response('ok');
    const match = url.pathname.match(/^\/rooms\/([^/]+)$/);
    if (!match || !isRoomName(match[1]!)) return new Response('Not found', { status: 404 });
    // Never run with a missing or short secret: anyone could sign their own way in.
    if (!env.SYNC_SECRET || env.SYNC_SECRET.length < MIN_SECRET) return new Response('The sync server has no secret set', { status: 500 });
    // A request a room would refuse is answered here, so an ended or forged note never wakes one.
    const note = noteOf(request);
    const no = refusal(request, match[1]!, note, await readToken(note, env.SYNC_SECRET));
    if (no) return refused(no, (socket) => socket.accept());
    const room = env.ROOMS.get(env.ROOMS.idFromName(match[1]!));
    return room.fetch(request);
  },
} satisfies ExportedHandler<Env>;
