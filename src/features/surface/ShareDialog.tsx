'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { OFFERED_ROLES, ROLE_LABELS } from '@/lib/roles';
import type { Role } from '@/server/db/schema';
import type { InviteResult, SharingState } from '@/server/sharing';
import { changeRole, invite, loadSharing, shareLink, stopLink } from '@/server/sharing-actions';

const INVITE_NOTES: Record<InviteResult, string> = {
  added: 'Added. They will find it on their surfaces.',
  'no-account': 'Nobody has an account with that email yet. Send them the link below instead.',
  'already-owner': 'That is you: you own this surface.',
  'not-allowed': 'Only the owner can share this surface.',
};

type ShareDialogProps = { surfaceId: string; open: boolean; onClose: () => void };

/** The owner's view of who can open the surface: people by email, and a link per role. */
export function ShareDialog({ surfaceId, open, onClose }: ShareDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<SharingState | null>(null);
  const [linkRole, setLinkRole] = useState<Role>('view');
  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);
  const [email, setEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<Role>('edit');
  const [note, setNote] = useState('');

  const refresh = useCallback(async () => setState(await loadSharing(surfaceId)), [surfaceId]);

  const showLink = useCallback(
    async (role: Role) => {
      setLinkRole(role);
      setCopied(false);
      const token = await shareLink(surfaceId, role);
      setLink(token ? `${location.origin}/join/${token}` : '');
      await refresh();
    },
    [surfaceId, refresh],
  );

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (open && !node.open) {
      node.showModal();
      // On a touch screen focusing the email field would raise the keyboard before anyone asked for it.
      if (matchMedia('(pointer: coarse)').matches) node.focus();
      void refresh();
    } else if (!open && node.open) {
      node.close();
    }
  }, [open, refresh]);

  const sendInvite = async (event: FormEvent) => {
    event.preventDefault();
    const result = await invite(surfaceId, email, inviteRole);
    setNote(INVITE_NOTES[result]);
    if (result === 'added') {
      setEmail('');
      await refresh();
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const linkOn = Boolean(state?.links.some((entry) => entry.role === linkRole));

  return (
    <dialog ref={dialog} className="share" aria-labelledby="share-title" onClose={onClose} tabIndex={-1}>
      <h2 id="share-title">Share</h2>
      <p>People you add, and anyone who opens a link, work on this surface live with you.</p>

      <form className="share-invite" onSubmit={sendInvite}>
        <h3>Add someone by email</h3>
        <div className="share-row share-invite-row">
          <input
            className="share-link"
            type="email"
            placeholder="name@example.com"
            aria-label="Their email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <select className="share-select" aria-label="What they can do" value={inviteRole} onChange={(e) => setInviteRole(e.target.value as Role)}>
            {OFFERED_ROLES.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]}
              </option>
            ))}
          </select>
          <button type="submit" className="share-copy">
            Add
          </button>
        </div>
        <p className="share-note" role="status">
          {note}
        </p>
      </form>

      <section className="share-section" aria-labelledby="share-link-title">
        <h3 id="share-link-title">Or send a link</h3>
        <RolePicker value={linkRole} onChange={(role) => void showLink(role)} label="What people with the link can do" />
        <div className="share-row">
          <input className="share-link" readOnly aria-label="Share link" value={link} placeholder="Pick what the link allows" />
          <button type="button" className="share-copy" onClick={() => void (link ? copy() : showLink(linkRole))}>
            {link ? (copied ? 'Copied' : 'Copy link') : 'Make a link'}
          </button>
        </div>
        {linkOn && (
          <button
            type="button"
            className="share-text-button"
            onClick={async () => {
              await stopLink(surfaceId, linkRole);
              setLink('');
              await refresh();
            }}
          >
            Turn this link off
          </button>
        )}
      </section>

      <section className="share-section" aria-labelledby="share-people-title">
        <h3 id="share-people-title">People with access</h3>
        <ul className="share-people">
          {state?.people.map((person) => (
            <li key={person.id}>
              <span className="share-person">
                <span>{person.name}</span>
                <span className="share-email">{person.email ?? 'Guest'}</span>
              </span>
              {person.role === 'owner' ? (
                <span className="share-email share-owner">Owner</span>
              ) : (
                <select
                  className="share-select"
                  aria-label={`What ${person.name} can do`}
                  value={person.role}
                  onChange={async (e) => {
                    await changeRole(surfaceId, person.id, e.target.value === 'remove' ? null : (e.target.value as Role));
                    await refresh();
                  }}
                >
                  {OFFERED_ROLES.map((role) => (
                    <option key={role} value={role}>
                      {ROLE_LABELS[role]}
                    </option>
                  ))}
                  <option value="remove">Remove</option>
                </select>
              )}
            </li>
          ))}
        </ul>
      </section>

      <form method="dialog">
        <button type="submit">Done</button>
      </form>
    </dialog>
  );
}

function RolePicker({ value, onChange, label }: { value: Role; onChange: (role: Role) => void; label: string }) {
  return (
    <div className="share-role" role="radiogroup" aria-label={label}>
      {OFFERED_ROLES.map((role) => (
        <button key={role} type="button" role="radio" aria-checked={value === role} onClick={() => onChange(role)}>
          {ROLE_LABELS[role]}
        </button>
      ))}
    </div>
  );
}
