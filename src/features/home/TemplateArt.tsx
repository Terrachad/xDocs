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

/** Each template drawn from what it holds: its pages as sheets, its board's stickies, sections and links as they lie. */
export function TemplateArt({ template }: { template: Template }) {
  return (
    <svg viewBox="0 0 240 150" className={styles.templateSvg} aria-hidden="true">
      {template === 'sprint' && (
        <>
          <g className={styles.artBack}>
            <path d={sheet(14, 22, 74, 116, 22)} className={styles.sheet} />
            <rect x="26" y="36" width="42" height="7" rx="3.5" className={styles.sheetInk} />
            <Lines x={26} y={52} widths={[48, 40]} gap={10} />
            <rect x="26" y="76" width="50" height="30" rx="4" className={styles.sheetTable} />
            <path d="M26 86h50M26 96h50M48 76v30" className={styles.sheetRule} />
          </g>
          <g className={styles.artFront}>
            {[104, 138, 172, 206].map((x, k) => (
              <rect key={x} x={x} y="30" width="26" height="18" rx="5" className={`${styles.sticky} ${styles[k === 2 ? 'coral' : 'sky']}`} />
            ))}
            <path d="M131 39h5M165 39h5M199 39h5" className={styles.artLink} />
            <ellipse cx="185" cy="39" rx="21" ry="16" className={styles.artLink} />
            {[104, 136, 168].map((x, k) => (
              <g key={x} transform={`rotate(${k % 2 ? -4 : 3} ${x + 14} ${92})`}>
                <rect x={x} y="78" width="28" height="28" rx="3" className={`${styles.sticky} ${styles.lemon}`} />
                <rect x={x + 6} y="86" width="14" height="4" rx="2" className={styles.stickyLine} />
              </g>
            ))}
            <path d="M216 76l18 18-18 18-18-18z" className={`${styles.sticky} ${styles.mint}`} />
          </g>
        </>
      )}
      {template === 'journey' && (
        <>
          <g className={styles.artBack}>
            <path d={sheet(14, 22, 74, 116, 22)} className={styles.sheet} />
            <rect x="26" y="36" width="42" height="7" rx="3.5" className={styles.sheetInk} />
            <Lines x={26} y={52} widths={[48, 40, 44, 30]} gap={10} />
          </g>
          <g className={styles.artFront}>
            {[102, 136, 170, 204].map((x) => (
              <path key={x} d={`M${x + 5} 20h28l-5 12h-28z`} className={styles.artLabel} />
            ))}
            <path d="M104 66c10-10 16-8 22-2s12 22 22 20 14-14 22-18 22-12 32-14" className={styles.artLink} />
            {[
              [118, 'lilac'],
              [150, 'lilac'],
              [182, 'lilac'],
              [214, 'lilac'],
            ].map(([x, tone], k) => (
              <circle key={x as number} cx={x as number} cy={[60, 84, 66, 50][k]} r="5" className={`${styles.sticky} ${styles[tone as 'lilac']}`} />
            ))}
            {[104, 138, 172, 206].map((x) => (
              <rect key={x} x={x} y="100" width="26" height="26" rx="3" className={`${styles.sticky} ${styles.mint}`} />
            ))}
          </g>
        </>
      )}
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
      {template === 'launch' && (
        <>
          <g className={styles.artBack}>
            <path d={sheet(18, 30, 70, 104, 20)} className={styles.sheet} />
            <path d={sheet(30, 18, 70, 104, 20)} className={styles.sheet} />
            <rect x="42" y="32" width="40" height="7" rx="3.5" className={styles.sheetInk} />
            <Lines x={42} y={48} widths={[44, 36, 40, 30]} gap={10} />
          </g>
          <g className={styles.artFront}>
            {[
              [118, 'sky', [36, 76]],
              [158, 'lemon', [36, 76, 116]],
              [198, 'mint', [36, 76]],
            ].map(([x, tone, ys]) => (
              <g key={x as number}>
                <rect x={x as number} y="20" width="34" height="6" rx="3" className={styles.artLabel} />
                {(ys as number[]).map((y) => (
                  <rect key={y} x={x as number} y={y} width="34" height="32" rx="3" className={`${styles.sticky} ${styles[tone as 'mint']}`} />
                ))}
              </g>
            ))}
          </g>
        </>
      )}
      {template === 'brainstorm' && (
        <g className={styles.artFront}>
          {[
            [70, 34],
            [120, 22],
            [170, 34],
            [170, 102],
            [120, 114],
            [70, 102],
          ].map(([x, y]) => (
            <path key={`${x}-${y}`} d={`M120 75L${x} ${y}`} className={styles.artLink} />
          ))}
          {[
            [70, 34, 'mint'],
            [120, 22, 'sky'],
            [170, 34, 'lemon'],
            [170, 102, 'coral'],
            [120, 114, 'lemon'],
            [70, 102, 'sky'],
          ].map(([x, y, tone]) => (
            <rect key={`s-${x}-${y}`} x={(x as number) - 15} y={(y as number) - 14} width="30" height="28" rx="3" className={`${styles.sticky} ${styles[tone as 'mint']}`} />
          ))}
          <rect x="100" y="56" width="40" height="38" rx="4" className={styles.sheetInk} />
        </g>
      )}
      {template === 'research' && (
        <>
          <g className={styles.artBack}>
            <path d={sheet(16, 22, 74, 116, 22)} className={styles.sheet} />
            <rect x="28" y="36" width="40" height="7" rx="3.5" className={styles.sheetInk} />
            {[54, 78, 102].map((y) => (
              <g key={y}>
                <rect x="28" y={y} width="3" height="14" rx="1.5" className={styles.sheetInk} />
                <rect x="36" y={y + 1} width="40" height="5" rx="2.5" className={styles.sheetLine} />
                <rect x="36" y={y + 9} width="30" height="5" rx="2.5" className={styles.sheetLine} />
              </g>
            ))}
          </g>
          <g className={styles.artFront}>
            {[
              [108, 'sky'],
              [152, 'mint'],
              [196, 'coral'],
            ].map(([x, tone]) => (
              <g key={x as number}>
                <rect x={x as number} y="22" width="36" height="6" rx="3" className={styles.artLabel} />
                {[38, 76].map((y, k) => (
                  <g key={y} transform={`rotate(${k ? -3 : 3} ${(x as number) + 18} ${y + 16})`}>
                    <rect x={x as number} y={y} width="36" height="32" rx="3" className={`${styles.sticky} ${styles[tone as 'mint']}`} />
                    <rect x={(x as number) + 6} y={y + 9} width="20" height="4" rx="2" className={styles.stickyLine} />
                  </g>
                ))}
              </g>
            ))}
          </g>
        </>
      )}
      {template === 'trip' && (
        <>
          <g className={styles.artBack}>
            <path d={sheet(18, 18, 96, 132, 26)} className={styles.sheet} />
            <rect x="32" y="34" width="52" height="8" rx="4" className={styles.sheetInk} />
            <rect x="32" y="52" width="68" height="48" rx="4" className={styles.sheetTable} />
            <path d="M32 64h68M32 76h68M32 88h68M56 52v48" className={styles.sheetRule} />
            {[110, 122].map((y, k) => (
              <g key={y}>
                <rect x="32" y={y} width="9" height="9" rx="2.5" className={k ? styles.sheetBox : styles.sheetTick} />
                <rect x="47" y={y + 2} width={k ? 34 : 44} height="5" rx="2.5" className={styles.sheetLine} />
              </g>
            ))}
          </g>
          <g className={styles.artFront}>
            {[
              [136, 40, 'coral'],
              [176, 30, 'sky'],
              [150, 88, 'lemon'],
              [196, 82, 'coral'],
            ].map(([x, y, tone], k) => (
              <g key={k} transform={`rotate(${k % 2 ? -5 : 4} ${(x as number) + 18} ${(y as number) + 16})`}>
                <rect x={x as number} y={y as number} width="36" height="34" rx="3" className={`${styles.sticky} ${styles[tone as 'mint']}`} />
                <rect x={(x as number) + 6} y={(y as number) + 9} width="22" height="4" rx="2" className={styles.stickyLine} />
              </g>
            ))}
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
