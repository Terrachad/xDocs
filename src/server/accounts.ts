import 'server-only';
import { Liveblocks } from '@liveblocks/node';
import { and, eq } from 'drizzle-orm';
import { roomOf } from '@/lib/rooms';
import { getDb } from './db';
import { account, surface } from './db/schema';
import { liveEnabled } from './live';

/** Whether the person signs in with a password here, rather than only through GitHub or Google. */
export async function hasPassword(userId: string): Promise<boolean> {
  const db = await getDb();
  const [row] = await db
    .select({ id: account.id })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, 'credential')))
    .limit(1);
  return Boolean(row);
}

/**
 * Before an account goes: the rooms of the surfaces it owns go too. The database removes the surfaces
 * themselves, with their members and links, when the person's row is deleted.
 */
export async function removeOwnedRooms(userId: string): Promise<void> {
  if (!liveEnabled()) return;
  const db = await getDb();
  const owned = await db.select({ id: surface.id }).from(surface).where(eq(surface.ownerId, userId));
  const client = new Liveblocks({ secret: process.env.LIVEBLOCKS_SECRET_KEY! });
  await Promise.all(owned.map(({ id }) => client.deleteRoom(roomOf(id)).catch(() => {})));
}
