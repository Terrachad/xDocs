import Link from 'next/link';
import { Wordmark } from '@/components/Wordmark';
import { ColourSwitch } from './ColourSwitch';
import { SignOutLink } from './SignOutLink';

type Where = 'surfaces' | 'about' | 'account' | 'sign-in' | 'make-account' | 'other';
type Who = { name: string; guest: boolean } | null;

/**
 * The top row of every page that is not a surface, the same as MeetSphere's: the wordmark, then quiet links, a
 * hairline and the person's name (their account), then Sign out, and Colour at the end. On a phone the name and Sign out give way to
 * Account (signing out lives there). Signed out, the one link is the way in.
 */
export function Band({ who, where }: { who: Who; where: Where }) {
  const here = (page: Where) => (where === page ? { 'aria-current': 'page' as const } : {});
  return (
    <header className="topbar">
      <Wordmark />
      <nav className="topbar-end" aria-label="Account">
        {!who &&
          (where === 'sign-in' || where === 'make-account' ? (
            <Link href="/" className="link-quiet">
              About
            </Link>
          ) : (
            <Link href="/sign-in" className="link-quiet">
              Sign in
            </Link>
          ))}
        {who?.guest && (
          <>
            <Link href="/sign-in?mode=create" className="link-quiet">
              Make an account
            </Link>
            <SignOutLink />
          </>
        )}
        {(!who || who.guest) && <ColourSwitch />}
        {who && !who.guest && (
          <>
            {where !== 'surfaces' && (
              <Link href="/surfaces" className="link-quiet">
                Your surfaces
              </Link>
            )}
            <Link href="/" className="link-quiet band-wide" {...here('about')}>
              About
            </Link>
            <span className="topbar-rule band-wide" aria-hidden="true" />
            <Link href="/settings" className="link-quiet band-wide band-name" title="Your account" data-name {...here('account')}>
              <span>{who.name}</span>
            </Link>
            <span className="band-wide">
              <SignOutLink />
            </span>
            <ColourSwitch />
            {/* A phone: the person's initial, for their account (signing out and About live there and in the foot). */}
            <Link href="/settings" className="band-avatar band-narrow" aria-label="Your account" title="Your account" {...here('account')}>
              {(who.name.trim()[0] ?? '?').toUpperCase()}
            </Link>
          </>
        )}
      </nav>
    </header>
  );
}
