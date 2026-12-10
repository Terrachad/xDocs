'use server';

import { redirect } from 'next/navigation';
import { requireMember } from './session';
import { createSurface } from './surfaces';

export async function newSurface() {
  const viewer = await requireMember('/');
  const id = await createSurface(viewer.id, 'Untitled surface');
  redirect(`/s/${id}`);
}
