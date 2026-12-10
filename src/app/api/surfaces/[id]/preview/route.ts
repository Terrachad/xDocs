import type { Preview } from '@/lib/preview';
import { getViewer } from '@/server/session';
import { savePreview } from '@/server/surfaces';

type Context = { params: Promise<{ id: string }> };

/** The board posts its miniature here, also as the page unloads, so the home screen is never behind. */
export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  const viewer = await getViewer();
  if (!viewer) return new Response(null, { status: 401 });
  const preview = (await request.json().catch(() => undefined)) as Preview | null | undefined;
  if (preview === undefined) return new Response(null, { status: 400 });
  await savePreview(id, viewer.id, preview);
  return new Response(null, { status: 204 });
}
