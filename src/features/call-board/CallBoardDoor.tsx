'use client';

import { useEffect, useState } from 'react';
import { authClient } from '@/lib/auth-client';
import type { CallBoardAnswer } from '@/server/call-board';
import styles from './CallBoardDoor.module.css';

/** How often the door asks again while the board waits for the person who is opening it. */
const ASK_AGAIN_MS = 2500;
/** How often the frame tells the call it is ready until the call's pass arrives: one lost message must not
 * leave the board opening for good. */
const READY_AGAIN_MS = 3000;
/** The call's own id for this person, kept for this tab so the board can show their voice on their pointer. */
export const CALL_IDENTITY_KEY = 'xdocs:call-identity';

type Shown = 'opening' | 'member' | 'opener' | 'owner' | 'link' | 'failed';

const SAID: Record<Shown, string> = {
  opening: 'Opening the board…',
  member: 'Sign in to xDocs to open a board in this call. It will be yours, and everyone here can edit it.',
  opener: 'Waiting for the board to open.',
  owner: 'Only its owner can open this for everyone here. If that is you, sign in; otherwise ask them for a share link and paste that.',
  link: 'That link doesn’t open anything in xDocs. Check it, or paste a share link.',
  failed: 'This board could not be opened from the call. Close it and open it again.',
};

async function ask(pass: string, link: string | null): Promise<CallBoardAnswer> {
  const response = await fetch('/api/call-board', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ pass, link }),
  });
  return response.json();
}

/**
 * The frame's way in: asks the call for its pass, signs a guest in under their call name when there is no
 * session yet, and opens the meeting's board.
 */
export function CallBoardDoor({ origins }: { origins: string[] }) {
  const [shown, setShown] = useState<Shown>('opening');

  useEffect(() => {
    let stopped = false;
    let timer = 0;
    let readyTimer = 0;
    let passed = false;
    const handle = async (pass: string, identity: string, link: string | null) => {
      const answer = await ask(pass, link).catch(() => ({ needs: 'pass' }) as CallBoardAnswer);
      if (stopped) return;
      if ('open' in answer) {
        window.sessionStorage.setItem(CALL_IDENTITY_KEY, identity);
        window.location.replace(`/s/${encodeURIComponent(answer.open)}?call=1`);
      } else if (answer.needs === 'guest') {
        const signedIn = await authClient.signIn.anonymous();
        const named = signedIn.error ? signedIn : await authClient.updateUser({ name: answer.name });
        if (named.error) setShown('failed');
        else void handle(pass, identity, link);
      } else if (answer.needs === 'opener') {
        setShown('opener');
        timer = window.setTimeout(() => void handle(pass, identity, link), ASK_AGAIN_MS);
      } else setShown(answer.needs === 'pass' ? 'failed' : answer.needs);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent || !origins.includes(event.origin)) return;
      const data = event.data as { type?: unknown; pass?: unknown; identity?: unknown; link?: unknown };
      if (data?.type !== 'meetsphere:pass' || typeof data.pass !== 'string' || typeof data.identity !== 'string') return;
      // The first pass opens the board; one more sent in answer to a repeated "ready" is not needed.
      if (passed) return;
      passed = true;
      window.clearTimeout(timer);
      window.clearInterval(readyTimer);
      void handle(data.pass, data.identity, typeof data.link === 'string' ? data.link : null);
    };
    window.addEventListener('message', onMessage);
    // The call answers only for its own address; a message aimed at any other is dropped by the browser.
    const sayReady = () => {
      for (const origin of origins) window.parent.postMessage({ type: 'xdocs:ready' }, origin);
    };
    sayReady();
    readyTimer = window.setInterval(sayReady, READY_AGAIN_MS);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.clearInterval(readyTimer);
      window.removeEventListener('message', onMessage);
    };
  }, [origins]);

  return (
    <main className={styles.door}>
      <p role="status">{SAID[shown]}</p>
      {(shown === 'member' || shown === 'owner') && (
        <a className={styles.signIn} href={`/sign-in?${new URLSearchParams({ next: '/call-board' })}`}>
          Sign in
        </a>
      )}
    </main>
  );
}
