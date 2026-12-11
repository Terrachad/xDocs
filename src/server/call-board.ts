import 'server-only';
import { eq } from 'drizzle-orm';
import { readCallPass } from '@/lib/call-pass';
import { strongerRole } from '@/lib/roles';
import { getDb } from './db';
import { meetingBoard, member } from './db/schema';
import { getViewer } from './session';
import { accessTo, createSurface } from './surfaces';

/** The MeetSphere addresses allowed to show a board in a call, comma-separated. */
export const callOrigins = () =>
  (process.env.CALL_BOARD_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

export const callBoardEnabled = () => Boolean(process.env.CALL_BOARD_SECRET && callOrigins().length);

/**
 * What the board in a call needs next. A pass names the meeting and the person; the board itself belongs to
 * whoever opened it first, which takes an xDocs account. Everyone else in the call edits it, guests included.
 */
export type CallBoardAnswer =
  | { open: string }
  | { needs: 'guest'; name: string }
  | { needs: 'member' }
  | { needs: 'opener' }
  | { needs: 'pass' };

export async function openCallBoard(pass: string): Promise<CallBoardAnswer> {
  const secret = process.env.CALL_BOARD_SECRET;
  const claims = secret ? await readCallPass(pass, secret) : null;
  if (!claims) return { needs: 'pass' };
  const viewer = await getViewer();
  if (!viewer) return { needs: 'guest', name: claims.n };

  const db = await getDb();
  const find = async () =>
    (await db.select({ surfaceId: meetingBoard.surfaceId }).from(meetingBoard).where(eq(meetingBoard.meetingCode, claims.m)).limit(1))[0]
      ?.surfaceId;
  let surfaceId = await find();
  if (!surfaceId) {
    if (!claims.o) return { needs: 'opener' };
    if (viewer.isGuest) return { needs: 'member' };
    const created = await createSurface(viewer.id, claims.t.trim().slice(0, 120) || 'Meeting board');
    await db.insert(meetingBoard).values({ meetingCode: claims.m, surfaceId: created }).onConflictDoNothing();
    // Two people opening at once both make one; the first stored is the board, and the other goes unused.
    surfaceId = (await find()) ?? created;
  }

  const access = (await accessTo(surfaceId, viewer.id))?.access ?? null;
  if (access !== 'owner') {
    const role = strongerRole(access, 'edit');
    await db
      .insert(member)
      .values({ surfaceId, userId: viewer.id, role })
      .onConflictDoUpdate({ target: [member.surfaceId, member.userId], set: { role } });
  }
  return { open: surfaceId };
}
