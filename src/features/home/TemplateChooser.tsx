'use client';

import { useRef } from 'react';
import { TEMPLATE_HINTS, TEMPLATE_NAMES, type Template } from '@/lib/templates';
import { newSurface } from '@/server/surface-actions';
import { TemplateArt } from './TemplateArt';
import styles from './Home.module.css';

const TEMPLATE_ORDER: Template[] = ['notes', 'plan', 'retro', 'sample'];

/** From a template: a dialog of the templates, each a picture beside its name and what it holds; one press makes it. */
export function TemplateChooser() {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className="btn btn-secondary btn-lg" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        From a template
      </button>
      <dialog
        ref={dialog}
        className="dialog"
        aria-labelledby="templates-title"
        onClick={(event) => event.target === event.currentTarget && dialog.current?.close()}
      >
        <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
          <h2 className="dialog-title" id="templates-title">
            Start from a template
          </h2>
          <form method="dialog">
            <button type="submit" className="btn btn-icon btn-quiet" aria-label="Close" title="Close (Esc)">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
              </svg>
            </button>
          </form>
        </div>
        <ul className={styles.chooser}>
          {TEMPLATE_ORDER.map((template) => (
            <li key={template}>
              <form action={newSurface}>
                <input type="hidden" name="template" value={template} />
                <button type="submit" className={styles.template} data-template={template}>
                  <span className={styles.templateArt} aria-hidden="true">
                    <TemplateArt template={template} />
                  </span>
                  <span className={styles.templateText}>
                    <span className={styles.templateName}>{TEMPLATE_NAMES[template]}</span>
                    <span className={styles.templateHint}>{TEMPLATE_HINTS[template]}</span>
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
