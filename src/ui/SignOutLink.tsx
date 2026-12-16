'use client';

import { useRouter } from 'next/navigation';
import { authClient } from '@/lib/auth-client';
import { forgetCopies } from '@/lib/device-copies';

/** Sign out, as a quiet link in the top row or a plain button on the account page. */
export function SignOutLink({ className = 'link-quiet', label = 'Sign out' }: { className?: string; label?: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        const { error } = await authClient.signOut();
        // The surfaces kept in this browser for edits made while cut off go with the person.
        if (!error) await forgetCopies();
        router.replace('/sign-in');
        router.refresh();
      }}
    >
      {label}
    </button>
  );
}
