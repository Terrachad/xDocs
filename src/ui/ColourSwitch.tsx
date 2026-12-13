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
    <button type="button" role="switch" aria-checked={vivid} className="switch" onClick={toggle}>
      Colour
      <span className="switch-track" aria-hidden="true">
        <span className="switch-knob" />
      </span>
    </button>
  );
}
