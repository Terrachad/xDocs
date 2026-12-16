import { NextResponse } from 'next/server';
import { cleanAnchor, isAnchor } from '@/lib/anchors';
import { deleteComment, editComment, listThreads, reply, resolveThread, startThread } from '@/server/comments';
import { getViewer } from '@/server/session';

type Params = { params: Promise<{ id: string }> };

/** A surface's comment threads. */
export async function GET(_request: Request, { params }: Params) {
  const viewer = await getViewer();
  if (!viewer) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  const { id } = await params;
  const threads = await listThreads(id, viewer.id);
  if (!threads) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  return NextResponse.json({ threads, me: viewer.id });
}

type Action =
  | { action: 'start'; anchor: unknown; body: string }
  | { action: 'reply'; threadId: string; body: string }
  | { action: 'resolve'; threadId: string; resolved: boolean }
  | { action: 'edit'; commentId: string; body: string }
  | { action: 'delete'; commentId: string };

/** One change to the comments; the answer is the surface's threads as they now are. */
export async function POST(request: Request, { params }: Params) {
  const viewer = await getViewer();
  if (!viewer) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  const { id } = await params;
  const input = (await request.json().catch(() => null)) as Action | null;
  if (!input || typeof input !== 'object') return NextResponse.json({ error: 'Nothing to do.' }, { status: 400 });
  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  let done: boolean | string | null = false;
  if (input.action === 'start' && isAnchor(input.anchor)) done = await startThread(id, viewer.id, cleanAnchor(input.anchor), text(input.body));
  else if (input.action === 'reply') done = await reply(text(input.threadId), viewer.id, text(input.body), id);
  else if (input.action === 'resolve') done = await resolveThread(text(input.threadId), viewer.id, Boolean(input.resolved), id);
  else if (input.action === 'edit') done = await editComment(text(input.commentId), viewer.id, text(input.body), id);
  else if (input.action === 'delete') done = await deleteComment(text(input.commentId), viewer.id, id);
  if (!done) return NextResponse.json({ error: 'That could not be done.' }, { status: 403 });
  return NextResponse.json({ threads: await listThreads(id, viewer.id), me: viewer.id, threadId: typeof done === 'string' ? done : null });
}
