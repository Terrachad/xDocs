import type { ReactNode } from 'react';
import { ColourSwitch } from './ColourSwitch';

/** The foot of every page that is not a surface: a hairline, the page's quiet links, and the Colour switch. */
export function PageFoot({ children }: { children?: ReactNode }) {
  return (
    <footer className="page-foot">
      <span className="page-foot-links">{children}</span>
      <ColourSwitch />
    </footer>
  );
}
