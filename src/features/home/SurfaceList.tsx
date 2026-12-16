'use client';

import { VIEW_COOKIE, type SurfaceView } from '@/lib/surface-view';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition, type KeyboardEvent } from 'react';
import type { SurfaceSummary } from '@/server/surfaces';
import { confirmAction } from '@/lib/confirm';
import { forgetCopiesBeyond } from '@/lib/device-copies';
import { duplicate, leave, removeSurface, rename, setPinned } from '@/server/surface-actions';
import { Miniature } from './Miniature';
import styles from './Home.module.css';

const ACCESS_LABELS = { owner: 'Yours', edit: 'Can edit', comment: 'Can comment', view: 'Can view' } as const;
const SORTS = { changed: 'Recent', name: 'Name', created: 'Newest' } as const;
const FILTERS = { all: 'All surfaces', mine: 'Yours', shared: 'Shared with you' } as const;
type Sort = keyof typeof SORTS;
/** Find, show and sort appear once there is more than one surface to look through. */
const FIND_FROM = 2;
type Filter = keyof typeof FILTERS;

// The server and the browser can sit in different time zones: the page first shows UTC, the same on both,
// then the reader's own time once it runs in their browser.
const inUtc = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
const noChange = () => () => {};
const useInBrowser = () => useSyncExternalStore(noChange, () => true, () => false);
const byName = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
const timeOnly = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
const dayOnly = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const DAY = 86_400_000;
// The reader's clock when the page loaded: enough to say today, yesterday, this week.
const LOADED = new Date();

/** When a surface was last touched, in the words a list is grouped by: today, yesterday, this week, earlier. */
function whenGroup(date: Date, now: Date) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const t = date.getTime();
  if (t >= start) return 'Today';
  if (t >= start - DAY) return 'Yesterday';
  if (t >= start - 6 * DAY) return 'This week';
  return 'Earlier';
}

/** Stepping into a surface: how long its card takes to fill the screen, on what curve, and the hand-over. */
const STEP_IN_MS = 460;
const STEP_IN_CURVE = 'cubic-bezier(0.16, 0.84, 0.24, 1)';
const HAND_OVER_MS = 220;
const LONGEST_WAIT_MS = 6000;
const TONES = ['--tone-lemon', '--tone-coral', '--tone-sky', '--tone-mint', '--tone-lilac', '--tone-tangerine', '--tone-ink', '--mini'];

/**
 * Opening a surface: its card grows to fill the screen with the board inside it in small, and the surface
 * takes over once it has drawn itself. The veil hangs off the root element, so the surface's loading
 * veil over the page body does not hide it.
 */
function stepInto(card: HTMLElement, go: () => void) {
  const from = card.getBoundingClientRect();
  const corners = getComputedStyle(card).borderRadius;
  const veil = document.createElement('div');
  veil.className = styles.veil ?? '';
  veil.setAttribute('aria-hidden', 'true');
  // The veil hangs outside the home screen, so it takes the home's colours with it.
  const tones = getComputedStyle(card);
  for (const name of TONES) veil.style.setProperty(name, tones.getPropertyValue(name));
  const picture = card.querySelector('svg');
  const copy = picture ? (picture.cloneNode(true) as SVGElement) : null;
  if (copy) veil.append(copy);
  document.documentElement.append(veil);
  const box = (r: { left: number; top: number; width: number; height: number }) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  const grow = veil.animate(
    [
      { ...box(from), borderRadius: corners },
      { ...box({ left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }), borderRadius: '0px' },
    ],
    { duration: STEP_IN_MS, easing: STEP_IN_CURVE, fill: 'forwards' },
  );
  copy?.animate([{ opacity: 1 }, { opacity: 1, offset: 0.55 }, { opacity: 0.35 }], { duration: STEP_IN_MS, easing: STEP_IN_CURVE, fill: 'forwards' });
  const html = document.documentElement;
  const drawn = new Promise<void>((resolve) => {
    const ready = () => html.classList.contains('is-surface') && !html.classList.contains('is-loading');
    const watch = new MutationObserver(() => {
      if (!ready()) return;
      watch.disconnect();
      resolve();
    });
    watch.observe(html, { attributes: true, attributeFilter: ['class'] });
    window.setTimeout(() => {
      watch.disconnect();
      resolve();
    }, LONGEST_WAIT_MS);
  });
  go();
  void Promise.all([grow.finished, drawn]).then(async () => {
    await veil.animate([{ opacity: 1 }, { opacity: 0 }], { duration: HAND_OVER_MS, easing: STEP_IN_CURVE, fill: 'forwards' }).finished;
    veil.remove();
  });
}

/** The home screen's surfaces: found by name, sorted, filtered by whose they are, pinned ones first, as a list or as tiles. */
export function SurfaceList({
  surfaces,
  view: initialView = 'list',
  viewerId,
  children,
}: {
  surfaces: SurfaceSummary[];
  view?: SurfaceView;
  viewerId?: string;
  children?: React.ReactNode;
}) {
  // Copies kept in this browser of surfaces this person can no longer edit (deleted, left, removed or lowered
  // while away) go, so nothing kept from then is ever sent.
  useEffect(() => {
    if (!viewerId) return;
    void forgetCopiesBeyond(viewerId, surfaces.flatMap((item) => (item.access === 'owner' || item.access === 'edit' ? [item.id] : [])));
  }, [viewerId, surfaces]);
  const [view, setView] = useState<SurfaceView>(initialView);
  const chooseView = (next: SurfaceView) => {
    setView(next);
    document.cookie = `${VIEW_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
  };
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('changed');
  const [filter, setFilter] = useState<Filter>('all');
  const shown = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    const list = surfaces
      .filter((item) => (filter === 'all' ? true : filter === 'mine' ? item.access === 'owner' : item.access !== 'owner'))
      .filter((item) => !needle || item.title.toLocaleLowerCase().includes(needle));
    const order = (a: SurfaceSummary, b: SurfaceSummary) =>
      sort === 'name' ? byName.compare(a.title, b.title) : sort === 'created' ? +b.createdAt - +a.createdAt : +b.updatedAt - +a.updatedAt;
    return [...list.filter((item) => item.pinned).sort(order), ...list.filter((item) => !item.pinned).sort(order)];
  }, [surfaces, query, sort, filter]);
  const shared = surfaces.some((item) => item.access !== 'owner');
  const inBrowser = useInBrowser();
  // Grouped by when they were last touched, pinned ones first, once the page runs in the reader's own clock;
  // sorted by name or by age, one list.
  const groups = useMemo(() => {
    const pinned = shown.filter((item) => item.pinned);
    const rest = shown.filter((item) => !item.pinned);
    const out: { title: string | null; items: SurfaceSummary[] }[] = [];
    if (pinned.length) out.push({ title: 'Pinned', items: pinned });
    if (!inBrowser || sort !== 'changed') {
      if (rest.length) out.push({ title: pinned.length ? 'Everything else' : null, items: rest });
      return out;
    }
    for (const item of rest) {
      const title = whenGroup(item.updatedAt, LOADED);
      const last = out[out.length - 1];
      if (last && last.title === title) last.items.push(item);
      else out.push({ title, items: [item] });
    }
    return out;
  }, [shown, inBrowser, sort]);

  return (
    <>
      <div className={styles.tools}>
        {surfaces.length >= FIND_FROM && (
          <label className={`search-field ${styles.find}`}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="6.5" />
              <path d="M16 16l4 4" />
            </svg>
            <input
              className="field-input is-compact"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Find a surface"
              aria-label="Find a surface by name"
            />
          </label>
        )}
        <div className={styles.pickers}>
          {surfaces.length >= FIND_FROM && shared && <Picker label="Show" value={filter} options={FILTERS} onChange={(value) => setFilter(value as Filter)} />}
          {surfaces.length >= FIND_FROM && <Picker label="Sort by" value={sort} options={SORTS} onChange={(value) => setSort(value as Sort)} />}
          {surfaces.length > 0 && <ViewSwitch view={view} onChange={chooseView} />}
        </div>
      </div>
      {children}
      {groups.map((group, g) => (
        <div key={group.title ?? 'all'} className={styles.group}>
          {group.title && <h2 className={styles.groupTitle}>{group.title}</h2>}
          <ul className={view === 'tiles' ? `${styles.grid} ${styles.tiles}` : styles.grid}>
            {group.items.map((item, index) => (
              <SurfaceCard key={item.id} item={item} index={g * 4 + index} />
            ))}
          </ul>
        </div>
      ))}
      {surfaces.length > 0 && !shown.length && <p className={styles.none}>No surface by that name.</p>}
    </>
  );
}

/** List or tiles, each drawn as what it gives. */
function ViewSwitch({ view, onChange }: { view: SurfaceView; onChange: (view: SurfaceView) => void }) {
  return (
    <span className={styles.views} role="group" aria-label="Show surfaces as">
      <button type="button" aria-pressed={view === 'list'} aria-label="List" title="List" onClick={() => onChange('list')}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 6.5h3M10 6.5h10M4 12h3M10 12h10M4 17.5h3M10 17.5h10" />
        </svg>
      </button>
      <button type="button" aria-pressed={view === 'tiles'} aria-label="Tiles" title="Tiles" onClick={() => onChange('tiles')}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4.5 4.5h6v6h-6zM13.5 4.5h6v6h-6zM4.5 13.5h6v6h-6zM13.5 13.5h6v6h-6z" />
        </svg>
      </button>
    </span>
  );
}

/** A choice from a short list: the phone's own picker opens it, and it reads as one of the page's controls. */
function Picker({ label, value, options, onChange }: { label: string; value: string; options: Record<string, string>; onChange: (value: string) => void }) {
  return (
    <span className="select">
      <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
        {Object.entries(options).map(([key, words]) => (
          <option key={key} value={key}>
            {words}
          </option>
        ))}
      </select>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M7 10l5 5 5-5" />
      </svg>
    </span>
  );
}

function SurfaceCard({ item, index }: { item: SurfaceSummary; index: number }) {
  const router = useRouter();
  const inBrowser = useInBrowser();
  // Today's surfaces say when; older ones say which day.
  const when = !inBrowser ? inUtc.format(item.updatedAt) : whenGroup(item.updatedAt, LOADED) === 'Today' ? timeOnly.format(item.updatedAt) : dayOnly.format(item.updatedAt);
  const [renaming, setRenaming] = useState(false);
  const [menu, setMenu] = useState(false);
  const [pending, start] = useTransition();
  const field = useRef<HTMLInputElement>(null);
  const owner = item.access === 'owner';
  const canCopy = item.access === 'owner' || item.access === 'edit';

  const finishRename = (save: boolean) => {
    const name = field.current?.value.trim() ?? '';
    setRenaming(false);
    if (save && name && name !== item.title) start(async () => void (await rename(item.id, name)));
  };
  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') finishRename(true);
    if (event.key === 'Escape') finishRename(false);
  };
  const stepIn = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (renaming || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    event.preventDefault();
    stepInto(event.currentTarget, () => router.push(`/s/${item.id}`));
  };
  const act = (action: () => Promise<unknown>) => {
    setMenu(false);
    start(async () => void (await action()));
  };

  return (
    <li className={`${styles.item} ${styles.rise}`} style={{ '--i': index } as React.CSSProperties} data-pinned={item.pinned || undefined}>
      {/* Named by what it shows: its name, then who it is for and when it changed. */}
      <Link href={`/s/${item.id}`} className={styles.card} tabIndex={renaming ? -1 : undefined} onClick={stepIn}>
        {item.preview ? (
          <Miniature preview={item.preview} />
        ) : (
          <span className={styles.blank} aria-hidden="true">
            Nothing here yet
          </span>
        )}
        <span className={styles.cardText}>
          <span className={styles.cardName} data-name>
            {renaming ? ' ' : item.title}
          </span>{' '}
          <span className={styles.meta}>
            {ACCESS_LABELS[item.access]} · {when}
          </span>
        </span>
      </Link>
      {renaming && (
        <input
          ref={field}
          className={styles.renameField}
          data-layer
          defaultValue={item.title}
          maxLength={120}
          aria-label="Surface name"
          autoFocus
          onFocus={(event) => event.target.select()}
          onKeyDown={onKey}
          onBlur={() => finishRename(true)}
        />
      )}
      <button
        type="button"
        className={`btn btn-icon btn-quiet ${styles.more}`}
        data-layer
        aria-label={`Options for ${item.title}`}
        aria-haspopup="menu"
        aria-expanded={menu}
        disabled={pending}
        onClick={() => setMenu((open) => !open)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 12h.01M12 12h.01M18 12h.01" />
        </svg>
      </button>
      {menu && (
        <div
          className={`panel menu ${styles.cardMenu}`}
          role="menu"
          aria-label={`Options for ${item.title}`}
          onKeyDown={(event) => event.key === 'Escape' && setMenu(false)}
          onBlur={(event) => !event.currentTarget.contains(event.relatedTarget as Node) && setMenu(false)}
        >
          {owner && (
            <button type="button" className="menu-item" role="menuitem" autoFocus onClick={() => (setMenu(false), setRenaming(true))}>
              Rename
            </button>
          )}
          <button type="button" className="menu-item" role="menuitem" autoFocus={!owner} onClick={() => act(() => setPinned(item.id, !item.pinned))}>
            {item.pinned ? 'Unpin' : 'Pin to the top'}
          </button>
          {canCopy && (
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={() =>
                act(async () => {
                  const id = await duplicate(item.id);
                  if (id) router.push(`/s/${id}?from=${item.id}`);
                })
              }
            >
              Duplicate
            </button>
          )}
          {owner ? (
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={async () => {
                setMenu(false);
                if (await confirmAction({ title: `Delete “${item.title}”?`, body: 'Its pages and boards go for everyone it is shared with. This cannot be undone.', confirm: 'Delete surface' })) act(() => removeSurface(item.id));
              }}
            >
              Delete
            </button>
          ) : (
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={async () => {
                setMenu(false);
                if (await confirmAction({ title: `Leave “${item.title}”?`, body: 'It goes from your list until someone shares it with you again.', confirm: 'Leave surface' })) act(() => leave(item.id));
              }}
            >
              Leave
            </button>
          )}
        </div>
      )}
    </li>
  );
}
