// The sync server on Cloudflare: one Durable Object per surface, holding its live room. Connections use
// the WebSocket Hibernation API, so a room that is quiet costs nothing while people keep it open.
// Locally the same code runs under `wrangler dev`.

import { DurableObject } from 'cloudflare:workers';
import { isRoomName, readToken } from '../src/lib/sync-token';
import { CLOSE_EXPIRED, SyncRoom, type Peer, type Role, type RoomStorage } from './room';

interface Env {
  ROOMS: DurableObjectNamespace<SurfaceRoom>;
  SYNC_SECRET: string;
}

/** What a connection carries through a rest: who it is, what it may do, the client ids it showed. */
type Attachment = { u: string; n: string; r: Role; e: number; c: number[] };

/** Close code for a note that is not for this room. */
const CLOSE_WRONG_ROOM = 4403;
/** Stored values stay well under Cloudflare's 8 MB per key and value. */
const CHUNK_BYTES = 1_000_000;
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

export class SurfaceRoom extends DurableObject<Env> {
  private room: SyncRoom;
  private readonly peers = new WeakMap<WebSocket, Peer>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.room = new SyncRoom(objectStorage(ctx.storage));
    void ctx.blockConcurrencyWhile(async () => {
      await this.room.load();
      // Connections kept through a rest come back as they were, and are greeted again, so each client
      // sends anything the room had not written out.
      const kept = ctx.getWebSockets();
      for (const socket of kept) {
        const peer = this.peerFor(socket);
        if (peer) this.room.join(peer);
      }
      if (kept.length) console.log(JSON.stringify({ event: 'room-woke', connections: kept.length }));
    });
  }

  private peerFor(socket: WebSocket): Peer | null {
    const known = this.peers.get(socket);
    if (known) return known;
    const carried = socket.deserializeAttachment() as Attachment | null;
    if (!carried) return null;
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
      claimed() {
        socket.serializeAttachment({ ...carried, c: [...peer.clients] });
      },
    };
    this.peers.set(socket, peer);
    return peer;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const room = url.pathname.split('/').pop() ?? '';
    // Browsers cannot set headers on a WebSocket, so the note comes as its second subprotocol
    // ("xdocs", then the note); the app's own requests carry it as a bearer token.
    const offered = (request.headers.get('sec-websocket-protocol') ?? '').split(',').map((part) => part.trim());
    const note = offered[0] === PROTOCOL ? (offered[1] ?? '') : (request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '');
    const claims = await readToken(note, this.env.SYNC_SECRET);

    if (request.method === 'DELETE') {
      if (!claims || claims.r !== 'admin' || claims.s !== room) {
        const reason = !note ? 'no note' : !claims ? 'note not valid' : claims.r !== 'admin' ? 'not the app' : 'another room';
        return new Response(`Not allowed: ${reason}`, { status: 403 });
      }
      await this.room.remove();
      this.room = new SyncRoom(objectStorage(this.ctx.storage));
      await this.room.load();
      return new Response(null, { status: 204 });
    }
    if (request.headers.get('upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    // A refused note still gets a socket, closed with a code the client takes as final: it then asks the
    // app for a new note instead of retrying the old one.
    if (!claims || claims.r === 'admin' || claims.s !== room) {
      server.accept();
      server.close(claims && claims.s !== room ? CLOSE_WRONG_ROOM : CLOSE_EXPIRED, 'not allowed');
      return new Response(null, { status: 101, webSocket: client, headers: { 'sec-websocket-protocol': PROTOCOL } });
    }
    this.ctx.acceptWebSocket(server);
    const attachment: Attachment = { u: claims.u, n: claims.n, r: claims.r, e: claims.e, c: [] };
    server.serializeAttachment(attachment);
    this.room.join(this.peerFor(server)!);
    return new Response(null, { status: 101, webSocket: client, headers: { 'sec-websocket-protocol': PROTOCOL } });
  }

  async webSocketMessage(socket: WebSocket, message: ArrayBuffer | string) {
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
    const room = env.ROOMS.get(env.ROOMS.idFromName(match[1]!));
    return room.fetch(request);
  },
} satisfies ExportedHandler<Env>;
