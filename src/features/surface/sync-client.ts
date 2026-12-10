// Opening a surface's live room on the sync server: a note from the app first, then the standard Yjs
// connection, which reconnects by itself. When the server ends a note, a new one is fetched; when the
// surface is gone or access was taken away, the surface is told.

import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';
import { yjsStore, type SurfaceStore } from './store';

/** Codes the sync server closes with (sync/room.ts). */
const CLOSE_EXPIRED = 4401;
const CLOSE_GONE = 4404;
/** How long the first sync may take before the surface says it could not connect. */
const FIRST_SYNC_MS = 20_000;
/** The subprotocol the sync server answers with (sync/worker.ts). */
const PROTOCOL = 'xdocs';

export type Lost = 'deleted' | 'no-access';

async function note(surfaceId: string): Promise<{ url: string; token: string }> {
  const response = await fetch(`/api/surfaces/${encodeURIComponent(surfaceId)}/sync`, { cache: 'no-store' });
  if (response.status === 403 || response.status === 401) throw Object.assign(new Error('no access'), { lost: 'no-access' as Lost });
  if (!response.ok) throw new Error('offline');
  return response.json();
}

export type Room = {
  store: SurfaceStore;
  leave: () => void;
  /** Hears whether the connection to the sync server is up; edits made meanwhile wait in this tab. */
  onConnection: (listener: (connected: boolean) => void) => () => void;
};

export async function openRoom(surfaceId: string, onLost: (why: Lost) => void = () => {}): Promise<Room> {
  const first = await note(surfaceId);
  const doc = new Y.Doc();
  // Tabs in one browser meet on the server like anyone else, so what is tested is what people get.
  // The note goes as a WebSocket subprotocol, so it never shows in an address or a request log.
  const provider = new WebsocketProvider(`${first.url}/rooms`, surfaceId, doc, { protocols: [PROTOCOL, first.token], disableBc: true });
  let left = false;
  const connectionListeners = new Set<(connected: boolean) => void>();
  provider.on('status', ({ status }: { status: 'connected' | 'disconnected' | 'connecting' }) => {
    for (const listener of connectionListeners) listener(status === 'connected');
  });
  provider.on('closed', (event: { code: number }) => {
    if (left) return;
    if (event.code === CLOSE_GONE) {
      onLost('deleted');
      return;
    }
    if (event.code !== CLOSE_EXPIRED) return;
    note(surfaceId).then(
      (next) => {
        if (left) return;
        provider.protocols = [PROTOCOL, next.token];
        provider.connect();
      },
      (error: { lost?: Lost }) => {
        if (error.lost) onLost(error.lost);
        // Offline for now: try again shortly.
        else setTimeout(() => !left && provider.connect(), 3000);
      },
    );
  });
  const leave = () => {
    left = true;
    provider.destroy();
    doc.destroy();
  };
  await new Promise<void>((resolve, reject) => {
    if (provider.synced) {
      resolve();
      return;
    }
    const timer = setTimeout(() => reject(new Error('the room did not answer')), FIRST_SYNC_MS);
    provider.once('sync', () => {
      clearTimeout(timer);
      resolve();
    });
  }).catch((error) => {
    leave();
    throw error;
  });
  return {
    store: yjsStore(doc, provider.awareness),
    leave,
    onConnection: (listener) => {
      connectionListeners.add(listener);
      return () => connectionListeners.delete(listener);
    },
  };
}
