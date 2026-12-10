import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { accessTo } from '@/server/surfaces';
import { requireMember } from '@/server/session';

type Props = { params: Promise<{ id: string }> };

export const metadata: Metadata = { title: 'xDocs' };

export default async function SurfacePage({ params }: Props) {
  const { id } = await params;
  const viewer = await requireMember(`/s/${id}`);
  const surface = await accessTo(id, viewer.id);
  if (!surface) notFound();
  return (
    <main>
      <h1 style={{ position: 'fixed', left: 'var(--side)', top: 96, margin: 0, font: '500 15px var(--text)', color: 'var(--board-muted)' }}>
        {surface.title}
      </h1>
    </main>
  );
}
