import 'server-only';
import { and, asc, eq } from 'drizzle-orm';
import { randomId } from '@/lib/ids';
import { strongerRole } from '@/lib/roles';
import { getDb } from './db';
import { member, shareLink, surface, user, type Role } from './db/schema';
import { liveMember } from './surfaces';
import { recheckAccess } from './sync';

export type Person = { id: string; name: string; email: string | null; role: Role | 'owner' };
export type SharingState = { people: Person[]; links: { token: string; role: Role }[] };

async function ownedBy(surfaceId: string, ownerId: string): Promise<boolean> {
  const db = await getDb();
  const [row] = await db.select({ id: surface.id }).from(surface).where(and(eq(surface.id, surfaceId), eq(surface.ownerId, ownerId))).limit(1);
  return Boolean(row);
}

/** Who can open the surface and which links lead in. Only its owner may see this. */
export async function sharingState(surfaceId: string, ownerId: string): Promise<SharingState | null> {
  if (!(await ownedBy(surfaceId, ownerId))) return null;
  const db = await getDb();
  const [owner] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, ownerId)).limit(1);
  const members = await db
    .select({ id: user.id, name: user.name, email: user.email, guest: user.isAnonymous, role: member.role })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(and(eq(member.surfaceId, surfaceId), liveMember()))
    .orderBy(asc(member.createdAt));
  const links = await db.select({ token: shareLink.token, role: shareLink.role }).from(shareLink).where(eq(shareLink.surfaceId, surfaceId));
  return {
    people: [
      { id: owner!.id, name: owner!.name, email: owner!.email, role: 'owner' },
      ...members.map((m) => ({ id: m.id, name: m.name, email: m.guest ? null : m.email, role: m.role })),
    ],
    links,
  };
}

/** The surface's link for a role, made the first time it is asked for. */
export async function linkFor(surfaceId: string, ownerId: string, role: Role): Promise<string | null> {
  if (!(await ownedBy(surfaceId, ownerId))) return null;
  const db = await getDb();
  const [existing] = await db
    .select({ token: shareLink.token })
    .from(shareLink)
    .where(and(eq(shareLink.surfaceId, surfaceId), eq(shareLink.role, role)))
    .limit(1);
  if (existing) return existing.token;
  const token = randomId(24);
  await db.insert(shareLink).values({ token, surfaceId, role });
  return token;
}

export async function turnOffLink(surfaceId: string, ownerId: string, role: Role): Promise<void> {
  if (!(await ownedBy(surfaceId, ownerId))) return;
  const db = await getDb();
  await db.delete(shareLink).where(and(eq(shareLink.surfaceId, surfaceId), eq(shareLink.role, role)));
}

export type InviteResult = 'added' | 'no-account' | 'already-owner' | 'not-allowed';

/** Adds someone who already has an account. Anyone else gets the link instead. */
export async function inviteByEmail(surfaceId: string, ownerId: string, email: string, role: Role): Promise<InviteResult> {
  if (!(await ownedBy(surfaceId, ownerId))) return 'not-allowed';
  const db = await getDb();
  const [person] = await db
    .select({ id: user.id, guest: user.isAnonymous })
    .from(user)
    .where(eq(user.email, email.trim().toLowerCase()))
    .limit(1);
  if (!person || person.guest) return 'no-account';
  if (person.id === ownerId) return 'already-owner';
  await db
    .insert(member)
    .values({ surfaceId, userId: person.id, role })
    .onConflictDoUpdate({ target: [member.surfaceId, member.userId], set: { role, expiresAt: null, meetingCode: null } });
  // They may have it open already, with the role they had before.
  await recheckAccess(surfaceId, person.id);
  return 'added';
}

export async function setRole(surfaceId: string, ownerId: string, userId: string, role: Role | null): Promise<void> {
  if (!(await ownedBy(surfaceId, ownerId))) return;
  const db = await getDb();
  const where = and(eq(member.surfaceId, surfaceId), eq(member.userId, userId));
  // A role the owner gives lasts, call access included, past the meeting too.
  if (role) await db.update(member).set({ role, expiresAt: null, meetingCode: null }).where(where);
  else await db.delete(member).where(where);
  await recheckAccess(surfaceId, userId);
}

/** Whether a link still opens anything, before anyone is asked for a name: the surface's title, or null. */
export async function peekLink(token: string): Promise<{ title: string } | null> {
  if (!/^[0-9a-zA-Z]{10,40}$/.test(token)) return null;
  const db = await getDb();
  const [link] = await db
    .select({ title: surface.title })
    .from(shareLink)
    .innerJoin(surface, eq(surface.id, shareLink.surfaceId))
    .where(eq(shareLink.token, token))
    .limit(1);
  return link ?? null;
}

/** Opens a link: the person joins with the link's role, or keeps a stronger one they already had. */
export async function join(token: string, userId: string): Promise<string | null> {
  const db = await getDb();
  const [link] = await db
    .select({ surfaceId: shareLink.surfaceId, role: shareLink.role, ownerId: surface.ownerId })
    .from(shareLink)
    .innerJoin(surface, eq(surface.id, shareLink.surfaceId))
    .where(eq(shareLink.token, token))
    .limit(1);
  if (!link) return null;
  if (link.ownerId === userId) return link.surfaceId;
  const [current] = await db
    .select({ role: member.role })
    .from(member)
    .where(and(eq(member.surfaceId, link.surfaceId), eq(member.userId, userId), liveMember()))
    .limit(1);
  const role = strongerRole(current?.role, link.role);
  // A link opened by the person themselves lets them in for good, as it would anyone holding it.
  await db
    .insert(member)
    .values({ surfaceId: link.surfaceId, userId, role })
    .onConflictDoUpdate({ target: [member.surfaceId, member.userId], set: { role, expiresAt: null, meetingCode: null } });
  return link.surfaceId;
}
