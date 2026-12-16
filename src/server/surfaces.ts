import 'server-only';
import { and, desc, eq, gt, isNull, or, sql } from 'drizzle-orm';
import type { Preview } from '@/lib/preview';
import { randomId } from '@/lib/ids';
import { getDb } from './db';
import { copyImages } from './images';
import { member, surface, type Role, type Template } from './db/schema';

export type Access = 'owner' | Role;

export type SurfaceSummary = {
  id: string;
  title: string;
  access: Access;
  pinned: boolean;
  createdAt: Date;
  updatedAt: Date;
  preview: Preview | null;
};

/** A membership that holds now: one that lasts, or one given for a call whose time has not run out. */
export const liveMember = () => or(isNull(member.expiresAt), gt(member.expiresAt, new Date()));

/** Every surface the person owns or was let into, most recently changed first. */
export async function listSurfaces(userId: string): Promise<SurfaceSummary[]> {
  const db = await getDb();
  const rows = await db
    .select({
      id: surface.id,
      title: surface.title,
      ownerId: surface.ownerId,
      role: member.role,
      ownerPinned: surface.pinned,
      memberPinned: member.pinned,
      createdAt: surface.createdAt,
      updatedAt: surface.updatedAt,
      preview: surface.preview,
    })
    .from(surface)
    .leftJoin(member, and(eq(member.surfaceId, surface.id), eq(member.userId, userId), liveMember()))
    .where(or(eq(surface.ownerId, userId), eq(member.userId, userId)))
    .orderBy(desc(surface.updatedAt));
  return rows.map((row) => {
    const owner = row.ownerId === userId;
    return {
      id: row.id,
      title: row.title,
      access: owner ? 'owner' : (row.role ?? 'view'),
      pinned: Boolean(owner ? row.ownerPinned : row.memberPinned),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      preview: row.preview ?? null,
    };
  });
}

export async function createSurface(ownerId: string, title: string, template: Template | null = null): Promise<string> {
  const db = await getDb();
  const id = randomId();
  await db.insert(surface).values({ id, title, ownerId, template });
  return id;
}

/** What this person may do on the surface, or null when they may not open it. */
export async function accessTo(
  surfaceId: string,
  userId: string,
): Promise<{ title: string; template: Template | null; access: Access; until: Date | null } | null> {
  const db = await getDb();
  const [row] = await db
    .select({ title: surface.title, template: surface.template, ownerId: surface.ownerId, role: member.role, expiresAt: member.expiresAt })
    .from(surface)
    .leftJoin(member, and(eq(member.surfaceId, surface.id), eq(member.userId, userId), liveMember()))
    .where(eq(surface.id, surfaceId))
    .limit(1);
  if (!row) return null;
  const { title, template } = row;
  // until: when access given for a call runs out; null when it is theirs for good.
  if (row.ownerId === userId) return { title, template, access: 'owner', until: null };
  return row.role ? { title, template, access: row.role, until: row.expiresAt ?? null } : null;
}

const MAX_PREVIEW_BYTES = 24_000;
const MAX_TITLE = 120;

/** Keeps the home screen's miniature current. Anyone who can edit the surface may write it. */
/** Equal as data: the database keeps JSON with its keys in an order of its own. */
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every((key) => key in right && sameJson(left[key], right[key]));
}

export async function savePreview(surfaceId: string, userId: string, preview: Preview | null): Promise<void> {
  const access = await accessTo(surfaceId, userId);
  if (!access || (access.access !== 'owner' && access.access !== 'edit')) return;
  if (preview && JSON.stringify(preview).length > MAX_PREVIEW_BYTES) return;
  const db = await getDb();
  // Opening a surface sends its picture again; only a picture that changed counts as a change, so "Recent"
  // lists what was worked on, not what was looked at.
  const [row] = await db.select({ preview: surface.preview }).from(surface).where(eq(surface.id, surfaceId));
  if (sameJson(row?.preview ?? null, preview)) return;
  await db.update(surface).set({ preview }).where(eq(surface.id, surfaceId));
}

export async function renameSurface(surfaceId: string, ownerId: string, title: string): Promise<string | null> {
  const name = title.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE);
  if (!name) return null;
  const db = await getDb();
  const updated = await db
    .update(surface)
    .set({ title: name })
    .where(and(eq(surface.id, surfaceId), eq(surface.ownerId, ownerId)))
    .returning({ id: surface.id });
  return updated.length ? name : null;
}

/** Pins a surface to the top of this person's home screen, or unpins it. */
export async function pinSurface(surfaceId: string, userId: string, pinned: boolean): Promise<void> {
  const db = await getDb();
  const owned = await db
    .update(surface)
    // Pinning is not a change to the surface: it keeps its place among the recent ones.
    .set({ pinned, updatedAt: sql`${surface.updatedAt}` })
    .where(and(eq(surface.id, surfaceId), eq(surface.ownerId, userId)))
    .returning({ id: surface.id });
  if (!owned.length) await db.update(member).set({ pinned }).where(and(eq(member.surfaceId, surfaceId), eq(member.userId, userId)));
}

/** Someone the surface was shared with takes it off their list. The owner cannot leave their own. */
export async function leaveSurface(surfaceId: string, userId: string): Promise<boolean> {
  const db = await getDb();
  const left = await db.delete(member).where(and(eq(member.surfaceId, surfaceId), eq(member.userId, userId))).returning({ id: member.surfaceId });
  return left.length > 0;
}

/**
 * A new surface for a copy, owned by whoever copies it. Its content is copied in the browser from the
 * original's room, which the copier can already open; only people who can edit the original may copy it.
 */
export async function copySurface(surfaceId: string, userId: string): Promise<string | null> {
  const access = await accessTo(surfaceId, userId);
  if (!access || (access.access !== 'owner' && access.access !== 'edit')) return null;
  const db = await getDb();
  const [source] = await db.select({ preview: surface.preview }).from(surface).where(eq(surface.id, surfaceId)).limit(1);
  const id = randomId();
  const name = `${access.title} copy`.slice(0, MAX_TITLE);
  await db.insert(surface).values({ id, title: name, ownerId: userId, template: null, preview: source?.preview ?? null });
  await copyImages(surfaceId, id);
  return id;
}

/** Removes the surface with its members and links. Its room goes too, when live sync is on. */
export async function deleteSurface(surfaceId: string, ownerId: string): Promise<boolean> {
  const db = await getDb();
  const deleted = await db
    .delete(surface)
    .where(and(eq(surface.id, surfaceId), eq(surface.ownerId, ownerId)))
    .returning({ id: surface.id });
  return deleted.length > 0;
}
