import { NextResponse } from 'next/server';
import { MAX_IMAGE_BYTES, saveImage } from '@/server/images';
import { getViewer } from '@/server/session';

type Params = { params: Promise<{ id: string }> };

/** Takes an image for a surface's board and answers with the address it is served from. */
export async function POST(request: Request, { params }: Params) {
  const viewer = await getViewer();
  if (!viewer) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  const { id } = await params;
  const length = Number(request.headers.get('content-length') ?? 0);
  if (length > MAX_IMAGE_BYTES) return NextResponse.json({ error: 'That image is too large.' }, { status: 413 });
  const bytes = new Uint8Array(await request.arrayBuffer());
  const src = await saveImage(id, viewer.id, request.headers.get('content-type') ?? '', bytes);
  if (!src) return NextResponse.json({ error: 'That image could not be kept.' }, { status: 400 });
  return NextResponse.json({ src });
}
