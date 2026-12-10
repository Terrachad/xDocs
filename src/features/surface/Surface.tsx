'use client';

import { createClient, LiveMap } from '@liveblocks/client';
import { useEffect, useRef, useState } from 'react';
import { buildPreview } from '@/lib/preview';
import { roomOf } from '@/lib/rooms';
import { diff } from './records';
import { rename } from '@/server/surface-actions';
import { mountSurface } from './engine';
import { surfaceMarkup } from './markup';
import { ShareDialog } from './ShareDialog';
import { TEMPLATES } from './templates';
import type { Template } from '@/lib/templates';
import { liveStore, localStore, type SurfaceStore } from './store';
import './surface.css';

// Shown on the html element from the first frame, so the page never flashes the home screen's colours.
const SURFACE_CLASSES = ['is-surface', 'is-board', 'is-loading'];
// The home screen's miniature is written at most this often while someone works.
const PREVIEW_EVERY_MS = 4000;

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
  /** Who is signed in: the live connection belongs to them. */
  viewerId: string;
  /** A surface this one is a fresh copy of: its content is copied in before the board opens. */
  copyFrom?: string | null;
};

let client: ReturnType<typeof createClient> | null = null;
let clientFor: string | null = null;

/**
 * One Liveblocks client for the page and the person signed in. Mounting the surface twice (as React does
 * in development) then shares one connection to the room, so a new room's storage is made once. Someone
 * else signing in in the same tab gets a client of their own: the old one's tokens go with it.
 */
function liveClient(viewerId: string) {
  if (client && clientFor !== viewerId) {
    client.logout();
    client = null;
  }
  // The free plan's badge sits bottom left, clear of the tools and the zoom; the row of people starts after it.
  client ??= createClient({ authEndpoint: '/api/liveblocks-auth', throttle: 16, badgeLocation: 'bottom-left' });
  clientFor = viewerId;
  return client;
}

/**
 * Opens the surface's store (its Liveblocks room when live sync is set up, this browser otherwise),
 * then mounts the engine on it. Leaving takes both down again.
 */
export function Surface({ id, title, template, live, readOnly, canShare, canComment, viewerId, copyFrom = null }: SurfaceProps) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    const html = document.documentElement;
    html.classList.add(...SURFACE_CLASSES);
    let cancelled = false;
    let engine: { destroy: () => void } | null = null;
    let store: SurfaceStore | null = null;
    let leave = () => {};
    let previewTimer = 0;
    let latest: unknown = null;
    // keepalive lets the request finish even when the page is unloading.
    const sendPreview = () => {
      window.clearTimeout(previewTimer);
      previewTimer = 0;
      if (!latest) return;
      const body = JSON.stringify(buildPreview(latest as Parameters<typeof buildPreview>[0]));
      latest = null;
      void fetch(`/api/surfaces/${id}/preview`, { method: 'POST', body, keepalive: true, headers: { 'content-type': 'application/json' } }).catch(() => {});
    };
    window.addEventListener('pagehide', sendPreview);

    (async () => {
      const client = live ? liveClient(viewerId) : null;
      const open = async (surfaceId: string) => {
        if (!client) return { store: localStore(surfaceId), leave: () => {} };
        // A new room starts with its two maps, made once by Liveblocks: two screens opening it at the same
        // moment would otherwise each make their own, and one screen's writes would land in a lost map.
        const entered = client.enterRoom(roomOf(surfaceId), {
          initialPresence: { cursor: null },
          initialStorage: () => ({ records: new LiveMap(), texts: new LiveMap() }),
        });
        return { store: await liveStore(entered.room), leave: entered.leave };
      };
      const opened = await open(id);
      if (cancelled) {
        opened.store.destroy();
        opened.leave();
        return;
      }
      store = opened.store;
      leave = opened.leave;
      if (copyFrom && !store.records().size) {
        // A fresh copy: everything on the original goes in as this surface's first content, under its new name.
        const source = await open(copyFrom);
        const records = source.store.records();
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
        store,
        readOnly,
        canRename: canShare,
        onRename: (name: string) => rename(id, name),
        onChange: (doc: unknown) => {
          if (readOnly) return;
          latest = doc;
          previewTimer ||= window.setTimeout(sendPreview, PREVIEW_EVERY_MS);
        },
      });
      host.current.querySelector('.share-button')?.addEventListener('click', () => setSharing(true));
    })().catch(() => {
      if (!cancelled) setFailed(true);
    });

    return () => {
      cancelled = true;
      sendPreview();
      window.removeEventListener('pagehide', sendPreview);
      engine?.destroy();
      store?.destroy();
      leave();
      html.classList.remove(...SURFACE_CLASSES);
    };
  }, [id, title, template, live, readOnly, canShare, canComment, viewerId, copyFrom]);

  if (failed) {
    return (
      <p className="surface-failed" role="alert">
        This surface could not connect. Check your connection, then reload the page.
      </p>
    );
  }
  return (
    <>
      <div ref={host} className="surface-host" />
      {canShare && <ShareDialog surfaceId={id} open={sharing} onClose={() => setSharing(false)} />}
    </>
  );
}
