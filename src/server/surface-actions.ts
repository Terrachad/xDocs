'use server';

import { Liveblocks } from '@liveblocks/node';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { roomOf } from '@/lib/rooms';
import { isTemplate, TEMPLATE_NAMES } from '@/lib/templates';
import { liveEnabled } from './live';
import { getViewer, requireMember } from './session';
import { copySurface, createSurface, deleteSurface, leaveSurface, pinSurface, renameSurface } from './surfaces';

/** A new surface: empty, or from a template when the form names one. */
export async function newSurface(form?: FormData) {
  const viewer = await requireMember('/');
  const template = form?.get('template');
  const id = isTemplate(template) ? await createSurface(viewer.id, TEMPLATE_NAMES[template], template) : await createSurface(viewer.id, 'Untitled surface');
  redirect(`/s/${id}`);
}

export async function rename(surfaceId: string, title: string): Promise<string | null> {
  const viewer = await getViewer();
  if (!viewer || viewer.isGuest) return null;
  const name = await renameSurface(surfaceId, viewer.id, title);
  if (name) revalidatePath('/');
  return name;
}

export async function setPinned(surfaceId: string, pinned: boolean) {
  const viewer = await requireMember('/');
  await pinSurface(surfaceId, viewer.id, pinned);
  revalidatePath('/');
}

export async function leave(surfaceId: string) {
  const viewer = await requireMember('/');
  if (await leaveSurface(surfaceId, viewer.id)) revalidatePath('/');
}

/** The new surface's id; the surface page then copies the original's content into it. */
export async function duplicate(surfaceId: string): Promise<string | null> {
  const viewer = await requireMember('/');
  const id = await copySurface(surfaceId, viewer.id);
  if (id) revalidatePath('/');
  return id;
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
