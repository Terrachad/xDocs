'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import { authClient } from '@/lib/auth-client';
import { confirmAction } from '@/lib/confirm';
import { forgetCopies } from '@/lib/device-copies';
import { authErrorMessage, MAX_NAME_LENGTH, MIN_PASSWORD_LENGTH } from '@/lib/auth-rules';
import { Band } from '@/ui/Band';
import { PageFoot } from '@/ui/PageFoot';
import { SignOutLink } from '@/ui/SignOutLink';
import styles from './Settings.module.css';

type Status = { tone: 'done' | 'error'; text: string } | null;

/** One part of the account: a form with its own button and its own line saying how it went. No part is the
 * page's one thing, so every button is a plain one, Delete included: it asks before it does anything. */
function Part({ title, lede, action, onSubmit, children, extra }: { title: string; lede?: string; action: string; onSubmit: () => Promise<Status>; children?: ReactNode; extra?: ReactNode }) {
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
    <form className="page-section page-column" onSubmit={submit}>
      <h2 className="page-section-title">{title}</h2>
      {lede && <p className="page-section-text">{lede}</p>}
      {children && <div className="fields">{children}</div>}
      <div className={`row-wrap ${styles.actions}`}>
        <button type="submit" className="btn btn-secondary" disabled={busy}>
          {action}
        </button>
        {extra}
      </div>
      <p className="field-error" role="status">
        {status?.text}
      </p>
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
    <>
      <Band who={{ name, guest: false }} where="account" />
      <main className="page">
        <h1 className="page-title">Your account</h1>
        <p className={`page-sub ${styles.email}`}>Signed in as {email}.</p>

        <Part
          title="Name"
          lede="How people see you on a shared surface: on your pointer and in the row of who is here."
          action="Save name"
          onSubmit={async () => {
            const trimmed = newName.trim();
            if (!trimmed) return { tone: 'error', text: 'A name cannot be empty.' };
            const { error } = await authClient.updateUser({ name: trimmed });
            if (error) return { tone: 'error', text: authErrorMessage(error) };
            router.refresh();
            return { tone: 'done', text: 'Saved.' };
          }}
        >
          <label className="field">
            <span className="field-label">Name</span>
            <input className="field-input" value={newName} onChange={(e) => setNewName(e.target.value)} autoComplete="name" required maxLength={MAX_NAME_LENGTH} />
          </label>
        </Part>

        {hasPassword && (
          <Part
            title="Password"
            lede="Changing it signs you out everywhere else."
            action="Change password"
            onSubmit={async () => {
              const { error } = await authClient.changePassword({ currentPassword: current, newPassword: next, revokeOtherSessions: true });
              if (error) return { tone: 'error', text: error.code === 'INVALID_PASSWORD' ? 'The current password is not right.' : authErrorMessage(error) };
              setCurrent('');
              setNext('');
              return { tone: 'done', text: 'Changed. Other sessions are signed out.' };
            }}
          >
            <label className="field">
              <span className="field-label">Current password</span>
              <input className="field-input" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
            </label>
            <label className="field">
              <span className="field-label">New password, at least {MIN_PASSWORD_LENGTH} characters</span>
              <input className="field-input" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} required />
            </label>
          </Part>
        )}

        <Part
          title="Signed in"
          lede="Signed in on another computer or a phone you no longer use? Sign out there from here."
          action="Sign out everywhere else"
          extra={<SignOutLink className="btn btn-secondary" label="Sign out here" />}
          onSubmit={async () => {
            const { error } = await authClient.revokeOtherSessions();
            return error ? { tone: 'error', text: authErrorMessage(error) } : { tone: 'done', text: 'Done. Only this browser is signed in.' };
          }}
        />

        <Part
          title="Delete account"
          lede="Surfaces you own go with it, for everyone they are shared with. Surfaces others shared with you stay with them. This cannot be undone."
          action="Delete account"
          onSubmit={async () => {
            if (!(await confirmAction({ title: 'Delete your account?', body: 'Every surface you own goes with it, for everyone it is shared with. This cannot be undone.', confirm: 'Delete account' }))) return null;
            const { error } = await authClient.deleteUser(hasPassword ? { password: confirm } : {});
            if (error) return { tone: 'error', text: error.code === 'INVALID_PASSWORD' ? 'The password is not right.' : error.code === 'SESSION_EXPIRED' ? 'Sign in again first, then delete the account.' : authErrorMessage(error) };
            await forgetCopies();
            router.replace('/sign-in');
            router.refresh();
            return null;
          }}
        >
          {hasPassword && (
            <label className="field">
              <span className="field-label">Your password, to confirm</span>
              <input className="field-input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="current-password" required />
            </label>
          )}
        </Part>
        <PageFoot />
      </main>
    </>
  );
}
