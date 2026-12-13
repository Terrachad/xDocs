import Link from 'next/link';
import type { SurfaceSummary } from '@/server/surfaces';
import { Band } from '@/ui/Band';
import { PageFoot } from '@/ui/PageFoot';
import { NewSurface } from './NewSurface';
import { SurfaceList } from './SurfaceList';
import styles from './Home.module.css';

/** The line under the word: what to do when there is nothing yet, or how many others shared with you. */
function summary(surfaces: SurfaceSummary[]) {
  const shared = surfaces.filter((item) => item.access !== 'owner').length;
  if (!surfaces.length) return 'Nothing here yet. Start with a blank surface, or one of the templates.';
  return shared ? `${shared} shared with you` : null;
}

/**
 * Your surfaces: the member's own place. The title and what they have, the one way to make a new one, then
 * their work, found by name and grouped by when it was last touched. What xDocs is lives one step away.
 */
export function Home({ name, surfaces }: { name: string; surfaces: SurfaceSummary[] }) {
  return (
    <>
      <Band who={{ name, guest: false }} where="surfaces" />
      <main className={`page ${styles.home}`}>
        <div className={styles.head}>
          <div className={styles.headText}>
            <h1 className={styles.display} aria-label="Your surfaces">
              Surfaces
              {surfaces.length > 0 && (
                <sup className={styles.count} aria-hidden="true">
                  {surfaces.length}
                </sup>
              )}
            </h1>
            {summary(surfaces) && <p className="page-sub">{summary(surfaces)}</p>}
          </div>
          <NewSurface />
        </div>

        {surfaces.length > 0 && (
          <section className="page-section" aria-label="Your surfaces">
            <SurfaceList surfaces={surfaces} />
          </section>
        )}

        <PageFoot>
          <Link href="/about" className="link-quiet">
            About xDocs
          </Link>
        </PageFoot>
      </main>
    </>
  );
}
