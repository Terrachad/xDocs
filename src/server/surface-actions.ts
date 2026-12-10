'use server';

import { Liveblocks } from '@liveblocks/node';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { roomOf } from '@/lib/rooms';
import { liveEnabled } from './live';
import { getViewer, requireMember } from './session';
import { createSurface, deleteSurface, renameSurface } from './surfaces';

export async function newSurface() {
  const viewer = await requireMember('/');
  const id = await createSurface(viewer.id, 'Untitled surface');
  redirect(`/s/${id}`);
}

/** A copy of the sample: five case pages on a board, to see what a surface can hold. */
export async function newSampleSurface() {
  const viewer = await requireMember('/');
  const id = await createSurface(viewer.id, 'Portfolio', 'sample');
  redirect(`/s/${id}`);
}

export async function rename(surfaceId: string, title: string): Promise<string | null> {
  const viewer = await getViewer();
  if (!viewer || viewer.isGuest) return null;
  const name = await renameSurface(surfaceId, viewer.id, title);
  if (name) revalidatePath('/');
  return name;
}

export async function removeSurface(surfaceId: string) {
  const viewer = await requireMember('/');
  if (!(await deleteSurface(surfaceId, viewer.id))) return;
  if (liveEnabled()) {
    // The room holds the surface's content; without the surface nobody can reach it, so it goes too.
    await new Liveblocks({ secret: process.env.LIVEBLOCKS_SECRET_KEY! }).deleteRoom(roomOf(surfaceId)).catch(() => {});
  }
  revalidatePath('/');
}
