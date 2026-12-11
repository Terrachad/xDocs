import type { SurfaceSummary } from '@/server/surfaces';
import { newSurface } from '@/server/surface-actions';
import { Wordmark } from '@/components/Wordmark';
import { TEMPLATE_HINTS, TEMPLATE_NAMES, type Template } from '@/lib/templates';
import { HeroBoard } from './HeroBoard';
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
      <Wordmark />
      <nav className={styles.bar} aria-label="Account">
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

      <section className={styles.hero}>
        <h1 className={styles.title}>Surfaces</h1>
        <div className={styles.heroText}>
          <p className={styles.hello}>Hello, {first}</p>
          <p className={styles.lede}>
            Pages and boards on <span className={styles.marked}>one live surface</span>. Write the plan, draw the path, and work on both with
            everyone at once.
          </p>
          <div className={styles.start}>
            <form action={newSurface}>
              <button type="submit" className={styles.new}>
                <span className={styles.plus} aria-hidden="true" />
                <span>New surface</span>
              </button>
            </form>
            <a href="#templates" className={styles.toTemplates}>
              Or start from a template
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 5v14M6 13l6 6 6-6" />
              </svg>
            </a>
          </div>
        </div>
        <HeroBoard />
      </section>

      <section className={styles.part} id="templates" aria-labelledby="templates-title">
        <h2 className={styles.partTitle} id="templates-title">
          Start from a template
        </h2>
        <ul className={styles.templates}>
          {TEMPLATE_ORDER.map((template, k) => (
            <li key={template} className={styles.rise} style={{ '--i': k } as React.CSSProperties}>
              <form action={newSurface}>
                <input type="hidden" name="template" value={template} />
                <button type="submit" className={styles.template} data-template={template}>
                  <span className={styles.templateName}>{TEMPLATE_NAMES[template]}</span>
                  <span className={styles.templateHint}>{TEMPLATE_HINTS[template]}</span>
                  <span className={styles.templateArt}>
                    <TemplateArt template={template} />
                  </span>
                  <svg className={styles.templateGo} viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M5 12h14M13 6l6 6-6 6" />
                  </svg>
                </button>
              </form>
            </li>
          ))}
        </ul>
      </section>

      <section className={styles.part} aria-labelledby="yours-title">
        <h2 className={styles.partTitle} id="yours-title">
          Your surfaces
          {count > 0 && <span className={styles.count}>{String(count).padStart(2, '0')}</span>}
        </h2>
        {count > 0 ? (
          <SurfaceList surfaces={surfaces} />
        ) : (
          <div className={styles.empty}>
            <p className={styles.emptyTitle}>Your surfaces gather here.</p>
            <p className={styles.emptyText}>Start a blank one or take a template: each surface holds its pages, its boards and everyone working on them.</p>
          </div>
        )}
      </section>

      <footer className={styles.foot}>
        <p className={styles.footLine} aria-hidden="true">
          <span>Write it.</span>
          <span>Draw it.</span>
          <span>Link it.</span>
        </p>
        <p className={styles.footNote}>
          <span>xDocs</span>
          <span>Pages and boards on one live surface</span>
        </p>
      </footer>
    </main>
  );
}
