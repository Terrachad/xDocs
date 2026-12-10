import { readImage } from '@/server/images';
import { getViewer } from '@/server/session';

type Params = { params: Promise<{ id: string; image: string }> };

/** An image on a surface's board. Its address never changes, so browsers keep it. */
export async function GET(_request: Request, { params }: Params) {
  const viewer = await getViewer();
  if (!viewer) return new Response('Sign in first.', { status: 401 });
  const { id, image } = await params;
  const found = await readImage(id, viewer.id, image);
  if (!found) return new Response('Not found.', { status: 404 });
  return new Response(found.bytes, {
    headers: { 'content-type': found.type, 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' },
  });
}
