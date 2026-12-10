import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Surface } from '@/features/surface/Surface';
import { liveEnabled } from '@/server/live';
import { accessTo } from '@/server/surfaces';
import { getViewer, requireViewer } from '@/server/session';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const viewer = await getViewer();
  const surface = viewer ? await accessTo(id, viewer.id) : null;
  return { title: surface ? `${surface.title} · xDocs` : 'xDocs' };
}

export default async function SurfacePage({ params }: Props) {
  const { id } = await params;
  const viewer = await requireViewer(`/s/${id}`);
  const surface = await accessTo(id, viewer.id);
  if (!surface) notFound();
  return (
    <Surface
      id={id}
      title={surface.title}
      sample={surface.template === 'sample'}
      live={liveEnabled()}
      readOnly={surface.access === 'view' || surface.access === 'comment'}
      canShare={surface.access === 'owner'}
    />
  );
}
