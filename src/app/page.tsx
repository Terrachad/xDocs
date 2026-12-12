import { Home } from '@/features/home/Home';
import { Landing } from '@/features/landing/Landing';
import { listSurfaces } from '@/server/surfaces';
import { getViewer } from '@/server/session';

// The front door: the landing page for anyone not signed in, your surfaces for a member.
export default async function FrontPage() {
  const viewer = await getViewer();
  if (!viewer || viewer.isGuest) return <Landing />;
  const surfaces = await listSurfaces(viewer.id);
  return <Home name={viewer.name} surfaces={surfaces} />;
}
