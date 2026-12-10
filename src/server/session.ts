import 'server-only';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { getAuth } from './auth';

/** A guest joined from a shared link with just a name; members signed up. */
export type Viewer = { id: string; name: string; email: string; image: string | null; isGuest: boolean };

export const getViewer = cache(async (): Promise<Viewer | null> => {
  // Reading the request first keeps every page that asks this out of the build-time prerender,
  // so the build never opens the database.
  const requestHeaders = await headers();
  const auth = await getAuth();
  const result = await auth.api.getSession({ headers: requestHeaders });
  if (!result) return null;
  const { id, name, email, image, isAnonymous } = result.user;
  return { id, name, email, image: image ?? null, isGuest: Boolean(isAnonymous) };
});

/** Owning surfaces needs an account; guests and signed-out visitors are sent to sign in. */
export async function requireMember(returnTo: string): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer || viewer.isGuest) redirect(`/sign-in?next=${encodeURIComponent(returnTo)}`);
  return viewer;
}

/** Anyone signed in, guests included: enough to open a surface someone shared. */
export async function requireViewer(returnTo: string): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect(`/sign-in?next=${encodeURIComponent(returnTo)}`);
  return viewer;
}
