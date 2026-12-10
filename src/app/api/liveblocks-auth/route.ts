import { Liveblocks } from '@liveblocks/node';
import { surfaceOf } from '@/lib/rooms';
import { liveEnabled, roomPermissions } from '@/server/live';
import { getViewer } from '@/server/session';
import { accessTo } from '@/server/surfaces';

/** Lets a signed-in person into a surface's room, with what their access allows. */
export async function POST(request: Request) {
  if (!liveEnabled()) return new Response('Live sync is not set up.', { status: 404 });
  const viewer = await getViewer();
  if (!viewer) return new Response('Sign in first.', { status: 401 });

  const { room } = (await request.json().catch(() => ({}))) as { room?: unknown };
  const surfaceId = surfaceOf(room);
  const access = surfaceId ? await accessTo(surfaceId, viewer.id) : null;
  if (!surfaceId || !access) return new Response('No access to this surface.', { status: 403 });

  const liveblocks = new Liveblocks({ secret: process.env.LIVEBLOCKS_SECRET_KEY! });
  const session = liveblocks.prepareSession(viewer.id, { userInfo: { name: viewer.name } });
  session.allow(room as string, roomPermissions(access.access) as Parameters<typeof session.allow>[1]);
  const { status, body } = await session.authorize();
  return new Response(body, { status, headers: { 'content-type': 'application/json' } });
}
