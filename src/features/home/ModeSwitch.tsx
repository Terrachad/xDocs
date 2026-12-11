'use client';

import { useSyncExternalStore } from 'react';
import styles from './Home.module.css';

// The same switch the surfaces carry, and the same setting: black and white is xDocs' own look, and Colour
// turns on the light board in colour.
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

export function ModeSwitch() {
  const vivid = useSyncExternalStore(subscribe, vividNow, () => false);
  const toggle = () => {
    const next = !vividNow();
    document.documentElement.classList.toggle('is-vivid', next);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next ? '#f3f2ee' : '#000000');
    try {
      localStorage.setItem(MODE_KEY, next ? 'on' : 'off');
    } catch {
      // Without storage the mode lasts until the page is left.
    }
    window.dispatchEvent(new Event(CHANGED));
  };
  return (
    <button
      type="button"
      role="switch"
      aria-checked={vivid}
      className={styles.mode}
      title={vivid ? 'Colour is on: the light board' : 'Colour: show the board in colour'}
      onClick={toggle}
    >
      <span className={styles.modeLabel}>Colour</span>
      <span className={styles.modeTrack} aria-hidden="true">
        <span className={styles.modeKnob} />
      </span>
    </button>
  );
}
