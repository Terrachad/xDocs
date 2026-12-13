import Link from 'next/link';
import { Wordmark } from '@/components/Wordmark';
import { SignOutLink } from './SignOutLink';

type Where = 'surfaces' | 'about' | 'account' | 'sign-in' | 'make-account' | 'other';
type Who = { name: string; guest: boolean } | null;

/**
 * The top row of every page that is not a surface, the same as MeetSphere's: the wordmark, then quiet links, a
 * hairline and the person's name (their account), then Sign out. On a phone the name and Sign out give way to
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
            <Link href="/about" className="link-quiet">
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
        {who && !who.guest && (
          <>
            <Link href="/" className="link-quiet" {...here('surfaces')}>
              Your surfaces
            </Link>
            <Link href="/about" className="link-quiet band-about" {...here('about')}>
              About
            </Link>
            <span className="topbar-rule band-wide" aria-hidden="true" />
            <Link href="/settings" className="link-quiet band-wide band-name" title="Your account" data-name {...here('account')}>
              <span>{who.name}</span>
            </Link>
            <span className="band-wide">
              <SignOutLink />
            </span>
            <Link href="/settings" className="link-quiet band-narrow" {...here('account')}>
              Account
            </Link>
          </>
        )}
      </nav>
    </header>
  );
}
