import Link from 'next/link';
import type { SurfaceSummary } from '@/server/surfaces';
import { newSampleSurface, newSurface } from '@/server/surface-actions';
import { Wordmark } from '@/components/Wordmark';
import { DeleteSurface } from './DeleteSurface';
import { Miniature } from './Miniature';
import { SignOut } from './SignOut';
import styles from './Home.module.css';

const ACCESS_LABELS = { owner: 'Yours', edit: 'Can edit', comment: 'Can comment', view: 'Can view' } as const;

const changed = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function Home({ name, surfaces }: { name: string; surfaces: SurfaceSummary[] }) {
  return (
    <main className={styles.home}>
      <Wordmark />
      <header className={styles.head}>
        <h1 className={styles.title}>Surfaces</h1>
        <div className={styles.who}>
          <span>{name}</span>
          <SignOut />
        </div>
      </header>

      <ul className={styles.grid}>
        <li>
          <form action={newSurface}>
            <button type="submit" className={styles.new}>
              <span className={styles.plus} aria-hidden="true" />
              <span>New surface</span>
            </button>
          </form>
        </li>
        {surfaces.length === 0 && (
          <li>
            <form action={newSampleSurface}>
              <button type="submit" className={styles.new}>
                <span className={styles.sampleMark} aria-hidden="true" />
                <span>Open the sample: five case pages on a board</span>
              </button>
            </form>
          </li>
        )}
        {surfaces.map((item) => (
          <li key={item.id} className={styles.item}>
            <Link href={`/s/${item.id}`} className={styles.card}>
              {item.preview ? <Miniature preview={item.preview} /> : <span className={styles.blank}>Nothing here yet</span>}
              <span className={styles.cardText}>
                <span className={styles.cardTitle}>{item.title}</span>
                <span className={styles.meta}>
                  {ACCESS_LABELS[item.access]} · {changed.format(item.updatedAt)}
                </span>
              </span>
            </Link>
            {item.access === 'owner' && <DeleteSurface id={item.id} title={item.title} />}
          </li>
        ))}
      </ul>
    </main>
  );
}
