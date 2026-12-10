'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Wordmark } from '@/components/Wordmark';
import { authClient } from '@/lib/auth-client';
import { authErrorMessage, MIN_PASSWORD_LENGTH } from '@/lib/auth-rules';
import styles from './AuthForm.module.css';

type Mode = 'sign-in' | 'create';
type Provider = 'github' | 'google';

type AuthFormProps = { mode: Mode; returnTo: string; providers: Provider[] };

const PROVIDER_NAMES: Record<Provider, string> = { github: 'GitHub', google: 'Google' };

const modeLink = (mode: Mode, returnTo: string) =>
  `/sign-in?${new URLSearchParams({ ...(mode === 'create' ? { mode } : {}), next: returnTo })}`;

export function AuthForm({ mode, returnTo, providers }: AuthFormProps) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const creating = mode === 'create';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const { error: failure } = creating
      ? await authClient.signUp.email({ name: name.trim(), email, password })
      : await authClient.signIn.email({ email, password });
    if (failure) {
      setError(authErrorMessage(failure));
      setBusy(false);
      return;
    }
    router.replace(returnTo);
    router.refresh();
  };

  return (
    <main className={styles.board}>
      <Wordmark />
      <form className={styles.page} onSubmit={submit}>
        <h1 className={styles.title}>{creating ? 'Make your account' : 'Sign in'}</h1>
        <p className={styles.lede}>
          {creating
            ? 'Your name is how people see you on a shared surface: on your cursor and next to what you write.'
            : 'Your pages and boards are where you left them.'}
        </p>

        <div className={styles.fields}>
          {creating && (
            <label className={styles.field}>
              <span>Name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required maxLength={60} />
            </label>
          )}
          <label className={styles.field}>
            <span>Email</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          </label>
          <label className={styles.field}>
            <span>Password{creating ? `, at least ${MIN_PASSWORD_LENGTH} characters` : ''}</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={creating ? 'new-password' : 'current-password'}
              minLength={MIN_PASSWORD_LENGTH}
              required
            />
          </label>
          <p className={styles.error} role="alert">
            {error}
          </p>
        </div>

        <div className={styles.foot}>
          <button type="submit" className={styles.submit} disabled={busy}>
            <span>{creating ? 'Make the account' : 'Sign in'}</span>
            <kbd>Enter</kbd>
          </button>
          <p className={styles.switch}>
            {creating ? (
              <>
                Have an account? <Link href={modeLink('sign-in', returnTo)}>Sign in</Link>
              </>
            ) : (
              <>
                New here? <Link href={modeLink('create', returnTo)}>Make an account</Link>
              </>
            )}
          </p>
        </div>

        {providers.length > 0 && (
          <div className={styles.providers}>
            {providers.map((provider) => (
              <button
                key={provider}
                type="button"
                className={styles.provider}
                onClick={() => void authClient.signIn.social({ provider, callbackURL: returnTo })}
              >
                Continue with {PROVIDER_NAMES[provider]}
              </button>
            ))}
          </div>
        )}
      </form>
    </main>
  );
}
