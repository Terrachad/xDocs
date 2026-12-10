'use client';

import { useRouter } from 'next/navigation';
import { authClient } from '@/lib/auth-client';
import styles from './Home.module.css';

export function SignOut() {
  const router = useRouter();
  return (
    <button
      type="button"
      className={styles.signOut}
      onClick={async () => {
        await authClient.signOut();
        router.replace('/sign-in');
        router.refresh();
      }}
    >
      Sign out
    </button>
  );
}
