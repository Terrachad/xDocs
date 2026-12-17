'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { authClient } from '@/lib/auth-client';
import { forgetCopies } from '@/lib/device-copies';
import { authErrorMessage, MAX_NAME_LENGTH, MIN_PASSWORD_LENGTH } from '@/lib/auth-rules';
import { Band } from '@/ui/Band';
import { PageFoot } from '@/ui/PageFoot';
import styles from './AuthForm.module.css';

type Mode = 'sign-in' | 'create' | 'guest';
type Provider = 'github' | 'google';

type AuthFormProps = { mode: Mode; returnTo: string; providers: Provider[]; guestAllowed?: boolean };

const PROVIDER_NAMES: Record<Provider, string> = { github: 'GitHub', google: 'Google' };

const HEADINGS: Record<Mode, { title: string; lede: string; submit: string }> = {
  'sign-in': { title: 'Sign in', lede: 'Your pages and boards are where you left them.', submit: 'Sign in' },
  create: {
    title: 'Make an account',
    lede: 'Your name is how people see you on a shared surface: on your cursor and next to what you write.',
    submit: 'Make an account',
  },
  guest: {
    title: 'Join this surface',
    lede: 'Write your name so the others know who is here. You can make an account later.',
    submit: 'Join',
  },
};

const modeLink = (mode: Mode, returnTo: string, guestAllowed: boolean) =>
  `/sign-in?${new URLSearchParams({ ...(mode === 'sign-in' && !guestAllowed ? {} : { mode }), next: returnTo, ...(guestAllowed ? { guest: '1' } : {}) })}`;

/** A guest account carries just a name. */
async function joinAsGuest(name: string) {
  const signedIn = await authClient.signIn.anonymous();
  if (signedIn.error) return signedIn;
  return authClient.updateUser({ name });
}

export function AuthForm({ mode, returnTo, providers, guestAllowed = false }: AuthFormProps) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const creating = mode === 'create';
  const guest = mode === 'guest';
  const text = HEADINGS[mode];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    // A cookie left from a session that ended elsewhere (signed out everywhere, a new password) would be
    // expired in the same answer that brings the new session, and take the new one with it: clear it first.
    // A guest's live session stays, so signing up can take it over.
    const current = await authClient.getSession().catch(() => null);
    if (!current || !current.data) await authClient.signOut().catch(() => {});
    const { error: failure } = guest
      ? await joinAsGuest(name.trim())
      : creating
        ? await authClient.signUp.email({ name: name.trim(), email, password })
        : await authClient.signIn.email({ email, password });
    if (failure) {
      setError(authErrorMessage(failure));
      setBusy(false);
      return;
    }
    // Copies of surfaces kept in this browser for someone else (a guest just made an account, a session that
    // ended elsewhere) are not this person's to send.
    const now = await authClient.getSession().catch(() => null);
    await forgetCopies(now?.data?.user.id);
    router.replace(returnTo);
    router.refresh();
  };

  return (
    <>
      <Band who={null} where={mode === 'sign-in' ? 'sign-in' : 'make-account'} />
      <main className="page">
        <form className={`page-column ${styles.form}`} onSubmit={submit}>
          <h1 className="page-title">{text.title}</h1>
          <p className="page-sub">{text.lede}</p>

          <div className="fields page-section">
            {(creating || guest) && (
              <label className="field">
                <span className="field-label">Name</span>
                <input className="field-input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required maxLength={MAX_NAME_LENGTH} />
              </label>
            )}
            {!guest && (
              <>
                <label className="field">
                  <span className="field-label">Email</span>
                  <input className="field-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
                </label>
                <label className="field">
                  <span className="field-label">Password{creating ? `, at least ${MIN_PASSWORD_LENGTH} characters` : ''}</span>
                  <input
                    className="field-input"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={creating ? 'new-password' : 'current-password'}
                    minLength={MIN_PASSWORD_LENGTH}
                    required
                  />
                </label>
              </>
            )}
            <p className="field-error" role="alert">
              {error}
            </p>
          </div>

          <button type="submit" className={`btn btn-primary ${styles.submit}`} disabled={busy}>
            {text.submit}
          </button>
          <p className={styles.switch}>
            {mode === 'sign-in' ? (
              <>
                New here?{' '}
                <Link className="link-inline" href={modeLink('create', returnTo, guestAllowed)}>
                  Make an account
                </Link>
                {guestAllowed && (
                  <>
                    {' or '}
                    <Link className="link-inline" href={modeLink('guest', returnTo, true)}>
                      join as a guest
                    </Link>
                  </>
                )}
              </>
            ) : (
              <>
                Have an account?{' '}
                <Link className="link-inline" href={modeLink('sign-in', returnTo, guestAllowed)}>
                  Sign in
                </Link>
              </>
            )}
          </p>

          {providers.length > 0 && !guest && (
            <div className={`row-wrap ${styles.providers}`}>
              {providers.map((provider) => (
                <button
                  key={provider}
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void authClient.signIn.social({ provider, callbackURL: returnTo })}
                >
                  Continue with {PROVIDER_NAMES[provider]}
                </button>
              ))}
            </div>
          )}
        </form>
        <PageFoot />
      </main>
    </>
  );
}
