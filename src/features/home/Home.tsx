import type { SurfaceSummary } from '@/server/surfaces';
import { newSurface } from '@/server/surface-actions';
import { Wordmark } from '@/components/Wordmark';
import { TEMPLATE_HINTS, TEMPLATE_NAMES, type Template } from '@/lib/templates';
import { SignOut } from './SignOut';
import { SurfaceList } from './SurfaceList';
import styles from './Home.module.css';

const TEMPLATE_ORDER: Template[] = ['notes', 'plan', 'retro', 'sample'];

export function Home({ name, surfaces }: { name: string; surfaces: SurfaceSummary[] }) {
  return (
    <main className={styles.home}>
      <Wordmark />
      <header className={styles.head}>
        <h1 className={styles.title}>Surfaces</h1>
        <div className={styles.who}>
          <a href="/settings" className={styles.account}>
            {name}
          </a>
          <SignOut />
        </div>
      </header>

      <SurfaceList surfaces={surfaces}>
        <li>
          <form action={newSurface}>
            <button type="submit" className={styles.new}>
              <span className={styles.plus} aria-hidden="true" />
              <span>New surface</span>
            </button>
          </form>
        </li>
        <li>
          <div className={styles.templates}>
            <p className={styles.templatesTitle}>From a template</p>
            {TEMPLATE_ORDER.map((template) => (
              <form key={template} action={newSurface}>
                <input type="hidden" name="template" value={template} />
                <button type="submit" className={styles.template}>
                  <span>{TEMPLATE_NAMES[template]}</span>
                  <span className={styles.templateHint}>{TEMPLATE_HINTS[template]}</span>
                </button>
              </form>
            ))}
          </div>
        </li>
      </SurfaceList>
    </main>
  );
}
