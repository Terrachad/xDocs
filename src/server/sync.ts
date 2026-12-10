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

/** Deletes a surface's room on the sync server: its content, and everyone in it is told. */
export async function deleteRoom(surfaceId: string): Promise<void> {
  const url = syncUrl();
  if (!url || !process.env.SYNC_SECRET) return;
  const note = await signToken({ s: surfaceId, u: 'app', n: 'app', r: 'admin', e: Math.floor(Date.now() / 1000) + 60 }, process.env.SYNC_SECRET);
  await fetch(`${url.replace(/^ws/, 'http')}/rooms/${encodeURIComponent(surfaceId)}`, {
    method: 'DELETE',
    headers: { authorization: `Bearer ${note}` },
  }).catch(() => {});
}
