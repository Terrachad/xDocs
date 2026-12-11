// Writing into a surface's room from the test itself, through the test sync server, as another
// client would. The secret is the test sync server's own (playwright.config.ts).
import WebSocket from 'ws';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';
import { signToken, SYNC_VERSION } from '../src/lib/sync-token';
import { diff, type Json } from '../src/features/surface/records';
import type { Rich } from '../src/features/surface/rich';
import { yjsStore } from '../src/features/surface/store';

const SYNC_URL = 'ws://127.0.0.1:3211';
const SYNC_SECRET = 'check-secret-for-local-runs-0123456789abcdef';

export async function writeIntoRoom(surfaceId: string, records: [string, Json][], texts: Record<string, string | Rich>) {
  const token = await signToken({ s: surfaceId, u: 'test-writer', n: 'Test', r: 'owner', e: Math.floor(Date.now() / 1000) + 120 }, SYNC_SECRET);
  const doc = new Y.Doc();
  const provider = new WebsocketProvider(`${SYNC_URL}/rooms`, surfaceId, doc, { protocols: ['xdocs', token], params: { v: SYNC_VERSION }, WebSocketPolyfill: WebSocket as never, disableBc: true });
  await new Promise<void>((resolve) => provider.once('sync', () => resolve()));
  const store = yjsStore(doc, provider.awareness);
  store.seed(diff(store.records(), new Map([...store.records(), ...records])));
  store.seedTexts(texts);
  // Give the room a moment to take it in before leaving.
  await new Promise((resolve) => setTimeout(resolve, 500));
  store.destroy();
  provider.destroy();
}
