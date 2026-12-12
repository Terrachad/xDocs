'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Wordmark } from '@/components/Wordmark';
import { authClient } from '@/lib/auth-client';
import { confirmAction } from '@/lib/confirm';
import { authErrorMessage, MIN_PASSWORD_LENGTH } from '@/lib/auth-rules';
import sheet from '@/features/auth/AuthForm.module.css';
import styles from './Settings.module.css';

type Status = { tone: 'done' | 'error'; text: string } | null;

/** One part of the settings: a form with its own button and its own line saying how it went. */
function Part({ title, lede, action, danger = false, onSubmit, children }: { title: string; lede?: string; action: string; danger?: boolean; onSubmit: () => Promise<Status>; children?: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setStatus(null);
    setStatus(await onSubmit());
    setBusy(false);
  };
  return (
    <form className={styles.part} onSubmit={submit}>
      <h2 className={styles.partTitle}>{title}</h2>
      {lede && <p className={styles.partLede}>{lede}</p>}
      {children && <div className={sheet.fields}>{children}</div>}
      <div className={styles.partFoot}>
        <button type="submit" className={danger ? styles.danger : sheet.submit} disabled={busy}>
          {action}
        </button>
        <p className={status?.tone === 'error' ? sheet.error : styles.done} role="status">
          {status?.text}
        </p>
      </div>
    </form>
  );
}

export function Settings({ name, email, hasPassword }: { name: string; email: string; hasPassword: boolean }) {
  const router = useRouter();
  const [newName, setNewName] = useState(name);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');

  return (
    <main className={sheet.board}>
      <header className="topbar">
        <Wordmark />
      </header>
      <div className={`${sheet.page} ${styles.page}`}>
        <Link href="/" className={styles.back}>
          Surfaces
        </Link>
        <h1 className={sheet.title}>Your account</h1>
        <p className={sheet.lede}>Signed in as {email}.</p>

        <Part
          title="Name"
          lede="How people see you on a shared surface: on your pointer and in the row of who is here."
          action="Save the name"
          onSubmit={async () => {
            const trimmed = newName.trim();
            if (!trimmed) return { tone: 'error', text: 'A name cannot be empty.' };
            const { error } = await authClient.updateUser({ name: trimmed });
            if (error) return { tone: 'error', text: authErrorMessage(error) };
            router.refresh();
            return { tone: 'done', text: 'Saved.' };
          }}
        >
          <label className={sheet.field}>
            <span>Name</span>
            <input value={newName} onChange={(e) => setNewName(e.target.value)} autoComplete="name" required maxLength={60} />
          </label>
        </Part>

        {hasPassword && (
          <Part
            title="Password"
            lede="Changing it signs you out everywhere else."
            action="Change the password"
            onSubmit={async () => {
              const { error } = await authClient.changePassword({ currentPassword: current, newPassword: next, revokeOtherSessions: true });
              if (error) return { tone: 'error', text: error.code === 'INVALID_PASSWORD' ? 'The current password is not right.' : authErrorMessage(error) };
              setCurrent('');
              setNext('');
              return { tone: 'done', text: 'Changed. Other sessions are signed out.' };
            }}
          >
            <label className={sheet.field}>
              <span>Current password</span>
              <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
            </label>
            <label className={sheet.field}>
              <span>New password, at least {MIN_PASSWORD_LENGTH} characters</span>
              <input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} required />
            </label>
          </Part>
        )}

        <Part
          title="Other sessions"
          lede="Signed in on another computer or a phone you no longer use? Sign out there from here."
          action="Sign out everywhere else"
          onSubmit={async () => {
            const { error } = await authClient.revokeOtherSessions();
            return error ? { tone: 'error', text: authErrorMessage(error) } : { tone: 'done', text: 'Done. Only this browser is signed in.' };
          }}
        />

        <Part
          title="Delete the account"
          lede="Surfaces you own go with it, for everyone they are shared with. Surfaces others shared with you stay with them. This cannot be undone."
          action="Delete my account"
          danger
          onSubmit={async () => {
            if (!(await confirmAction({ title: 'Delete your account?', body: 'Every surface you own goes with it, for everyone it is shared with. This cannot be undone.', confirm: 'Delete my account' }))) return null;
            const { error } = await authClient.deleteUser(hasPassword ? { password: confirm } : {});
            if (error) return { tone: 'error', text: error.code === 'INVALID_PASSWORD' ? 'The password is not right.' : error.code === 'SESSION_EXPIRED' ? 'Sign in again first, then delete the account.' : authErrorMessage(error) };
            router.replace('/sign-in');
            router.refresh();
            return null;
          }}
        >
          {hasPassword && (
            <label className={sheet.field}>
              <span>Your password, to confirm</span>
              <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="current-password" required />
            </label>
          )}
        </Part>
      </div>
    </main>
  );
}
