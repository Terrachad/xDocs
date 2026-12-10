import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthForm } from '@/features/auth/AuthForm';
import { safeReturnPath } from '@/lib/auth-rules';
import { githubSignInEnabled, googleSignInEnabled } from '@/server/auth';
import { getViewer } from '@/server/session';

export const metadata: Metadata = { title: 'Sign in · xDocs' };

type Props = { searchParams: Promise<{ next?: string; mode?: string; guest?: string }> };

export default async function SignInPage({ searchParams }: Props) {
  const { next, mode, guest } = await searchParams;
  const returnTo = safeReturnPath(next);
  const viewer = await getViewer();
  if (viewer && !viewer.isGuest) redirect(returnTo);

  const providers = [...(githubSignInEnabled() ? ['github' as const] : []), ...(googleSignInEnabled() ? ['google' as const] : [])];
  // Someone opening a shared link may have no account: they can come in as a guest.
  const guestAllowed = guest === '1' && returnTo.startsWith('/join/');
  const shown = mode === 'create' ? 'create' : guestAllowed && mode !== 'sign-in' ? 'guest' : 'sign-in';
  return <AuthForm mode={shown} returnTo={returnTo} providers={providers} guestAllowed={guestAllowed} />;
}
