import 'server-only';
import { eq } from 'drizzle-orm';
import { readCallPass } from '@/lib/call-pass';
import { strongerRole } from '@/lib/roles';
import { readSurfaceLink } from '@/lib/surface-link';
import { getDb } from './db';
import { meetingBoard, member, shareLink, type Role } from './db/schema';
import { getViewer } from './session';
import { join } from './sharing';
import { accessTo, createSurface } from './surfaces';

/** The MeetSphere addresses allowed to show a board in a call, comma-separated. */
export const callOrigins = () =>
  (process.env.CALL_BOARD_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

export const callBoardEnabled = () => Boolean(process.env.CALL_BOARD_SECRET && callOrigins().length);

/**
 * What the board in a call needs next. A pass names the meeting and the person. Whoever opens something for
 * the call picks it: the meeting's own board (theirs, which takes an account), a share link (everyone in the
 * call gets the link's role, as anyone holding it would) or a surface they own (everyone gets to edit it).
 */
export type CallBoardAnswer =
  | { open: string; role: Role | 'owner' }
  | { needs: 'guest'; name: string }
  | { needs: 'member' }
  | { needs: 'opener' }
  | { needs: 'owner' }
  | { needs: 'link' }
  | { needs: 'pass' };

type Picked = { surfaceId: string; role: Role } | { needs: 'member' | 'owner' | 'link' };

async function pick(viewer: { id: string; isGuest: boolean }, meetingCode: string, title: string, link: string | null): Promise<Picked> {
  const db = await getDb();
  if (link) {
    const read = readSurfaceLink(link, new URL(process.env.BETTER_AUTH_URL ?? 'http://localhost:3200').origin);
    if (!read) return { needs: 'link' };
    if ('token' in read) {
      const [found] = await db.select({ role: shareLink.role }).from(shareLink).where(eq(shareLink.token, read.token)).limit(1);
      const surfaceId = found ? await join(read.token, viewer.id) : null;
      return surfaceId && found ? { surfaceId, role: found.role } : { needs: 'link' };
    }
    // A surface's own address hands everyone in the call the right to edit it, which only its owner may give.
    const access = await accessTo(read.surfaceId, viewer.id);
    return access?.access === 'owner' ? { surfaceId: read.surfaceId, role: 'edit' } : { needs: 'owner' };
  }
  const [row] = await db.select({ own: meetingBoard.ownSurfaceId }).from(meetingBoard).where(eq(meetingBoard.meetingCode, meetingCode)).limit(1);
  if (row?.own) return { surfaceId: row.own, role: 'edit' };
  if (viewer.isGuest) return { needs: 'member' };
  return { surfaceId: await createSurface(viewer.id, title.trim().slice(0, 120) || 'Meeting board'), role: 'edit' };
}

/**
 * The board a meeting's link opens after the call: the one last shown in it, or else the meeting's own board,
 * whichever this person may already open. Nobody gains access here.
 */
export async function meetingBoardFor(meetingCode: string, userId: string): Promise<string | null> {
  const db = await getDb();
  const [row] = await db
    .select({ shown: meetingBoard.surfaceId, own: meetingBoard.ownSurfaceId })
    .from(meetingBoard)
    .where(eq(meetingBoard.meetingCode, meetingCode))
    .limit(1);
  if (!row) return null;
  for (const id of [row.shown, row.own]) if (id && (await accessTo(id, userId))) return id;
  return null;
}

export async function openCallBoard(pass: string, link: string | null = null): Promise<CallBoardAnswer> {
  const secret = process.env.CALL_BOARD_SECRET;
  const claims = secret ? await readCallPass(pass, secret) : null;
  if (!claims) return { needs: 'pass' };
  const viewer = await getViewer();
  if (!viewer) return { needs: 'guest', name: claims.n };
  const db = await getDb();

  let current: { surfaceId: string; role: Role } | undefined;
  if (claims.o) {
    const picked = await pick(viewer, claims.m, claims.t, link);
    if ('needs' in picked) return picked;
    current = picked;
    const own = link ? undefined : picked.surfaceId;
    await db
      .insert(meetingBoard)
      .values({ meetingCode: claims.m, surfaceId: picked.surfaceId, role: picked.role, ownSurfaceId: own ?? null })
      .onConflictDoUpdate({
        target: meetingBoard.meetingCode,
        set: { surfaceId: picked.surfaceId, role: picked.role, ...(own ? { ownSurfaceId: own } : {}) },
      });
  } else {
    [current] = await db
      .select({ surfaceId: meetingBoard.surfaceId, role: meetingBoard.role })
      .from(meetingBoard)
      .where(eq(meetingBoard.meetingCode, claims.m))
      .limit(1);
    if (!current) return { needs: 'opener' };
  }

  const access = (await accessTo(current.surfaceId, viewer.id))?.access ?? null;
  if (access === 'owner') return { open: current.surfaceId, role: 'owner' };
  const role = strongerRole(access, current.role);
  await db
    .insert(member)
    .values({ surfaceId: current.surfaceId, userId: viewer.id, role })
    .onConflictDoUpdate({ target: [member.surfaceId, member.userId], set: { role } });
  return { open: current.surfaceId, role };
}
