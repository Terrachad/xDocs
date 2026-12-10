import 'server-only';
import { and, eq, sql } from 'drizzle-orm';
import { getDb } from './db';
import { image } from './db/schema';
import { accessTo } from './surfaces';

/** What the board makes is webp; pasted images may arrive as any of these. */
const TYPES = new Set(['image/webp', 'image/png', 'image/jpeg', 'image/gif']);
/** The board resizes to 1,400 px before sending; this leaves room for that and nothing much more. */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

/** Keeps an image with a surface for someone who may edit it. Returns the address it is served from. */
export async function saveImage(surfaceId: string, userId: string, type: string, bytes: Uint8Array<ArrayBuffer>): Promise<string | null> {
  const access = await accessTo(surfaceId, userId);
  if (!access || (access.access !== 'owner' && access.access !== 'edit')) return null;
  if (!TYPES.has(type) || !bytes.length || bytes.length > MAX_IMAGE_BYTES) return null;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const id = [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
  const db = await getDb();
  await db
    .insert(image)
    .values({ surfaceId, id, type, data: Buffer.from(bytes).toString('base64'), bytes: bytes.length })
    .onConflictDoNothing();
  return `/api/surfaces/${surfaceId}/images/${id}`;
}

/** An image of a surface, for anyone who can open that surface. */
export async function readImage(surfaceId: string, userId: string, id: string): Promise<{ type: string; bytes: Uint8Array<ArrayBuffer> } | null> {
  if (!/^[0-9a-f]{64}$/.test(id) || !(await accessTo(surfaceId, userId))) return null;
  const db = await getDb();
  const [row] = await db.select({ type: image.type, data: image.data }).from(image).where(and(eq(image.surfaceId, surfaceId), eq(image.id, id))).limit(1);
  return row ? { type: row.type, bytes: new Uint8Array(Buffer.from(row.data, 'base64')) } : null;
}

/** A copied surface gets its own copies of the original's images. */
export async function copyImages(fromSurface: string, toSurface: string): Promise<void> {
  const db = await getDb();
  await db.execute(sql`
    insert into ${image} (surface_id, id, type, data, bytes)
    select ${toSurface}, id, type, data, bytes from ${image} where surface_id = ${fromSurface}
    on conflict do nothing`);
}
