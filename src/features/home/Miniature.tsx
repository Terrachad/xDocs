import type { Preview } from '@/lib/preview';
import styles from './Home.module.css';

const PAGE_CORNER = 0.18;
/** A page's lines in small: the title, then text, as [top, width, height] in parts of the page. */
const PAGE_LINES: [number, number, number][] = [
  [0.12, 0.62, 0.045],
  [0.26, 0.9, 0.022],
  [0.31, 0.78, 0.022],
  [0.36, 0.85, 0.022],
  [0.46, 0.5, 0.03],
  [0.54, 0.88, 0.022],
  [0.59, 0.7, 0.022],
];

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
          const pad = shape.w * 0.12;
          return (
            <g key={i}>
              <path d={d} className={styles.miniPage} />
              {PAGE_LINES.map(([y, w, h], k) => (
                <rect key={k} x={shape.x + pad} y={shape.y + shape.h * y} width={(shape.w - pad * 2) * w} height={shape.h * h} rx={shape.h * h * 0.4} className={styles.miniText} />
              ))}
            </g>
          );
        }
        if (shape.k === 'section') {
          return <rect key={i} x={shape.x} y={shape.y} width={shape.w} height={shape.h} rx={14} className={styles.miniSection} style={{ stroke: fill }} />;
        }
        // Words on the board read as a line of them; a sticker as a dot of colour.
        if (shape.k === 'text') {
          const h = Math.min(shape.h * 0.5, 22);
          return <rect key={i} x={shape.x} y={shape.y + (shape.h - h) / 2} width={shape.w * 0.8} height={h} rx={h / 2} className={styles.miniWords} />;
        }
        if (shape.k === 'sticker') {
          return <circle key={i} cx={shape.x + shape.w / 2} cy={shape.y + shape.h / 2} r={Math.min(shape.w, shape.h) * 0.36} className={styles.miniSticker} />;
        }
        if (shape.k === 'shape' && shape.s === 'diamond') {
          const { x, y, w, h } = shape;
          return <path key={i} d={`M${x + w / 2} ${y}L${x + w} ${y + h / 2}L${x + w / 2} ${y + h}L${x} ${y + h / 2}Z`} className={styles.miniFill} style={fill ? { fill } : undefined} />;
        }
        if (shape.k === 'shape' && shape.s === 'ellipse') {
          return <ellipse key={i} cx={shape.x + shape.w / 2} cy={shape.y + shape.h / 2} rx={shape.w / 2} ry={shape.h / 2} className={styles.miniFill} style={fill ? { fill } : undefined} />;
        }
        return (
          <rect
            key={i}
            x={shape.x}
            y={shape.y}
            width={shape.w}
            height={shape.h}
            rx={shape.k === 'board' ? 18 : 6}
            className={shape.k === 'board' || shape.k === 'image' ? styles.miniOutline : styles.miniFill}
            style={fill ? { fill: shape.k === 'board' ? 'none' : fill, stroke: shape.k === 'board' ? fill : undefined } : undefined}
          />
        );
      })}
    </svg>
  );
}
