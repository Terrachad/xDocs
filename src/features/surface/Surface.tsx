'use client';

import { useEffect, useRef } from 'react';
import { mountSurface } from './engine';
import { surfaceMarkup } from './markup';
import { SAMPLE_PAGES } from './sample-pages';
import './surface.css';

const SAMPLE_INTRO = 'Five cases. Arrange them, link them, draw on the board. Open any page, then pinch it small to come back.';

type SurfaceProps = { id: string; title: string; sample: boolean };

/** Mounts the surface engine into its own element and takes it down again on the way out. */
export function Surface({ id, title, sample }: SurfaceProps) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!host.current) return;
    const engine = mountSurface(host.current, {
      pages: sample ? SAMPLE_PAGES : [],
      surfaceId: id,
      title,
      markup: surfaceMarkup({ title, intro: sample ? SAMPLE_INTRO : undefined }),
    });
    return () => engine.destroy();
  }, [id, title, sample]);

  return <div ref={host} />;
}
