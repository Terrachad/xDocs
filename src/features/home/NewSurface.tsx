'use client';

import { useRef } from 'react';
import { TEMPLATE_HINTS, TEMPLATE_NAMES, TEMPLATE_ORDER } from '@/lib/templates';
import { newSurface } from '@/server/surface-actions';
import { TemplateArt } from './TemplateArt';
import styles from './Home.module.css';


/**
 * The one way to make a surface: New opens a sheet with a blank surface first, then the templates, each pictured by
 * what it holds. On a wide screen New stands on the word's baseline; on a phone it floats at the bottom corner,
 * under the thumb, above the list as it scrolls (a layer of its own; the page leaves room under the foot for it).
 */
export function NewSurface() {
  const sheet = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className={`btn btn-primary ${styles.newButton}`} aria-haspopup="dialog" data-layer onClick={() => sheet.current?.showModal()}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
        <span>New surface</span>
      </button>
      <dialog
        ref={sheet}
        className={`dialog ${styles.newSheet}`}
        aria-labelledby="new-title"
        onClick={(event) => event.target === event.currentTarget && sheet.current?.close()}
      >
        <div className={styles.sheetHead}>
          <h2 className="dialog-title" id="new-title">
            New surface
          </h2>
          <form method="dialog">
            <button type="submit" className="btn btn-icon btn-quiet" aria-label="Close" title="Close (Esc)">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
              </svg>
            </button>
          </form>
        </div>
        <form action={newSurface}>
          <button type="submit" className={styles.blankOption}>
            <span className={styles.blankMark} aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M12 7v10M7 12h10" />
              </svg>
            </span>
            <span className={styles.optionText}>
              <span className={styles.optionName}>Blank surface</span>
              <span className={styles.optionHint}>A board and nothing on it yet</span>
            </span>
          </button>
        </form>
        <h3 className={styles.sheetLabel}>From a template</h3>
        <ul className={styles.templates}>
          {TEMPLATE_ORDER.map((template) => (
            <li key={template}>
              <form action={newSurface}>
                <input type="hidden" name="template" value={template} />
                <button type="submit" className={styles.template} data-template={template}>
                  <span className={styles.templateArt} aria-hidden="true">
                    <TemplateArt template={template} />
                  </span>
                  <span className={styles.optionText}>
                    <span className={styles.optionName}>{TEMPLATE_NAMES[template]}</span>
                    <span className={styles.optionHint}>{TEMPLATE_HINTS[template]}</span>
                  </span>
                </button>
              </form>
            </li>
          ))}
        </ul>
      </dialog>
    </>
  );
}
