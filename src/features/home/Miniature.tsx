import type { Preview } from '@/lib/preview';
import styles from './Home.module.css';

const PAGE_CORNER = 0.18;

/** The surface's own board in small: pages as white sheets cut like the cards, the rest in their colours. */
export function Miniature({ preview }: { preview: Preview }) {
  const pad = 40;
  return (
    <svg
      className={styles.miniature}
      viewBox={`${-pad} ${-pad} ${preview.w + pad * 2} ${preview.h + pad * 2}`}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      {preview.shapes.map((shape, i) => {
        const fill = shape.c ? `var(--tone-${shape.c}, var(--${shape.c}))` : undefined;
        if (shape.k === 'page') {
          const r = shape.w * PAGE_CORNER;
          const d = `M${shape.x} ${shape.y}h${shape.w - r}a${r} ${r} 0 0 1 ${r} ${r}v${shape.h - r}h${-shape.w}z`;
          return <path key={i} d={d} className={styles.miniPage} />;
        }
        if (shape.k === 'section') {
          return <rect key={i} x={shape.x} y={shape.y} width={shape.w} height={shape.h} rx={14} className={styles.miniSection} style={{ stroke: fill }} />;
        }
        return (
          <rect
            key={i}
            x={shape.x}
            y={shape.y}
            width={shape.w}
            height={shape.h}
            rx={shape.k === 'board' ? 18 : 6}
            className={shape.k === 'board' || shape.k === 'image' || shape.k === 'text' ? styles.miniOutline : styles.miniFill}
            style={fill ? { fill: shape.k === 'board' ? 'none' : fill, stroke: shape.k === 'board' ? fill : undefined } : undefined}
          />
        );
      })}
    </svg>
  );
}
