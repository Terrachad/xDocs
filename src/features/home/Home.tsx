import Link from 'next/link';
import type { SurfaceSummary } from '@/server/surfaces';
import { newSurface } from '@/server/surface-actions';
import { Band } from '@/ui/Band';
import { PageFoot } from '@/ui/PageFoot';
import { SurfaceList } from './SurfaceList';
import { TemplateChooser } from './TemplateChooser';
import styles from './Home.module.css';

/** What a member has, in a line: how many surfaces, and how many of those others shared with them. */
function summary(surfaces: SurfaceSummary[]) {
  const shared = surfaces.filter((item) => item.access !== 'owner').length;
  if (!surfaces.length) return 'Nothing here yet. Start a surface: a blank one, or one from a template.';
  const all = `${surfaces.length} ${surfaces.length === 1 ? 'surface' : 'surfaces'}`;
  return shared ? `${all}, ${shared} shared with you.` : `${all}.`;
}

/**
 * Your surfaces: the member's own place. Their work first, the one way to start beside it, nothing to read
 * past on the way; what xDocs is lives one step away, at About xDocs.
 */
export function Home({ name, surfaces }: { name: string; surfaces: SurfaceSummary[] }) {
  return (
    <>
      <Band who={{ name, guest: false }} where="surfaces" />
      <main className={`page ${styles.home}`}>
        <h1 className="page-title">Your surfaces</h1>
        <p className="page-sub">{summary(surfaces)}</p>

        <div className={`page-section row-wrap ${styles.start}`}>
          <form action={newSurface}>
            <button type="submit" className="btn btn-primary btn-lg">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
              New surface
            </button>
          </form>
          <TemplateChooser />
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
