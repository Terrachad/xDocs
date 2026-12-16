import type { SurfaceSummary } from '@/server/surfaces';
import { Band } from '@/ui/Band';
import { NewSurface } from './NewSurface';
import type { SurfaceView } from '@/lib/surface-view';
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
export function Home({ name, viewerId, surfaces, view }: { name: string; viewerId: string; surfaces: SurfaceSummary[]; view: SurfaceView }) {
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

        {/* Its controls (and Colour) stay up here even before there is a surface; the page has no foot. */}
        <section className="page-section" aria-label="Your surfaces">
          <SurfaceList surfaces={surfaces} view={view} viewerId={viewerId} />
        </section>
      </main>
    </>
  );
}
