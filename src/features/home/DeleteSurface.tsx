'use client';

import { useTransition } from 'react';
import { removeSurface } from '@/server/surface-actions';
import styles from './Home.module.css';

export function DeleteSurface({ id, title }: { id: string; title: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className={styles.delete}
      disabled={pending}
      aria-label={`Delete ${title}`}
      onClick={() => {
        if (window.confirm(`Delete “${title}”? Its pages and boards go for everyone it is shared with. This cannot be undone.`)) {
          start(() => removeSurface(id));
        }
      }}
    >
      {pending ? 'Deleting' : 'Delete'}
    </button>
  );
}
