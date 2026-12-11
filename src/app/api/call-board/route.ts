import { NextResponse } from 'next/server';
import { callBoardEnabled, openCallBoard } from '@/server/call-board';

/** The board in a MeetSphere call: the pass comes in the body, never in an address. */
export async function POST(request: Request) {
  if (!callBoardEnabled()) return NextResponse.json({ needs: 'pass' }, { status: 404 });
  const body = (await request.json().catch(() => null)) as { pass?: unknown; link?: unknown } | null;
  if (typeof body?.pass !== 'string' || body.pass.length > 2000) return NextResponse.json({ needs: 'pass' }, { status: 400 });
  const link = typeof body.link === 'string' && body.link.length <= 2000 ? body.link : null;
  return NextResponse.json(await openCallBoard(body.pass, link), { headers: { 'cache-control': 'no-store' } });
}
