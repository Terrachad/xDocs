import { figJamLink, itemsFromFigJam } from '@/lib/figjam';
import { getViewer } from '@/server/session';
import { accessTo } from '@/server/surfaces';

type Params = { params: Promise<{ id: string }> };

/** More than this many things from one board would bury the board they land on; the rest stay in FigJam. */
const MAX_ITEMS = 400;

/**
 * Reads a FigJam board for someone who can edit this surface, with the server's own Figma token, and answers
 * with its things as xDocs items in FigJam's coordinates. Without a token the answer says so, and the board
 * offers the live embed instead, which needs none.
 */
export async function POST(request: Request, { params }: Params) {
  const viewer = await getViewer();
  if (!viewer) return Response.json({ error: 'signed-out' }, { status: 401 });
  const { id } = await params;
  const access = await accessTo(id, viewer.id);
  if (!access || (access.access !== 'owner' && access.access !== 'edit')) return Response.json({ error: 'no-access' }, { status: 403 });
  const body = (await request.json().catch(() => null)) as { url?: unknown } | null;
  const link = typeof body?.url === 'string' ? figJamLink(body.url) : null;
  if (!link) return Response.json({ error: 'not-a-board' }, { status: 400 });
  const token = process.env.FIGMA_ACCESS_TOKEN;
  if (!token) return Response.json({ error: 'no-token' }, { status: 503 });
  const response = await fetch(`https://api.figma.com/v1/files/${encodeURIComponent(link.key)}`, {
    headers: { 'X-Figma-Token': token },
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  if (!response) return Response.json({ error: 'unreachable' }, { status: 502 });
  if (response.status === 403 || response.status === 404) return Response.json({ error: 'not-shared' }, { status: 404 });
  if (response.status === 429) return Response.json({ error: 'busy' }, { status: 429 });
  if (!response.ok) return Response.json({ error: 'figma' }, { status: 502 });
  const file = (await response.json().catch(() => null)) as { name?: unknown } | null;
  if (!file) return Response.json({ error: 'figma' }, { status: 502 });
  const items = itemsFromFigJam(file as Parameters<typeof itemsFromFigJam>[0]);
  return Response.json({ name: typeof file.name === 'string' ? file.name : link.name, items: items.slice(0, MAX_ITEMS), more: items.length > MAX_ITEMS });
}
