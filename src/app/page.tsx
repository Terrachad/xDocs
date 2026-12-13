import { Landing } from '@/features/landing/Landing';
import { getViewer } from '@/server/session';

// The front door, for everyone: what xDocs is, and the way in; a member's way to their surfaces stands in it.
export default async function FrontPage() {
  const viewer = await getViewer();
  return <Landing who={viewer ? { name: viewer.name, guest: viewer.isGuest } : null} />;
}
