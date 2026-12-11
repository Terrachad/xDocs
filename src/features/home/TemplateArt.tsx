import type { Template } from '@/lib/templates';
import styles from './Home.module.css';

function sheet(x: number, y: number, w: number, h: number, r: number) {
  return `M${x} ${y}h${w - r}a${r} ${r} 0 0 1 ${r} ${r}v${h - r}h${-w}z`;
}

const FAN_TONES = ['coral', 'sky', 'lemon', 'mint', 'lilac'] as const;

function Lines({ x, y, widths, gap = 12 }: { x: number; y: number; widths: number[]; gap?: number }) {
  return (
    <>
      {widths.map((w, k) => (
        <rect key={k} x={x} y={y + k * gap} width={w} height="5" rx="2.5" className={styles.sheetLine} />
      ))}
    </>
  );
}

/** Each template drawn from what it holds: the agenda and its notes, the plan's path, the retro's three columns, a fan of case pages. */
export function TemplateArt({ template }: { template: Template }) {
  return (
    <svg viewBox="0 0 240 150" className={styles.templateSvg} aria-hidden="true">
      {template === 'notes' && (
        <>
          <g className={styles.artBack}>
            <path d={sheet(34, 20, 118, 130, 30)} className={styles.sheet} />
            <rect x="50" y="38" width="62" height="9" rx="4.5" className={styles.sheetInk} />
            {[62, 78, 94].map((y, k) => (
              <g key={y}>
                <circle cx="54" cy={y + 2.5} r="4" className={styles.sheetBox} />
                <rect x="64" y={y} width={[66, 54, 72][k]} height="5" rx="2.5" className={styles.sheetLine} />
              </g>
            ))}
            <rect x="50" y="114" width="12" height="12" rx="3.5" className={styles.sheetTick} />
            <rect x="68" y="117" width="58" height="5" rx="2.5" className={styles.sheetLine} />
          </g>
          <g className={styles.artFront}>
            <g transform="rotate(7 184 50)">
              <rect x="158" y="24" width="52" height="52" rx="4" className={`${styles.sticky} ${styles.lemon}`} />
              <rect x="166" y="34" width="30" height="4" rx="2" className={styles.stickyLine} />
              <rect x="166" y="43" width="22" height="4" rx="2" className={styles.stickyLine} />
            </g>
            <g transform="rotate(-6 190 104)">
              <rect x="166" y="80" width="48" height="48" rx="4" className={`${styles.sticky} ${styles.lemon}`} />
              <rect x="174" y="90" width="26" height="4" rx="2" className={styles.stickyLine} />
            </g>
          </g>
        </>
      )}
      {template === 'plan' && (
        <>
          <g className={styles.artBack}>
            <path d={sheet(20, 18, 90, 132, 26)} className={styles.sheet} />
            <rect x="34" y="34" width="48" height="8" rx="4" className={styles.sheetInk} />
            <Lines x={34} y={52} widths={[60, 50, 56]} gap={11} />
            <rect x="34" y="94" width="62" height="34" rx="4" className={styles.sheetTable} />
            <path d="M34 105h62M34 116h62M65 94v34" className={styles.sheetRule} />
          </g>
          <g className={styles.artFront}>
            <rect x="124" y="56" width="26" height="26" rx="3" className={`${styles.sticky} ${styles.sky}`} />
            <rect x="162" y="56" width="26" height="26" rx="3" className={`${styles.sticky} ${styles.mint}`} />
            <rect x="200" y="56" width="26" height="26" rx="3" className={`${styles.sticky} ${styles.coral}`} />
            <path d="M151 69h9M189 69h9" className={styles.artLink} />
            <path d="M156 66l3 3-3 3M194 66l3 3-3 3" className={styles.artLink} />
          </g>
        </>
      )}
      {template === 'retro' && (
        <>
          <g className={styles.artBack}>
            {[30, 98, 166].map((x) => (
              <rect key={x} x={x} y="20" width="50" height="8" rx="4" className={styles.artLabel} />
            ))}
          </g>
          <g className={styles.artFront}>
            {[
              [30, 'mint', [40, 92]],
              [98, 'lemon', [40, 92]],
              [166, 'coral', [40]],
            ].map(([x, tone, ys]) =>
              (ys as number[]).map((y, k) => (
                <g key={`${x}-${y}`} transform={`rotate(${k % 2 ? -4 : 3} ${(x as number) + 24} ${y + 24})`}>
                  <rect x={x as number} y={y} width="48" height="46" rx="4" className={`${styles.sticky} ${styles[tone as 'mint']}`} />
                  <rect x={(x as number) + 8} y={y + 10} width="26" height="4" rx="2" className={styles.stickyLine} />
                  <rect x={(x as number) + 8} y={y + 19} width="18" height="4" rx="2" className={styles.stickyLine} />
                </g>
              )),
            )}
          </g>
        </>
      )}
      {template === 'sample' && (
        <g className={styles.artFan}>
          {[-18, -9, 0, 9, 18].map((angle, k) => (
            <g key={angle} className={styles.fanCard} style={{ '--k': k } as React.CSSProperties}>
              <g transform={`rotate(${angle} 120 236)`}>
                <path d={sheet(86, 30, 68, 92, 18)} className={styles.sheet} />
                <rect x="94" y="42" width="44" height="24" rx="3" className={`${styles.sheetPicture} ${styles[FAN_TONES[k] ?? 'coral']}`} />
                <Lines x={94} y={74} widths={[40, 32, 36]} gap={9} />
              </g>
            </g>
          ))}
        </g>
      )}
    </svg>
  );
}
