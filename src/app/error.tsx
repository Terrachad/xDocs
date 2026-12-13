'use client';

import { Band } from '@/ui/Band';
import { PageFoot } from '@/ui/PageFoot';

// Something failed on the way: say so plainly, and offer the one thing that usually helps.
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <>
      <Band who={null} where="other" />
      <main className="page">
        <h1 className="page-title">Something went wrong</h1>
        <p className="page-sub">The page did not load. Trying again usually helps; if it does not, come back in a minute.</p>
        <div className="page-section row-wrap">
          <button type="button" className="btn btn-secondary" onClick={reset}>
            Try again
          </button>
        </div>
        <PageFoot />
      </main>
    </>
  );
}
