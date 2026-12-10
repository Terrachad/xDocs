'use client';

import { createClient } from '@liveblocks/client';
import { useEffect, useRef, useState } from 'react';
import { buildPreview } from '@/lib/preview';
import { roomOf } from '@/lib/rooms';
import { rename } from '@/server/surface-actions';
import { mountSurface } from './engine';
import { surfaceMarkup } from './markup';
import { ShareDialog } from './ShareDialog';
import { SAMPLE_PAGES } from './sample-pages';
import { liveStore, localStore, type SurfaceStore } from './store';
import './surface.css';

const SAMPLE_INTRO = 'Five cases. Arrange them, link them, draw on the board. Open any page, then pinch it small to come back.';
// Shown on the html element from the first frame, so the page never flashes the home screen's colours.
const SURFACE_CLASSES = ['is-surface', 'is-board', 'is-loading'];
// The home screen's miniature is written at most this often while someone works.
const PREVIEW_EVERY_MS = 4000;

type SurfaceProps = { id: string; title: string; sample: boolean; live: boolean; readOnly: boolean; canShare: boolean };

/**
 * Opens the surface's store (its Liveblocks room when live sync is set up, this browser otherwise),
 * then mounts the engine on it. Leaving takes both down again.
 */
export function Surface({ id, title, sample, live, readOnly, canShare }: SurfaceProps) {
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
      if (live) {
        // The free plan's badge sits bottom left, clear of the tools and the zoom; the row of people starts after it.
        const client = createClient({ authEndpoint: '/api/liveblocks-auth', throttle: 16, badgeLocation: 'bottom-left' });
        const entered = client.enterRoom(roomOf(id), { initialPresence: { cursor: null } });
        leave = entered.leave;
        store = await liveStore(entered.room);
      } else {
        store = localStore(id);
      }
      if (cancelled || !host.current) return;
      engine = mountSurface(host.current, {
        pages: sample ? SAMPLE_PAGES : [],
        title,
        markup: surfaceMarkup({ title, intro: sample ? SAMPLE_INTRO : undefined, canShare, readOnly }),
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
  }, [id, title, sample, live, readOnly, canShare]);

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
