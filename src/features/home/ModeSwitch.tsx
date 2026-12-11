'use client';

import { useSyncExternalStore } from 'react';
import styles from './Home.module.css';

// The same switch the surfaces carry, and the same setting: Focus shows everything in black and white.
const MODE_KEY = 'xdocs-mode';
const CHANGED = 'xdocs-mode';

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
  const vivid = useSyncExternalStore(subscribe, vividNow, () => true);
  const toggle = () => {
    const next = !vividNow();
    document.documentElement.classList.toggle('is-vivid', next);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next ? '#f3f2ee' : '#000000');
    try {
      localStorage.setItem(MODE_KEY, next ? 'vivid' : 'focus');
    } catch {
      // Without storage the mode lasts until the page is left.
    }
    window.dispatchEvent(new Event(CHANGED));
  };
  return (
    <button
      type="button"
      role="switch"
      aria-checked={!vivid}
      className={styles.mode}
      title={vivid ? 'Focus: black and white' : 'Focus is on: colour is hidden'}
      onClick={toggle}
    >
      <span className={styles.modeLabel}>Focus</span>
      <span className={styles.modeTrack} aria-hidden="true">
        <span className={styles.modeKnob} />
      </span>
    </button>
  );
}
