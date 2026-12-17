import { NextResponse } from 'next/server';
import { callBoardEnabled, endMeeting } from '@/server/call-board';

/**
 * MeetSphere, server to server, when a meeting is deleted: `{ "note": "<signed>" }`, signed with the secret the
 * two apps share (call-pass.ts › signMeetingDeleted). Saying it twice is harmless.
 */
export async function POST(request: Request) {
  if (!callBoardEnabled()) return NextResponse.json({ ended: false }, { status: 404 });
  const body = (await request.json().catch(() => null)) as { note?: unknown } | null;
  if (typeof body?.note !== 'string' || body.note.length > 2000) return NextResponse.json({ ended: false }, { status: 400 });
  const removed = await endMeeting(body.note);
  if (removed === null) return NextResponse.json({ ended: false }, { status: 403 });
  return NextResponse.json({ ended: true, removed }, { headers: { 'cache-control': 'no-store' } });
}
