import type { ReactNode } from 'react';

/** The foot of a page that has quiet links to end on: a hairline and the links. Colour lives in the top row. */
export function PageFoot({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return (
    <footer className="page-foot">
      <span className="page-foot-links">{children}</span>
    </footer>
  );
}
