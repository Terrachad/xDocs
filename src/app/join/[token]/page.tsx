import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Wordmark } from '@/components/Wordmark';
import { getViewer } from '@/server/session';
import { join } from '@/server/sharing';
import styles from './join.module.css';

export const metadata: Metadata = { title: 'Join a surface · xDocs' };

type Props = { params: Promise<{ token: string }> };

export default async function JoinPage({ params }: Props) {
  const { token } = await params;
  const viewer = await getViewer();
  if (!viewer) redirect(`/sign-in?${new URLSearchParams({ next: `/join/${token}`, guest: '1' })}`);
  const surfaceId = /^[0-9a-zA-Z]{10,40}$/.test(token) ? await join(token, viewer.id) : null;
  if (surfaceId) redirect(`/s/${surfaceId}`);
  return (
    <main className={styles.page}>
      <header className="topbar">
        <Wordmark />
      </header>
      <h1 className={styles.title}>This link no longer opens anything</h1>
      <p className={styles.text}>Its owner may have turned it off. Ask them for a new one.</p>
      <Link href="/" className={styles.home}>
        Go to your surfaces
      </Link>
    </main>
  );
}
