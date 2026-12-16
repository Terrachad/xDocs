import 'server-only';
import { signToken, type SyncRole } from '@/lib/sync-token';

/**
 * Live sync runs on the app's own sync server (sync/worker.ts) when its address and the secret it shares
 * with the app are set; otherwise each browser keeps its own copy.
 */
export const syncUrl = () => process.env.SYNC_URL?.replace(/\/+$/, '') || null;
export const syncEnabled = () => Boolean(syncUrl() && process.env.SYNC_SECRET);

/** How long a note lasts. The browser asks for a new one when the server closes an old one. */
const NOTE_SECONDS = Number(process.env.SYNC_NOTE_SECONDS) || 15 * 60;

export function roomNote(surfaceId: string, who: { id: string; name: string }, role: Exclude<SyncRole, 'admin'>) {
  const ends = Math.floor(Date.now() / 1000) + NOTE_SECONDS;
  return signToken({ s: surfaceId, u: who.id, n: who.name, r: role, e: ends }, process.env.SYNC_SECRET!);
}

/** A request from the app itself to a surface's room, signed as the app. A sync server that cannot be reached is let be. */
async function tellRoom(surfaceId: string, init: RequestInit): Promise<void> {
  const url = syncUrl();
  if (!url || !process.env.SYNC_SECRET) return;
  const note = await signToken({ s: surfaceId, u: 'app', n: 'app', r: 'admin', e: Math.floor(Date.now() / 1000) + 60 }, process.env.SYNC_SECRET);
  await fetch(`${url.replace(/^ws/, 'http')}/rooms/${encodeURIComponent(surfaceId)}`, {
    ...init,
    headers: { ...init.headers, authorization: `Bearer ${note}` },
  }).catch(() => {});
}

/** Deletes a surface's room on the sync server: its content, and everyone in it is told. */
export const deleteRoom = (surfaceId: string) => tellRoom(surfaceId, { method: 'DELETE' });

/**
 * Someone's access to a surface changed: the room closes their connections, and their open tabs ask the app again,
 * which answers with the access they have now, or none.
 */
export const recheckAccess = (surfaceId: string, userId: string) =>
  tellRoom(surfaceId, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ recheck: userId }) });
