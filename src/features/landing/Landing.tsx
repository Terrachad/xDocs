import Link from 'next/link';
import { Wordmark } from '@/components/Wordmark';
import { TEMPLATE_HINTS, TEMPLATE_NAMES, type Template } from '@/lib/templates';
import { ModeSwitch } from '@/features/home/ModeSwitch';
import { TemplateArt } from '@/features/home/TemplateArt';
import { HeroArt } from './HeroArt';
import styles from './Landing.module.css';

const MAKE_ACCOUNT = '/sign-in?mode=create';
const TEMPLATE_ORDER: Template[] = ['notes', 'plan', 'retro', 'sample'];

const BEATS = [
  {
    word: 'Write it.',
    text: 'Pages with headings, lists, to-dos, tables and comments. Several people type in the same paragraph at once, and every word survives.',
  },
  {
    word: 'Draw it.',
    text: 'Boards with stickies, shapes, connectors, a pen and sections, and boards inside boards, as deep as the work goes.',
  },
  {
    word: 'Link it.',
    text: 'Pages sit on the board as cards. Open one to read and write; pull back and it is a card again, joined to what it belongs with.',
  },
];

/** The front door for someone not signed in: what xDocs is, shown rather than listed, and the way in. */
export function Landing() {
  return (
    <main className={styles.lander}>
      <header className="topbar">
        <Wordmark />
        <nav className="topbar-end" aria-label="Account">
          <ModeSwitch />
          <Link href="/sign-in" className={styles.signIn}>
            Sign in
          </Link>
        </nav>
      </header>

      <section className={styles.hero}>
        <div className={styles.heroText}>
          <h1 className={styles.lede}>
            Pages and boards on <span className={styles.marked}>one live surface</span>.
          </h1>
          <p className={styles.sub}>Write the plan on a page, draw the path on the board, and work on both with everyone at once.</p>
          <div className={styles.start}>
            <Link href={MAKE_ACCOUNT} className={styles.new}>
              Make an account
            </Link>
            <Link href="/sign-in" className={styles.quiet}>
              I have one: sign in
            </Link>
          </div>
        </div>
        <HeroArt />
        <p className={styles.word} aria-hidden="true">
          Surfaces
        </p>
      </section>

      <section className={styles.beats} aria-label="What a surface holds">
        {BEATS.map((beat, k) => (
          <article key={beat.word} className={styles.beat} data-beat={k}>
            <h2 className={styles.beatWord}>{beat.word}</h2>
            <p className={styles.beatText}>{beat.text}</p>
          </article>
        ))}
      </section>

      <section className={styles.part} aria-labelledby="starts-title">
        <h2 className={styles.partTitle} id="starts-title">
          Start from a meeting, a plan, a retrospective or a portfolio, or from nothing at all.
        </h2>
        <ul className={styles.templates}>
          {TEMPLATE_ORDER.map((template) => (
            <li key={template}>
              <Link href={MAKE_ACCOUNT} className={styles.template} data-template={template}>
                <span className={styles.templateArt}>
                  <TemplateArt template={template} />
                </span>
                <span className={styles.templateText}>
                  <span className={styles.templateName}>{TEMPLATE_NAMES[template]}</span>
                  <span className={styles.templateHint}>{TEMPLATE_HINTS[template]}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className={styles.closing}>
        <p className={styles.closingLine}>Open your first surface.</p>
        <Link href={MAKE_ACCOUNT} className={styles.new}>
          Make an account
        </Link>
      </section>

      <footer className={styles.foot}>
        <span>xDocs</span>
        <span>Pages and boards on one live surface</span>
        <Link href="/sign-in">Sign in</Link>
      </footer>
    </main>
  );
}
