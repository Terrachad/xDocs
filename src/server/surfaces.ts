import 'server-only';
import { and, desc, eq, or } from 'drizzle-orm';
import { randomId } from '@/lib/ids';
import { getDb } from './db';
import { member, surface, type Role, type Template } from './db/schema';

export type Access = 'owner' | Role;

export type SurfaceSummary = { id: string; title: string; access: Access; updatedAt: Date };

/** Every surface the person owns or was let into, most recently changed first. */
export async function listSurfaces(userId: string): Promise<SurfaceSummary[]> {
  const db = await getDb();
  const rows = await db
    .select({ id: surface.id, title: surface.title, ownerId: surface.ownerId, role: member.role, updatedAt: surface.updatedAt })
    .from(surface)
    .leftJoin(member, and(eq(member.surfaceId, surface.id), eq(member.userId, userId)))
    .where(or(eq(surface.ownerId, userId), eq(member.userId, userId)))
    .orderBy(desc(surface.updatedAt));
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    access: row.ownerId === userId ? 'owner' : (row.role ?? 'view'),
    updatedAt: row.updatedAt,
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
