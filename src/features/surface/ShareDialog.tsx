'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { OFFERED_ROLES, ROLE_LABELS } from '@/lib/roles';
import type { Role } from '@/server/db/schema';
import type { InviteResult, SharingState } from '@/server/sharing';
import { changeRole, invite, loadSharing, shareLink, stopLink } from '@/server/sharing-actions';

const INVITE_NOTES: Record<InviteResult, string> = {
  added: 'Invited. They will find it on their surfaces.',
  'no-account': 'Nobody has an account with that email yet. Send them the link below instead.',
  'already-owner': 'That is you: you own this surface.',
  'not-allowed': 'Only the owner can share this surface.',
};

/** How long "Copied" stays on the button before it reads "Copy link" again. */
const COPIED_MS = 1800;

type ShareDialogProps = { surfaceId: string; open: boolean; onClose: () => void; callStart?: string | null };

const linkUrl = (token: string) => `${location.origin}/join/${token}`;

/**
 * The owner's view of who can open the surface, in the order it is used: invite someone by email, see everyone
 * who has access and change what they can do, and copy a link for anyone else in one press.
 */
export function ShareDialog({ surfaceId, open, onClose, callStart = null }: ShareDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<SharingState | null>(null);
  const [linkRole, setLinkRole] = useState<Role>('view');
  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);
  const [email, setEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<Role>('edit');
  const [note, setNote] = useState('');
  // A role chosen while the links are still loading wins over the link that was on.
  const chosen = useRef(false);

  const refresh = useCallback(async () => {
    const next = await loadSharing(surfaceId);
    setState(next);
    return next;
  }, [surfaceId]);

  /** The link for a role, made if there is none yet: Copy link's, when it is pressed. */
  const showLink = useCallback(
    async (role: Role) => {
      chosen.current = true;
      setLinkRole(role);
      setCopied(false);
      const token = await shareLink(surfaceId, role);
      const url = token ? linkUrl(token) : '';
      setLink(url);
      await refresh();
      return url;
    },
    [surfaceId, refresh],
  );

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (open && !node.open) {
      chosen.current = false;
      node.showModal();
      // On a touch screen focusing the email field would raise the keyboard before anyone asked for it.
      if (matchMedia('(pointer: coarse)').matches) node.focus();
      void refresh().then((next) => {
        // A link that is already on shows straight away, so there is nothing to make before copying it.
        const existing = next?.links[0];
        if (existing && !chosen.current) {
          setLinkRole(existing.role);
          setLink(linkUrl(existing.token));
        }
      });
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

  const copyLink = async () => {
    const url = link || (await showLink(linkRole));
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), COPIED_MS);
    } catch {
      setCopied(false);
    }
  };

  // A call opens in its own tab. The tab is opened in the press itself (a browser blocks one opened after a wait),
  // then sent to MeetSphere once the edit link exists; everyone in the call comes in through that link.
  const startCall = async () => {
    if (!callStart) return;
    const tab = window.open('about:blank', '_blank');
    const token = await shareLink(surfaceId, 'edit');
    if (!token || !tab) {
      tab?.close();
      return;
    }
    tab.opener = null;
    tab.location.href = `${callStart}/new?board=${encodeURIComponent(linkUrl(token))}`;
    await refresh();
  };

  const linkOn = Boolean(state?.links.some((entry) => entry.role === linkRole));

  // Choosing what the link lets people do shows that link if it is on; nothing is made until Copy link is pressed,
  // so trying the choices never leaves an edit link open.
  const chooseRole = (role: Role) => {
    chosen.current = true;
    setLinkRole(role);
    setCopied(false);
    const existing = state?.links.find((entry) => entry.role === role);
    setLink(existing ? linkUrl(existing.token) : '');
  };

  return (
    <dialog ref={dialog} className="share" aria-labelledby="share-title" onClose={onClose} tabIndex={-1}>
      <header className="share-head">
        <h2 id="share-title">Share</h2>
        <form method="dialog">
          <button type="submit" className="share-close" aria-label="Close" title="Close (Esc)">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
            </svg>
          </button>
        </form>
      </header>

      <form className="share-invite" onSubmit={sendInvite}>
        <h3>Invite people</h3>
        <div className="share-invite-row">
          <input
            className="share-field share-email-field"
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
          <button type="submit" className="share-secondary">
            Invite
          </button>
        </div>
        {note && (
          <p className="share-note" role="status">
            {note}
          </p>
        )}
      </form>

      <section className="share-section" aria-labelledby="share-people-title">
        <h3 id="share-people-title">People with access</h3>
        <ul className="share-people">
          {state?.people.map((person) => (
            <li key={person.id}>
              <span className="share-avatar" aria-hidden="true">
                {person.name.trim().slice(0, 1).toUpperCase()}
              </span>
              <span className="share-person">
                <span className="share-name">{person.name}</span>
                <span className="share-email">{person.email ?? 'Guest'}</span>
              </span>
              {person.role === 'owner' ? (
                <span className="share-owner">Owner</span>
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

      <section className="share-section" aria-labelledby="share-link-title">
        <h3 id="share-link-title">Anyone with the link</h3>
        <RolePicker value={linkRole} onChange={chooseRole} label="What people with the link can do" />
        <div className="share-link-row">
          <input className="share-field share-link" readOnly aria-label="Share link" value={link} placeholder="No link yet" />
          <button type="button" className="share-primary" onClick={() => void copyLink()}>
            {copied ? 'Copied' : 'Copy link'}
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

      {callStart && (
        <section className="share-section" aria-labelledby="share-call-title">
          <h3 id="share-call-title">Talk it through</h3>
          <div className="share-call">
            <p>A MeetSphere call with this surface open for everyone in it. They come in through an edit link.</p>
            <button type="button" className="share-primary" onClick={() => void startCall()}>
              Start a call
            </button>
          </div>
        </section>
      )}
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
