// What a new surface can start from. Each template has its pages, written as plain blocks, and a board
// laid out in page widths around them. The sample of five case pages lays out its own board in the engine.

import { SAMPLE_PAGES } from './sample-pages';

/**
 * Blocks as written here, one key each: `h` (or `h2`, `h3`), `p`, `bullet`, `number`, `todo` (with
 * `done`), `quote`, `callout`, `divider`, `table` ({ header, rows }), and `list` and `rows` from the sample.
 */
export const TEMPLATES = {
  sample: {
    title: 'Portfolio',
    intro: 'Five cases. Arrange them, link them, draw on the board. Open any page, then pinch it small to come back.',
    pages: SAMPLE_PAGES,
  },
  notes: {
    title: 'Meeting notes',
    intro: 'One page for the meeting, a board beside it for what does not fit today.',
    pages: [
      {
        slug: 'notes',
        title: 'Weekly sync',
        meta: '',
        blocks: [
          { h: 'Agenda' },
          { number: 'Where we are since last week' },
          { number: 'What is blocked, and who can unblock it' },
          { number: 'What we decide today' },
          { h: 'Notes' },
          { p: '' },
          { h: 'Decisions' },
          { bullet: 'What we agreed, in a line' },
          { h: 'Actions' },
          { todo: 'Who does what, by when' },
        ],
      },
    ],
    board: ({ W, G, top, card, sticky, section }) => {
      const x = G + W + G * 3;
      return {
        cards: [card(0)],
        items: [
          section('parking', x, top, W * 1.2, W * 1.05, 'Parking lot', 'lemon'),
          sticky('later-1', x + G, top + G * 2.2, 'Came up, not for today', 'lemon'),
          sticky('later-2', x + G * 1.6 + W * 0.4, top + G * 2.2, 'Next time', 'lemon'),
        ],
      };
    },
  },
  plan: {
    title: 'Project plan',
    intro: 'The plan on a page, the path on the board. Rename the steps, link more of them, open the page to fill it in.',
    pages: [
      {
        slug: 'plan',
        title: 'Project plan',
        meta: '',
        blocks: [
          { h: 'Goal' },
          { p: 'What changes for people when this is done, in one sentence.' },
          { h: 'Scope' },
          { table: { header: true, rows: [['In', 'Out'], ['', ''], ['', '']] } },
          { h: 'Milestones' },
          { table: { header: true, rows: [['Milestone', 'Date', 'Owner'], ['Design agreed', '', ''], ['First version in use', '', ''], ['Launch', '', '']] } },
          { h: 'Risks' },
          { bullet: 'What could go wrong, and what we would do then' },
          { h: 'Open questions' },
          { todo: 'A question to settle, and who answers it' },
        ],
      },
    ],
    board: ({ W, G, top, card, sticky, link }) => {
      const y = top + G + W * 1.55;
      const step = W * 0.62;
      return {
        cards: [card(0)],
        items: [
          sticky('discover', G, y, 'Discover', 'sky'),
          sticky('build', G + step, y, 'Build', 'mint'),
          sticky('ship', G + step * 2, y, 'Ship', 'coral'),
          link('discover-build', 'discover', 'build'),
          link('build-ship', 'build', 'ship'),
        ],
      };
    },
  },
  retro: {
    title: 'Retrospective',
    intro: 'Everyone adds stickies at once. Group them, vote with stickers, then write what you will do on the page.',
    pages: [
      {
        slug: 'actions',
        title: 'What we will do',
        meta: '',
        blocks: [{ h: 'Actions' }, { todo: 'Who does what, by when' }, { h: 'Notes' }, { p: '' }],
      },
    ],
    board: ({ W, G, top, card, sticky, section }) => {
      const width = W * 0.9;
      const height = W * 1.2;
      const x0 = G + W + G * 3;
      const columns = [
        ['well', 'Went well', 'mint'],
        ['change', 'To change', 'coral'],
        ['try', 'To try', 'sky'],
      ];
      return {
        cards: [card(0)],
        items: columns.flatMap(([id, label, colour], k) => {
          const x = x0 + k * (width + G);
          return [section(id, x, top, width, height, label, colour), sticky(`${id}-1`, x + G, top + G * 2.2, '', colour)];
        }),
      };
    },
  },
};

export const TEMPLATE_IDS = Object.keys(TEMPLATES);
