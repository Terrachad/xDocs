import type { Metadata } from 'next';
import { Home } from '@/features/home/Home';
import { listSurfaces } from '@/server/surfaces';
import { requireMember } from '@/server/session';

export const metadata: Metadata = { title: 'Your surfaces · xDocs' };

// A member's own place: every surface they own or were let into.
export default async function SurfacesPage() {
  const viewer = await requireMember('/surfaces');
  const surfaces = await listSurfaces(viewer.id);
  return <Home name={viewer.name} surfaces={surfaces} />;
}
