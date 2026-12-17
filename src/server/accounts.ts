import 'server-only';
import { and, eq } from 'drizzle-orm';
import { strongerRole } from '@/lib/roles';
import { getDb } from './db';
import { account, comment, member, surface } from './db/schema';
import { deleteRoom, syncEnabled } from './sync';
import { liveMember } from './surfaces';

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
  if (!syncEnabled()) return;
  const db = await getDb();
  const owned = await db.select({ id: surface.id }).from(surface).where(eq(surface.ownerId, userId));
  await Promise.all(owned.map(({ id }) => deleteRoom(id)));
}

/**
 * A guest who makes an account, or signs in to one, keeps what they did as a guest: the surfaces they joined
 * (with the stronger role where the account already had one, and nothing where the account owns the surface),
 * the comments they left, and anything they owned. Runs before the guest account is deleted.
 */
export async function handOverGuest(guestId: string, accountId: string): Promise<void> {
  if (guestId === accountId) return;
  const db = await getDb();
  const joined = await db
    .select({
      surfaceId: member.surfaceId,
      role: member.role,
      expiresAt: member.expiresAt,
      meetingCode: member.meetingCode,
      ownerId: surface.ownerId,
    })
    .from(member)
    .innerJoin(surface, eq(surface.id, member.surfaceId))
    .where(and(eq(member.userId, guestId), liveMember()));
  for (const { surfaceId, role, expiresAt, meetingCode, ownerId } of joined) {
    if (ownerId === accountId) continue;
    const [had] = await db
      .select({ role: member.role, expiresAt: member.expiresAt, meetingCode: member.meetingCode })
      .from(member)
      .where(and(eq(member.surfaceId, surfaceId), eq(member.userId, accountId), liveMember()))
      .limit(1);
    const kept = strongerRole(had?.role, role);
    // Access for a call stays access for that call; either one lasting makes it last.
    const until = had?.expiresAt === null || expiresAt === null ? null : new Date(Math.max(expiresAt.getTime(), had?.expiresAt?.getTime() ?? 0));
    // Tied to a meeting only while neither side was let in for good some other way.
    const theirOwn = (had?.expiresAt === null && had.meetingCode === null) || (expiresAt === null && meetingCode === null);
    const code = theirOwn ? null : (meetingCode ?? had?.meetingCode ?? null);
    await db
      .insert(member)
      .values({ surfaceId, userId: accountId, role: kept, expiresAt: until, meetingCode: code })
      .onConflictDoUpdate({ target: [member.surfaceId, member.userId], set: { role: kept, expiresAt: until, meetingCode: code } });
  }
  await db.update(comment).set({ authorId: accountId }).where(eq(comment.authorId, guestId));
  await db.update(surface).set({ ownerId: accountId }).where(eq(surface.ownerId, guestId));
}
