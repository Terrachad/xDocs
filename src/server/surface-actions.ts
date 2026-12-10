'use server';

import { redirect } from 'next/navigation';
import { requireMember } from './session';
import { createSurface } from './surfaces';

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
