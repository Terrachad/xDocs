import Link from 'next/link';
import { TEMPLATE_HINTS, TEMPLATE_NAMES, type Template } from '@/lib/templates';
import { newSurface } from '@/server/surface-actions';
import { Band } from '@/ui/Band';
import { PageFoot } from '@/ui/PageFoot';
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

/**
 * What xDocs is, shown rather than listed. The front door for someone not signed in; for a member it stays one
 * step away (About xDocs, at /about), with the way back to their surfaces where the sign-in was, and the
 * templates making a surface straight away.
 */
export function Landing({ who = null }: { who?: { name: string; guest: boolean } | null }) {
  const member = Boolean(who && !who.guest);
  return (
    <main className={styles.lander}>
      <Band who={who} where="about" />

      <section className={styles.hero}>
        <div className={styles.heroText}>
          <h1 className={styles.lede}>
            Pages and boards on one live surface.
          </h1>
          <p className={styles.sub}>Write the plan on a page, draw the path on the board, and work on both with everyone at once.</p>
          <div className={styles.start}>
            {member ? (
              <Link href="/" className={styles.new}>
                Your surfaces
              </Link>
            ) : (
              <>
                <Link href={MAKE_ACCOUNT} className={styles.new}>
                  Make an account
                </Link>
                <Link href="/sign-in" className={styles.quiet}>
                  I have one: sign in
                </Link>
              </>
            )}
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
              {member ? (
                <form action={newSurface}>
                  <input type="hidden" name="template" value={template} />
                  <button type="submit" className={styles.template} data-template={template}>
                    <TemplateCard template={template} />
                  </button>
                </form>
              ) : (
                <Link href={MAKE_ACCOUNT} className={styles.template} data-template={template}>
                  <TemplateCard template={template} />
                </Link>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className={styles.closing}>
        <p className={styles.closingLine}>{member ? 'Back to your work.' : 'Open your first surface.'}</p>
        <Link href={member ? '/' : MAKE_ACCOUNT} className={styles.new}>
          {member ? 'Your surfaces' : 'Make an account'}
        </Link>
      </section>

      <div className={styles.footRoom}>
        <PageFoot>
          {member ? (
            <Link href="/" className="link-quiet">
              Your surfaces
            </Link>
          ) : (
            <Link href="/sign-in" className="link-quiet">
              Sign in
            </Link>
          )}
        </PageFoot>
      </div>
    </main>
  );
}

function TemplateCard({ template }: { template: Template }) {
  return (
    <>
      <span className={styles.templateArt}>
        <TemplateArt template={template} />
      </span>
      <span className={styles.templateText}>
        <span className={styles.templateName}>{TEMPLATE_NAMES[template]}</span>
        <span className={styles.templateHint}>{TEMPLATE_HINTS[template]}</span>
      </span>
    </>
  );
}
