import 'server-only';
import { and, desc, eq, or } from 'drizzle-orm';
import type { Preview } from '@/lib/preview';
import { randomId } from '@/lib/ids';
import { getDb } from './db';
import { member, surface, type Role, type Template } from './db/schema';

export type Access = 'owner' | Role;

export type SurfaceSummary = { id: string; title: string; access: Access; updatedAt: Date; preview: Preview | null };

/** Every surface the person owns or was let into, most recently changed first. */
export async function listSurfaces(userId: string): Promise<SurfaceSummary[]> {
  const db = await getDb();
  const rows = await db
    .select({ id: surface.id, title: surface.title, ownerId: surface.ownerId, role: member.role, updatedAt: surface.updatedAt, preview: surface.preview })
    .from(surface)
    .leftJoin(member, and(eq(member.surfaceId, surface.id), eq(member.userId, userId)))
    .where(or(eq(surface.ownerId, userId), eq(member.userId, userId)))
    .orderBy(desc(surface.updatedAt));
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    access: row.ownerId === userId ? 'owner' : (row.role ?? 'view'),
    updatedAt: row.updatedAt,
    preview: row.preview ?? null,
  }));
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
): Promise<{ title: string; template: Template | null; access: Access } | null> {
  const db = await getDb();
  const [row] = await db
    .select({ title: surface.title, template: surface.template, ownerId: surface.ownerId, role: member.role })
    .from(surface)
    .leftJoin(member, and(eq(member.surfaceId, surface.id), eq(member.userId, userId)))
    .where(eq(surface.id, surfaceId))
    .limit(1);
  if (!row) return null;
  const { title, template } = row;
  if (row.ownerId === userId) return { title, template, access: 'owner' };
  return row.role ? { title, template, access: row.role } : null;
}

const MAX_PREVIEW_BYTES = 24_000;
const MAX_TITLE = 120;

/** Keeps the home screen's miniature current. Anyone who can edit the surface may write it. */
export async function savePreview(surfaceId: string, userId: string, preview: Preview | null): Promise<void> {
  const access = await accessTo(surfaceId, userId);
  if (!access || (access.access !== 'owner' && access.access !== 'edit')) return;
  if (preview && JSON.stringify(preview).length > MAX_PREVIEW_BYTES) return;
  const db = await getDb();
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

/** Removes the surface with its members and links. Its room goes too, when live sync is on. */
export async function deleteSurface(surfaceId: string, ownerId: string): Promise<boolean> {
  const db = await getDb();
  const deleted = await db
    .delete(surface)
    .where(and(eq(surface.id, surfaceId), eq(surface.ownerId, ownerId)))
    .returning({ id: surface.id });
  return deleted.length > 0;
}
