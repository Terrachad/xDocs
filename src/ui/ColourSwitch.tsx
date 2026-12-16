'use client';

import { useSyncExternalStore } from 'react';

// One setting for every screen: black and white is xDocs' own look, and Colour turns on the light board. A surface
// reads the same setting (its engine listens for the same event).
const MODE_KEY = 'xdocs-colour';
const CHANGED = 'xdocs-colour';

const subscribe = (change: () => void) => {
  window.addEventListener(CHANGED, change);
  window.addEventListener('storage', change);
  return () => {
    window.removeEventListener(CHANGED, change);
    window.removeEventListener('storage', change);
  };
};
const vividNow = () => document.documentElement.classList.contains('is-vivid');

/**
 * Colour on or off, in every page's top row: a circle half black and half white while the look is black and white,
 * the colours around it once Colour is on.
 */
export function ColourSwitch() {
  const vivid = useSyncExternalStore(subscribe, vividNow, () => false);
  const toggle = () => {
    const next = !vividNow();
    document.documentElement.classList.toggle('is-vivid', next);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next ? '#f3f2ee' : '#000000');
    try {
      localStorage.setItem(MODE_KEY, next ? 'on' : 'off');
    } catch {
      // Without storage the choice lasts until the page is left.
    }
    window.dispatchEvent(new Event(CHANGED));
  };
  return (
    <button type="button" role="switch" aria-checked={vivid} aria-label="Colour" title={vivid ? 'Colour is on' : 'Colour is off'} className="colour-mark" onClick={toggle}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="7.5" />
        <path d="M12 4.5a7.5 7.5 0 0 1 0 15z" />
      </svg>
    </button>
  );
}
