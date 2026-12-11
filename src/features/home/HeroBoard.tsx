'use client';

import { useEffect, useRef } from 'react';
import styles from './Home.module.css';

/** A page cut like the cards on a board: square corners but one, the top right, rounded wide. */
function sheet(x: number, y: number, w: number, h: number, r: number) {
  return `M${x} ${y}h${w - r}a${r} ${r} 0 0 1 ${r} ${r}v${h - r}h${-w}z`;
}

function Layer({ delay, float, children }: { delay: number; float: 1 | 2 | 3; children: React.ReactNode }) {
  return (
    <g className={styles.pop} style={{ '--d': `${delay}ms` } as React.CSSProperties}>
      <g className={styles[`float${float}`]}>{children}</g>
    </g>
  );
}

/**
 * The home screen's opening picture: a board in small, alive. Two pages, notes stuck around them, a line
 * drawing itself from one to the other and two people at work. It leans after the pointer, layer by layer.
 */
export function HeroBoard() {
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = frame.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches || !window.matchMedia('(hover: hover)').matches) return;
    let raf = 0;
    const move = (event: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        el.style.setProperty('--px', ((event.clientX / window.innerWidth) * 2 - 1).toFixed(3));
        el.style.setProperty('--py', ((event.clientY / window.innerHeight) * 2 - 1).toFixed(3));
      });
    };
    window.addEventListener('pointermove', move, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', move);
    };
  }, []);

  return (
    <div className={styles.heroArt} ref={frame} aria-hidden="true">
      <svg viewBox="0 0 600 470" className={styles.heroSvg}>
        <g className={styles.depth1}>
          <Layer delay={120} float={2}>
            <path d={sheet(46, 62, 236, 312, 62)} className={styles.sheet} />
            <rect x="72" y="100" width="128" height="15" rx="7.5" className={styles.sheetInk} />
            <rect x="72" y="136" width="170" height="7" rx="3.5" className={styles.sheetLine} />
            <rect x="72" y="152" width="150" height="7" rx="3.5" className={styles.sheetLine} />
            <rect x="72" y="168" width="162" height="7" rx="3.5" className={styles.sheetLine} />
            <rect x="72" y="200" width="70" height="10" rx="5" className={styles.sheetInk} />
            {[226, 248, 270].map((y, k) => (
              <g key={y}>
                <rect x="72" y={y - 6} width="12" height="12" rx="3.5" className={k === 0 ? styles.sheetTick : styles.sheetBox} />
                <rect x="94" y={y - 3.5} width={[120, 96, 134][k]} height="7" rx="3.5" className={styles.sheetLine} />
              </g>
            ))}
            <rect x="72" y="304" width="184" height="46" rx="6" className={styles.sheetTable} />
            <path d="M72 327h184M133 304v46M194 304v46" className={styles.sheetRule} />
          </Layer>
        </g>

        <g className={styles.depth3}>
          <Layer delay={260} float={1}>
            <g transform="rotate(-5 426 322)">
              <path d={sheet(336, 214, 180, 216, 46)} className={styles.sheet} />
              <rect x="358" y="244" width="94" height="12" rx="6" className={styles.sheetInk} />
              <rect x="358" y="270" width="136" height="64" rx="8" className={styles.sheetPicture} />
              <rect x="358" y="350" width="126" height="6" rx="3" className={styles.sheetLine} />
              <rect x="358" y="364" width="104" height="6" rx="3" className={styles.sheetLine} />
              <rect x="358" y="378" width="118" height="6" rx="3" className={styles.sheetLine} />
            </g>
            <path d="M350 398c30-22 92-24 126-6" className={styles.ink} pathLength={1} />
          </Layer>
        </g>

        <g className={styles.depth2}>
          <Layer delay={420} float={3}>
            <g transform="rotate(7 356 116)">
              <rect x="304" y="64" width="104" height="104" rx="6" className={`${styles.sticky} ${styles.lemon}`} />
              <rect x="318" y="84" width="62" height="7" rx="3.5" className={styles.stickyLine} />
              <rect x="318" y="98" width="74" height="7" rx="3.5" className={styles.stickyLine} />
              <rect x="318" y="112" width="44" height="7" rx="3.5" className={styles.stickyLine} />
            </g>
          </Layer>
          <Layer delay={520} float={2}>
            <g transform="rotate(4 532 150)">
              <rect x="496" y="114" width="74" height="74" rx="6" className={`${styles.sticky} ${styles.sky}`} />
              <rect x="508" y="130" width="44" height="6" rx="3" className={styles.stickyLine} />
              <rect x="508" y="142" width="32" height="6" rx="3" className={styles.stickyLine} />
            </g>
          </Layer>
          <Layer delay={600} float={1}>
            <g transform="rotate(-9 254 372)">
              <rect x="212" y="330" width="86" height="86" rx="6" className={`${styles.sticky} ${styles.coral}`} />
              <rect x="226" y="348" width="52" height="7" rx="3.5" className={styles.stickyLine} />
              <rect x="226" y="362" width="38" height="7" rx="3.5" className={styles.stickyLine} />
            </g>
          </Layer>
          <path d="M360 174v22h66v14" className={styles.link} pathLength={1} />
          <path d="M418 202l8 10 8-10" className={styles.linkHead} />
        </g>

        <g className={styles.depth3}>
          <g className={styles.cursorA}>
            <path d="M0 0v22l6-6 5 11 4-2-5-11h9z" className={`${styles.pointer} ${styles.lilacFill}`} />
            <rect x="16" y="22" width="40" height="22" rx="11" className={styles.lilacFill} />
            <text x="36" y="37" className={styles.cursorName}>Ada</text>
          </g>
          <g className={styles.cursorB}>
            <path d="M0 0v22l6-6 5 11 4-2-5-11h9z" className={`${styles.pointer} ${styles.mintFill}`} />
            <rect x="16" y="22" width="40" height="22" rx="11" className={styles.mintFill} />
            <text x="36" y="37" className={styles.cursorName}>Lee</text>
          </g>
        </g>
      </svg>
    </div>
  );
}
