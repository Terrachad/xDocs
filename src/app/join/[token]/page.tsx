import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getViewer } from '@/server/session';
import { join, peekLink } from '@/server/sharing';
import { Notice } from '@/ui/Notice';

export const metadata: Metadata = { title: 'Join a surface · xDocs' };

type Props = { params: Promise<{ token: string }> };

// A shared link: checked first, so a link that opens nothing says so before anyone is asked for a name. A live
// one lets a signed-in person straight in, and asks anyone else for a name (or an account) on the way.
export default async function JoinPage({ params }: Props) {
  const { token } = await params;
  const viewer = await getViewer();
  const link = await peekLink(token);
  if (!link) {
    const member = Boolean(viewer && !viewer.isGuest);
    return (
      <Notice
        who={viewer ? { name: viewer.name, guest: viewer.isGuest } : null}
        title="This link no longer opens anything"
        text="Its owner turned it off, or the surface is gone. Ask them for a new one."
        action={member || viewer?.isGuest ? { href: '/surfaces', label: 'Your surfaces' } : { href: '/', label: 'About xDocs' }}
      />
    );
  }
  if (!viewer) redirect(`/sign-in?${new URLSearchParams({ next: `/join/${token}`, guest: '1' })}`);
  const surfaceId = await join(token, viewer.id);
  if (surfaceId) redirect(`/s/${surfaceId}`);
  redirect('/surfaces');
}
