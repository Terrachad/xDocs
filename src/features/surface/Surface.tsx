'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { buildPreview } from '@/lib/preview';
import { diff, type Json } from './records';
import { rename } from '@/server/surface-actions';
import { mountSurface } from './engine';
import { surfaceMarkup } from './markup';
import { ShareDialog } from './ShareDialog';
import { TEMPLATES } from './templates';
import type { Template } from '@/lib/templates';
import { localStore, type SurfaceStore } from './store';
import { openRoom, type Lost } from './sync-client';
import { CALL_IDENTITY_KEY } from '@/features/call-board/CallBoardDoor';
import './surface.css';
import './chrome.css';
import './dialogs.css';

// Shown on the html element from the first frame, so the page never flashes the home screen's colours.
const SURFACE_CLASSES = ['is-surface', 'is-board', 'is-loading'];
const IN_CALL = 'in-call';
/** How long a person stays drawn as live after the call last named them. */
const LIVE_GRACE_MS = 1500;
// The home screen's miniature is written at most this often while someone works.
const PREVIEW_EVERY_MS = 4000;
/** The first miniature goes soon after opening, so a surface fresh from a template shows on the home screen. */
const FIRST_PREVIEW_MS = 600;
/** Going home waits this long at most for the miniature to be saved. */
const PREVIEW_WAIT_MS = 1200;
const OUTDATED_RELOAD_KEY = 'xdocs:outdated-reload';
const OUTDATED_RELOAD_MS = 60_000;
/**
 * Inside a call, a board whose code is older than the sync server's reloads its own frame, at most once a minute:
 * the call hands the frame a new pass when it is ready, so nobody leaves the call for it.
 */
function reloadsItself(why: Lost | undefined, inCall: boolean) {
  if (why !== 'outdated' || !inCall) return false;
  const last = Number(window.sessionStorage.getItem(OUTDATED_RELOAD_KEY)) || 0;
  if (Date.now() - last < OUTDATED_RELOAD_MS) return false;
  window.sessionStorage.setItem(OUTDATED_RELOAD_KEY, String(Date.now()));
  return true;
}

const FAILURES: Record<'offline' | Lost, string> = {
  offline: 'This surface could not connect. Check your connection, then reload the page.',
  deleted: 'This surface was deleted.',
  'no-access': 'You no longer have access to this surface.',
  changed: 'What you can do on this surface changed. Reload the page to carry on.',
  'signed-out': 'You were signed out. Sign in again to carry on.',
  outdated: 'xDocs has been updated. Reload to keep working.',
};

/** Reads a FigJam board through the app, which holds the Figma token; the answer says what went wrong, if anything. */
async function readFigJam(surfaceId: string, url: string) {
  const response = await fetch(`/api/surfaces/${surfaceId}/figjam`, { method: 'POST', body: JSON.stringify({ url }), headers: { 'content-type': 'application/json' } });
  const answer = (await response.json().catch(() => ({}))) as { error?: string; name?: string; items?: object[]; more?: boolean };
  return { ok: response.ok, ...answer };
}

/** Puts an image with its surface on the server, and gives the address it is served from. */
async function uploadImage(surfaceId: string, image: Blob): Promise<string | null> {
  const response = await fetch(`/api/surfaces/${surfaceId}/images`, { method: 'POST', body: image, headers: { 'content-type': image.type } }).catch(() => null);
  if (!response || !response.ok) return null;
  return ((await response.json()) as { src?: string }).src ?? null;
}

type SurfaceProps = {
  id: string;
  title: string;
  /** What a new surface starts from; its pages and board go in when the room is still empty. */
  template: Template | null;
  live: boolean;
  readOnly: boolean;
  canShare: boolean;
  /** Whether this person may leave comments: everyone but those who can only view. */
  canComment: boolean;
  /** A surface this one is a fresh copy of: its content is copied in before the board opens. */
  copyFrom?: string | null;
  /** Open inside a MeetSphere call at one of these addresses, comma-separated: the call is the frame, so xDocs'
   * own way home hides. */
  callOrigins?: string | null;
  /** MeetSphere's address, where Share can start a call with this surface open in it; null where there are no
   * calls (or inside one). */
  callStart?: string | null;
};

/**
 * Opens the surface's store (its room on the sync server when live sync is set up, this browser otherwise),
 * then mounts the engine on it. Leaving takes both down again.
 */
export function Surface({ id, title, template, live, readOnly, canShare, canComment, copyFrom = null, callOrigins = null, callStart = null }: SurfaceProps) {
  const host = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const [failed, setFailed] = useState<false | 'offline' | Lost>(false);
  const [sharing, setSharing] = useState(false);
  const [cutOff, setCutOff] = useState(false);
  // With no sync server: this browser refused to keep the latest change.
  const [storageFull, setStorageFull] = useState(false);
  const [keepsCopy, setKeepsCopy] = useState(false);

  useEffect(() => {
    const html = document.documentElement;
    html.classList.add(...SURFACE_CLASSES);
    if (callOrigins) html.classList.add(IN_CALL);
    let cancelled = false;
    let engine: { destroy: () => void } | null = null;
    let store: SurfaceStore | null = null;
    let leave = () => {};
    let stopListening = () => {};
    let cutOffTimer = 0;
    let previewTimer = 0;
    let previewSent = false;
    let latest: unknown = null;
    let saving: Promise<unknown> = Promise.resolve();
    // keepalive lets the request finish even when the page is unloading.
    const sendPreview = () => {
      window.clearTimeout(previewTimer);
      previewTimer = 0;
      if (!latest) return saving;
      const body = JSON.stringify(buildPreview(latest as Parameters<typeof buildPreview>[0]));
      latest = null;
      previewSent = true;
      saving = fetch(`/api/surfaces/${id}/preview`, { method: 'POST', body, keepalive: true, headers: { 'content-type': 'application/json' } }).catch(() => {});
      return saving;
    };
    const goHome = async () => {
      await Promise.race([sendPreview(), new Promise((resolve) => window.setTimeout(resolve, PREVIEW_WAIT_MS))]);
      router.push('/surfaces');
    };
    window.addEventListener('pagehide', sendPreview);

    (async () => {
      // keep: this browser keeps a copy, for edits made while cut off; not for an original read once to copy it.
      const open = async (surfaceId: string, keep = true) => {
        if (!live) return { store: localStore(surfaceId, keep ? setStorageFull : undefined), leave: () => {}, onConnection: () => () => {}, keepsCopy: false, until: null };
        return openRoom(
          surfaceId,
          (why) => {
            if (cancelled) return;
            // Opened again, the page brings the tools the new access allows (and its note, for a viewer).
            if (why === 'changed' || reloadsItself(why, Boolean(callOrigins))) window.location.reload();
            else setFailed(why);
          },
          { keep },
        );
      };
      const opened = await open(id);
      if (cancelled) {
        opened.store.destroy();
        opened.leave();
        return;
      }
      store = opened.store;
      leave = opened.leave;
      setKeepsCopy(opened.keepsCopy);
      const identity = callOrigins ? window.sessionStorage.getItem(CALL_IDENTITY_KEY) : null;
      if (identity) store.setCallIdentity(identity);
      // A short drop (a note being renewed, a network hiccup) passes unseen; a longer one is said.
      // Counted from the first moment without a connection: the tries to make it again do not start it over.
      stopListening = opened.onConnection((connected) => {
        if (connected) {
          window.clearTimeout(cutOffTimer);
          cutOffTimer = 0;
          setCutOff(false);
        } else
          cutOffTimer ||= window.setTimeout(() => {
            cutOffTimer = 0;
            if (!cancelled) setCutOff(true);
          }, 2500);
      });
      let copied = false;
      if (copyFrom && !store.records().size) {
        copied = true;
        // A fresh copy: everything on the original goes in as this surface's first content, under its new name.
        const source = await open(copyFrom, false);
        // Images live with their surface: the copy points at its own copies of them (made by the server).
        const images = new RegExp(`/api/surfaces/${copyFrom}/images/`, 'g');
        const records = new Map([...source.store.records()].map(([key, value]) => [key, JSON.parse(JSON.stringify(value).replace(images, `/api/surfaces/${id}/images/`)) as Json]));
        const board = records.get('space/root');
        if (board && typeof board === 'object' && !Array.isArray(board)) records.set('space/root', { ...board, title });
        store.seed(diff(new Map(), records));
        store.seedTexts(source.store.allTexts());
        source.store.destroy();
        source.leave();
      }
      if (copyFrom) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.hash);
      if (cancelled || !host.current) return;
      const seed = template && !copyFrom ? TEMPLATES[template] : null;
      engine = mountSurface(host.current, {
        pages: seed ? seed.pages : [],
        board: seed && 'board' in seed ? seed.board : null,
        title,
        markup: surfaceMarkup({ title, intro: seed ? seed.intro : undefined, canShare, readOnly, canComment }),
        surfaceId: id,
        canComment,
        uploadImage: (image: Blob) => uploadImage(id, image),
        readFigJam: (url: string) => readFigJam(id, url),
        store,
        readOnly,
        canRename: canShare,
        onRename: (name: string) => rename(id, name),
        goHome: () => (callOrigins ? undefined : void goHome()),
        onChange: (doc: unknown) => {
          if (readOnly) return;
          latest = doc;
          previewTimer ||= window.setTimeout(sendPreview, previewSent ? PREVIEW_EVERY_MS : FIRST_PREVIEW_MS);
        },
      });
      host.current.querySelector('.share-button')?.addEventListener('click', () => setSharing(true));
      // A copy starts clean of comments (they belong to the conversation on the original), and says so.
      if (copied) (host.current as HTMLElement & { say?: (message: string) => void }).say?.('This is your copy. Comments stay with the original.');
      // The call is told the board is open here: it then shows it to everyone in the call and keeps a link to it for
      // this person. until is when their access, given for the call, runs out; null when the board is theirs for good.
      if (callOrigins) {
        const message = live ? { type: 'xdocs:board-open', until: opened.until } : { type: 'xdocs:board-open' };
        for (const origin of callOrigins.split(',')) window.parent.postMessage(message, origin);
      }
    })().catch((error: { lost?: Lost }) => {
      if (cancelled) return;
      if (reloadsItself(error.lost, Boolean(callOrigins))) window.location.reload();
      else setFailed(error.lost ?? 'offline');
    });

    return () => {
      cancelled = true;
      stopListening();
      window.clearTimeout(cutOffTimer);
      sendPreview();
      window.removeEventListener('pagehide', sendPreview);
      engine?.destroy();
      store?.destroy();
      leave();
      html.classList.remove(...SURFACE_CLASSES, IN_CALL);
    };
  }, [id, title, template, live, readOnly, canShare, canComment, copyFrom, callOrigins, router]);

  // In a call, the call sends everyone's voice level many times a second, with a key for everyone in the call; each
  // pointer's bar follows its owner's, and the pointer of anyone live in the call is drawn as MeetSphere's point,
  // the mark that means live there. A key gone for a moment longer than LIVE_GRACE_MS means they left the call.
  useEffect(() => {
    if (!callOrigins) return;
    const origins = callOrigins.split(',');
    const seen = new Map<string, number>();
    const mark = () => {
      const now = Date.now();
      for (const pointer of host.current?.querySelectorAll<HTMLElement>('.peer[data-call]') ?? []) {
        const at = seen.get(pointer.dataset.call ?? '');
        pointer.classList.toggle('is-live', Boolean(pointer.dataset.call) && at !== undefined && now - at <= LIVE_GRACE_MS);
      }
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent || !origins.includes(event.origin)) return;
      const data = event.data as { type?: unknown; levels?: unknown; identity?: unknown };
      // Who is speaking, as the call holds it: the board follows them when the person here chose to.
      if (data?.type === 'meetsphere:speaker') {
        (host.current as (HTMLElement & { setCallSpeaker?: (identity: string | null) => void }) | null)?.setCallSpeaker?.(typeof data.identity === 'string' ? data.identity : null);
        return;
      }
      if (data?.type !== 'meetsphere:voices' || !data.levels || typeof data.levels !== 'object') return;
      const levels = data.levels as Record<string, unknown>;
      const now = Date.now();
      for (const identity of Object.keys(levels)) seen.set(identity, now);
      for (const pointer of host.current?.querySelectorAll<HTMLElement>('.peer[data-call]') ?? []) {
        const level = levels[pointer.dataset.call ?? ''];
        pointer.style.setProperty('--voice', `${typeof level === 'number' ? Math.round(Math.min(1, Math.max(0, level)) * 100) : 0}%`);
      }
      mark();
    };
    window.addEventListener('message', onMessage);
    const timer = window.setInterval(mark, LIVE_GRACE_MS / 3);
    return () => {
      window.removeEventListener('message', onMessage);
      window.clearInterval(timer);
    };
  }, [callOrigins]);

  // Edits made while cut off live only in this tab until the connection is back, unless this browser keeps a
  // copy of the surface: without one, leaving would lose them. So do edits a full browser storage refused.
  useEffect(() => {
    if (!storageFull && (!cutOff || keepsCopy)) return;
    const hold = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', hold);
    return () => window.removeEventListener('beforeunload', hold);
  }, [cutOff, keepsCopy, storageFull]);

  if (failed) {
    return (
      <p className="surface-failed" role="alert">
        {FAILURES[failed]}{' '}
        {failed === 'signed-out' ? (
          <Link href={`/sign-in?next=${encodeURIComponent(`/s/${id}`)}`}>Sign in</Link>
        ) : failed === 'outdated' ? (
          // A full load, for the new code: a page of the app's own, not a step inside it.
          <a href={`/s/${id}${callOrigins ? '?call=1' : ''}`}>Reload</a>
        ) : (
          <Link href="/surfaces">Back to your surfaces</Link>
        )}
      </p>
    );
  }
  return (
    <>
      <div ref={host} className="surface-host" />
      {cutOff && (
        <p className="surface-offline" role="status">
          {keepsCopy
            ? 'Connection lost. Your changes are kept on this device and go through once it is back.'
            : 'Connection lost. Keep this tab open: your changes go through when it is back.'}
        </p>
      )}
      {storageFull && (
        <p className="surface-offline" role="status">
          This browser has no room left to keep this surface. Keep this tab open: your latest changes last until it is closed.
        </p>
      )}
      {canShare && <ShareDialog surfaceId={id} open={sharing} onClose={() => setSharing(false)} callStart={callStart} />}
    </>
  );
}
