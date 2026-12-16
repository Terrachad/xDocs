import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { isMeetingCode } from '@/lib/call-pass';
import { meetingBoardFor } from '@/server/call-board';
import { getViewer } from '@/server/session';
import { Notice } from '@/ui/Notice';

export const metadata: Metadata = { title: 'A meeting’s board · xDocs' };

type Props = { params: Promise<{ code: string }> };

// A MeetSphere meeting's board after the call, linked from the meetings it lists. It opens for anyone xDocs
// already lets in; everyone else hears the same thing whether the meeting had a board or not.
export default async function MeetingBoardPage({ params }: Props) {
  const { code } = await params;
  if (!isMeetingCode(code)) notFound();
  const signIn = `/sign-in?next=${encodeURIComponent(`/meeting/${code}`)}`;
  const viewer = await getViewer();
  if (!viewer) redirect(signIn);
  const surfaceId = await meetingBoardFor(code, viewer.id);
  if (surfaceId) redirect(`/s/${surfaceId}`);
  return (
    <Notice
      who={{ name: viewer.name, guest: viewer.isGuest }}
      title="No board to open here"
      text="Nobody opened a board in that call, or it was never shared with this account. Whoever opened it can share it with you."
      action={viewer.isGuest ? { href: signIn, label: 'Sign in' } : { href: '/surfaces', label: 'Your surfaces' }}
    />
  );
}
