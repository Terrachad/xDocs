import { Home } from '@/features/home/Home';
import { listSurfaces } from '@/server/surfaces';
import { requireMember } from '@/server/session';

export default async function HomePage() {
  const viewer = await requireMember('/');
  const surfaces = await listSurfaces(viewer.id);
  return <Home name={viewer.name} surfaces={surfaces} />;
}
