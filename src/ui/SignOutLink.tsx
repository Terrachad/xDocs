'use client';

import { useRouter } from 'next/navigation';
import { authClient } from '@/lib/auth-client';

/** Sign out, as a quiet link in the top row or a plain button on the account page. */
export function SignOutLink({ className = 'link-quiet', label = 'Sign out' }: { className?: string; label?: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        await authClient.signOut();
        router.replace('/sign-in');
        router.refresh();
      }}
    >
      {label}
    </button>
  );
}
