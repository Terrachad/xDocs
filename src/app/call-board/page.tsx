import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CallBoardDoor } from '@/features/call-board/CallBoardDoor';
import { callBoardEnabled, callOrigins } from '@/server/call-board';

export const metadata: Metadata = { title: 'Board · xDocs' };

/** Opened inside a MeetSphere call, which hands over its pass by message, never through the address. */
export default function CallBoardPage() {
  if (!callBoardEnabled()) notFound();
  return <CallBoardDoor origins={callOrigins()} />;
}
