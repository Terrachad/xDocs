import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Surface } from '@/features/surface/Surface';
import { callBoardEnabled, callOrigins } from '@/server/call-board';
import { syncEnabled } from '@/server/sync';
import { accessTo } from '@/server/surfaces';
import { getViewer, requireViewer } from '@/server/session';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; call?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const viewer = await getViewer();
  const surface = viewer ? await accessTo(id, viewer.id) : null;
  return { title: surface ? `${surface.title} · xDocs` : 'xDocs' };
}

export default async function SurfacePage({ params, searchParams }: Props) {
  const { id } = await params;
  const { from, call } = await searchParams;
  const viewer = await requireViewer(`/s/${id}`);
  const surface = await accessTo(id, viewer.id);
  if (!surface) notFound();
  // A copy is filled from its original only by its owner, and only from a surface they can edit.
  const original = from && surface.access === 'owner' ? await accessTo(from, viewer.id) : null;
  const copyFrom = original && (original.access === 'owner' || original.access === 'edit') ? from : null;
  return (
    <Surface
      id={id}
      title={surface.title}
      template={surface.template}
      live={syncEnabled()}
      readOnly={surface.access === 'view' || surface.access === 'comment'}
      canShare={surface.access === 'owner'}
      canComment={surface.access !== 'view'}
      copyFrom={copyFrom}
      callOrigins={call === '1' && callBoardEnabled() ? callOrigins().join(',') : null}
      callStart={call !== '1' && callBoardEnabled() ? (callOrigins()[0] ?? null) : null}
    />
  );
}
