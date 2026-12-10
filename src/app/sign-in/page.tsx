import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthForm } from '@/features/auth/AuthForm';
import { safeReturnPath } from '@/lib/auth-rules';
import { githubSignInEnabled, googleSignInEnabled } from '@/server/auth';
import { getViewer } from '@/server/session';

export const metadata: Metadata = { title: 'Sign in · xDocs' };

type Props = { searchParams: Promise<{ next?: string; mode?: string }> };

export default async function SignInPage({ searchParams }: Props) {
  const { next, mode } = await searchParams;
  const returnTo = safeReturnPath(next);
  const viewer = await getViewer();
  if (viewer && !viewer.isGuest) redirect(returnTo);

  const providers = [...(githubSignInEnabled() ? ['github' as const] : []), ...(googleSignInEnabled() ? ['google' as const] : [])];
  return <AuthForm mode={mode === 'create' ? 'create' : 'sign-in'} returnTo={returnTo} providers={providers} />;
}
