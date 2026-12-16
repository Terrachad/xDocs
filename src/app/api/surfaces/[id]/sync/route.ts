import { NextResponse } from 'next/server';
import { getViewer } from '@/server/session';
import { accessTo } from '@/server/surfaces';
import { roomNote, syncEnabled, syncUrl } from '@/server/sync';

type Params = { params: Promise<{ id: string }> };

/** A short note that lets this person into the surface's live room, with what their access allows. */
export async function GET(_request: Request, { params }: Params) {
  if (!syncEnabled()) return NextResponse.json({ error: 'Live sync is not set up.' }, { status: 404 });
  const viewer = await getViewer();
  if (!viewer) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  const { id } = await params;
  const access = await accessTo(id, viewer.id);
  if (!access) return NextResponse.json({ error: 'No access to this surface.' }, { status: 403 });
  const token = await roomNote(id, viewer, access.access);
  // The access goes along too, so an open tab can tell when it has changed since the page was made, and the
  // person's id names the copy their browser keeps. until is when access given for a call runs out (null: for good).
  const until = access.until ? access.until.toISOString() : null;
  return NextResponse.json({ url: syncUrl(), token, access: access.access, user: viewer.id, until }, { headers: { 'cache-control': 'no-store' } });
}
