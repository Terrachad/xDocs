import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { Home } from '@/features/home/Home';
import { VIEW_COOKIE, viewFrom } from '@/lib/surface-view';
import { listSurfaces } from '@/server/surfaces';
import { requireMember } from '@/server/session';

export const metadata: Metadata = { title: 'Your surfaces · xDocs' };

// A member's own place: every surface they own or were let into.
export default async function SurfacesPage() {
  const viewer = await requireMember('/surfaces');
  const surfaces = await listSurfaces(viewer.id);
  // List or tiles, as the reader left it.
  const view = viewFrom((await cookies()).get(VIEW_COOKIE)?.value);
  return <Home name={viewer.name} viewerId={viewer.id} surfaces={surfaces} view={view} />;
}
