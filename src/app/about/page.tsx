import type { Metadata } from 'next';
import { Landing } from '@/features/landing/Landing';
import { getViewer } from '@/server/session';

export const metadata: Metadata = { title: 'About xDocs' };

// The landing page for everyone, signed in or not: what xDocs is, one step from a member's surfaces.
export default async function AboutPage() {
  const viewer = await getViewer();
  return <Landing who={viewer ? { name: viewer.name, guest: viewer.isGuest } : null} />;
}
