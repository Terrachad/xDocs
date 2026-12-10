'use server';

import { isRole } from '@/lib/roles';
import type { Role } from './db/schema';
import { getViewer } from './session';
import { inviteByEmail, linkFor, setRole, sharingState, turnOffLink, type InviteResult, type SharingState } from './sharing';

async function owner() {
  const viewer = await getViewer();
  return viewer && !viewer.isGuest ? viewer : null;
}

export async function loadSharing(surfaceId: string): Promise<SharingState | null> {
  const viewer = await owner();
  return viewer ? sharingState(surfaceId, viewer.id) : null;
}

export async function shareLink(surfaceId: string, role: Role): Promise<string | null> {
  const viewer = await owner();
  if (!viewer || !isRole(role)) return null;
  return linkFor(surfaceId, viewer.id, role);
}

export async function stopLink(surfaceId: string, role: Role): Promise<void> {
  const viewer = await owner();
  if (viewer && isRole(role)) await turnOffLink(surfaceId, viewer.id, role);
}

export async function invite(surfaceId: string, email: string, role: Role): Promise<InviteResult> {
  const viewer = await owner();
  if (!viewer || !isRole(role) || !email.includes('@')) return 'not-allowed';
  return inviteByEmail(surfaceId, viewer.id, email, role);
}

export async function changeRole(surfaceId: string, userId: string, role: Role | null): Promise<void> {
  const viewer = await owner();
  if (viewer && (role === null || isRole(role))) await setRole(surfaceId, viewer.id, userId, role);
}
