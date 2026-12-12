import type { SurfaceSummary } from '@/server/surfaces';
import { newSurface } from '@/server/surface-actions';
import { Wordmark } from '@/components/Wordmark';
import { TEMPLATE_HINTS, TEMPLATE_NAMES, type Template } from '@/lib/templates';
import { ModeSwitch } from './ModeSwitch';
import { SignOut } from './SignOut';
import { SurfaceList } from './SurfaceList';
import { TemplateArt } from './TemplateArt';
import styles from './Home.module.css';

const TEMPLATE_ORDER: Template[] = ['notes', 'plan', 'retro', 'sample'];

export function Home({ name, surfaces }: { name: string; surfaces: SurfaceSummary[] }) {
  const first = name.trim().split(/\s+/)[0] || name;
  const count = surfaces.length;
  return (
    <main className={styles.home}>
      <header className="topbar">
        <Wordmark />
        <nav className="topbar-end" aria-label="Account">
          <ModeSwitch />
          <a href="/settings" className={styles.account} aria-label={name} title="Your account">
            <span className={styles.avatar} aria-hidden="true">
              {first.slice(0, 1).toUpperCase()}
            </span>
            <span className={styles.accountName} aria-hidden="true">
              {name}
            </span>
          </a>
          <SignOut />
        </nav>
      </header>

      <header className={styles.head}>
        <h1 className={styles.title}>Surfaces</h1>
        <div className={styles.headSide}>
          <p className={styles.lede}>Pages and boards on one live surface. Open a card to step inside it; pull back to come home.</p>
          <form action={newSurface}>
            <button type="submit" className={styles.new}>
              <span className={styles.plus} aria-hidden="true" />
              <span>New surface</span>
            </button>
          </form>
        </div>
      </header>

      <section className={styles.part} aria-labelledby="templates-title">
        <h2 className={styles.partTitle} id="templates-title">
          Start from
        </h2>
        <ul className={styles.templates}>
          {TEMPLATE_ORDER.map((template, k) => (
            <li key={template} className={styles.rise} style={{ '--i': k } as React.CSSProperties}>
              <form action={newSurface}>
                <input type="hidden" name="template" value={template} />
                <button type="submit" className={styles.template} data-template={template}>
                  <span className={styles.templateArt}>
                    <TemplateArt template={template} />
                  </span>
                  <span className={styles.templateText}>
                    <span className={styles.templateName}>{TEMPLATE_NAMES[template]}</span>
                    <span className={styles.templateHint}>{TEMPLATE_HINTS[template]}</span>
                  </span>
                </button>
              </form>
            </li>
          ))}
        </ul>
      </section>

      <section className={styles.part} aria-labelledby="yours-title">
        <h2 className={styles.partTitle} id="yours-title">
          Yours and shared
          {count > 0 && <span className={styles.count}>{count}</span>}
        </h2>
        {count > 0 ? (
          <SurfaceList surfaces={surfaces} />
        ) : (
          <div className={styles.empty}>
            <p className={styles.emptyTitle}>Nothing here yet.</p>
            <p className={styles.emptyText}>
              Start a blank surface or one of the templates above. Each holds its pages, its boards and everyone working on them.
            </p>
          </div>
        )}
      </section>

      <footer className={styles.foot}>
        <span>xDocs</span>
        <span>Pages and boards on one live surface</span>
      </footer>
    </main>
  );
}
