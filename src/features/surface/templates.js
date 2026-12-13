// What a new surface can start from: finished examples of what a surface holds, each a team's real kind of work
// written out in full, so a new surface shows what pages and boards do together, and every word can be kept or
// written over. Each template has its pages, written as plain blocks, and a board laid out in page widths around
// them. The studio portfolio's five case pages lay out their own board in the engine.

import { SAMPLE_PAGES } from './sample-pages';

/**
 * Blocks as written here, one key each: `h` (or `h2`, `h3`), `p`, `bullet`, `number`, `todo` (with
 * `done`), `quote`, `callout`, `divider`, `table` ({ header, rows }), and `list` and `rows` from the sample.
 */
export const TEMPLATES = {
  notes: {
    title: 'Team meeting',
    intro: 'One page for the meeting, a board beside it for what does not fit today.',
    pages: [
      {
        slug: 'notes',
        title: 'Weekly product sync',
        meta: 'Tuesday, 10:00',
        blocks: [
          { h: 'Agenda' },
          { number: 'Release 2.4: what is left before Thursday' },
          { number: 'Support: the three oldest tickets' },
          { number: 'Hiring: second interviews next week' },
          { h: 'Notes' },
          { p: 'The release is on track. Search indexing is the last open piece, and Lea expects it merged by Wednesday.' },
          { p: 'Two of the three oldest tickets are the same export bug. The fix is in review.' },
          { h: 'Decisions' },
          { bullet: 'Release 2.4 goes out on Thursday, not Friday.' },
          { bullet: 'The export fix ships with the release, not as a patch.' },
          { h: 'Actions' },
          { todo: 'Lea merges search indexing by Wednesday' },
          { todo: 'Marco answers both export tickets once the release is out' },
          { todo: 'Sam sends interview slots to both candidates', done: true },
        ],
      },
    ],
    board: ({ W, G, top, card, sticky, section }) => {
      const x = G + W + G * 3;
      return {
        cards: [card(0)],
        items: [
          section('parking', x, top, W * 1.2, W * 1.05, 'Parking lot', 'lemon'),
          sticky('later-1', x + G, top + G * 2.2, 'Dark mode for the editor', 'lemon'),
          sticky('later-2', x + G * 1.6 + W * 0.4, top + G * 2.2, 'Move standup to 9:30?', 'lemon'),
          sticky('later-3', x + G, top + G * 3.2 + W * 0.4, 'Team offsite in spring', 'lemon'),
        ],
      };
    },
  },
  plan: {
    title: 'Project plan',
    intro: 'The plan on a page, the path on the board.',
    pages: [
      {
        slug: 'plan',
        title: 'Website redesign',
        meta: 'March to April',
        blocks: [
          { h: 'Goal' },
          { p: 'Visitors find pricing and book a demo on their own, on any screen.' },
          { h: 'Scope' },
          { table: { header: true, rows: [['In', 'Out'], ['Home, pricing and demo pages', 'Blog and help centre'], ['Navigation and footer', 'The account area'], ['Words for every new page', 'Translations']] } },
          { h: 'Milestones' },
          { table: { header: true, rows: [['Milestone', 'Date', 'Owner'], ['Design agreed', '6 March', 'Ines'], ['First version in use', '27 March', 'Theo'], ['Launch', '10 April', 'Ines']] } },
          { h: 'Risks' },
          { bullet: 'Pricing words wait on the new plans: they are decided by 28 February.' },
          { bullet: 'The demo form writes to the sales system: test it with sales a week before launch.' },
          { h: 'Open questions' },
          { todo: 'Do we keep the customer logos on the home page?' },
          { todo: 'Who writes the questions on the pricing page?' },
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
    intro: 'Everyone adds stickies at once, then the page says what you will do.',
    pages: [
      {
        slug: 'actions',
        title: 'Sprint 14: what we will do',
        meta: '',
        blocks: [
          { h: 'Actions' },
          { todo: 'Pair on the flaky tests until they pass three days running' },
          { todo: 'Write the release notes during the sprint, not after it' },
          { todo: 'Show each release to support the day before' },
          { h: 'Notes' },
          { p: 'The release went out on the day we promised. The flaky tests cost us most of a day; fixing them comes first.' },
        ],
      },
    ],
    board: ({ W, G, top, card, sticky, section }) => {
      const width = W * 0.9;
      const height = W * 1.5;
      const x0 = G + W + G * 3;
      const columns = [
        ['well', 'Went well', 'mint', ['Release went out on the day we said', 'Support and design paired on the empty states']],
        ['change', 'To change', 'coral', ['Flaky tests cost us a day', 'Release notes written at the last minute']],
        ['try', 'To try', 'sky', ['Pair on the flaky tests', 'Show support each release first']],
      ];
      return {
        cards: [card(0)],
        items: columns.flatMap(([id, label, colour, notes], k) => {
          const x = x0 + k * (width + G);
          return [
            section(id, x, top, width, height, label, colour),
            ...notes.map((text, n) => sticky(`${id}-${n + 1}`, x + G, top + G * 2.2 + n * (W * 0.4 + G), text, colour)),
          ];
        }),
      };
    },
  },
  launch: {
    title: 'Product launch',
    intro: 'The plan and the announcement on pages, the run of the day on the board.',
    pages: [
      {
        slug: 'launch-plan',
        title: 'Launch plan: offline mode',
        meta: '14 May',
        blocks: [
          { callout: 'Offline mode ships on 14 May. This page is the plan; the board beside it is the run of the day.' },
          { h: 'Who it is for' },
          { p: 'People who work on trains, on site and on the road: they keep writing when the connection drops, and nothing is lost when it comes back.' },
          { h: 'What we say' },
          { bullet: 'Keep working with no connection; everything syncs when you are back.' },
          { bullet: 'Nothing to turn on: it works on every surface, on phone and desktop.' },
          { h: 'Owners' },
          { table: { header: true, rows: [['Area', 'Owner'], ['Announcement', 'Ines'], ['Help pages', 'Theo'], ['Support', 'Marco'], ['Social posts', 'Sam']] } },
          { h: 'Checklist' },
          { todo: 'Help pages written and reviewed', done: true },
          { todo: 'Support has tried it for a week', done: true },
          { todo: 'Announcement approved' },
          { todo: 'Social posts scheduled' },
        ],
      },
      {
        slug: 'announcement',
        title: 'Announcement',
        meta: 'Draft',
        blocks: [
          { h: 'Work anywhere, even offline' },
          { p: 'Starting today, your surfaces keep working when the connection drops. Write on a page, move things on a board, add comments: it all stays on your device and syncs the moment you are back online.' },
          { p: 'There is nothing to set up. Open a surface on the train, in a basement, on a building site, and carry on.' },
          { quote: 'We plan site visits with no signal at all. Now the notes are there when we get back to the van.' },
        ],
      },
    ],
    board: ({ W, G, top, card, sticky, section }) => {
      const x0 = G + (W + G) * 2 + G * 2;
      const width = W * 0.9;
      // Tall enough for the day's three notes.
      const height = W * 1.9;
      const stages = [
        ['before', 'Before', 'sky', ['Freeze the release on Monday', 'Brief support on Tuesday']],
        ['day', 'Launch day', 'lemon', ['Publish at 9:00', 'Post at 9:15', 'Watch support until 18:00']],
        ['after', 'After', 'mint', ['Read every reply on Friday', 'Write up what we learned']],
      ];
      return {
        cards: [card(0), card(1)],
        items: stages.flatMap(([id, label, colour, notes], k) => {
          const x = x0 + k * (width + G);
          return [
            section(id, x, top, width, height, label, colour),
            ...notes.map((text, n) => sticky(`${id}-${n + 1}`, x + G, top + G * 2.2 + n * (W * 0.4 + G * 0.6), text, colour)),
          ];
        }),
      };
    },
  },
  brainstorm: {
    title: 'Brainstorm',
    intro: 'One question in the middle, ideas around it, the shortlist on a page.',
    pages: [
      {
        slug: 'shortlist',
        title: 'Faster first ten minutes',
        meta: '',
        blocks: [
          { h: 'The question' },
          { p: 'How might we help a new team set up its first project in under ten minutes?' },
          { h: 'Shortlist' },
          { number: 'A guided first board that fills in as you go' },
          { number: 'Invite teammates from the very first screen' },
          { number: 'Start from the team’s kind of work, not a blank page' },
          { h: 'Next' },
          { todo: 'Sketch the guided first board' },
          { todo: 'Ask five new teams where they got stuck' },
        ],
      },
    ],
    board: ({ W, G, top, card, sticky, link }) => {
      const s = W * 0.4;
      const cx = G + W + G * 4 + s * 1.6;
      const cy = top + W * 0.7;
      const ring = [
        ['guided', 'A guided first board', 'mint', -1.4, -1.1],
        ['invite', 'Invite from the first screen', 'sky', 0, -1.4],
        ['kind', 'Start from the kind of work', 'lilac', 1.4, -1.1],
        ['import', 'Import a spreadsheet', 'lemon', 1.4, 1.1],
        ['clear', 'Sample content cleared in one go', 'tangerine', 0, 1.4],
        ['ticks', 'A checklist that ticks itself', 'coral', -1.4, 1.1],
      ];
      return {
        cards: [card(0)],
        items: [
          sticky('question', cx, cy, 'First ten minutes', 'ink'),
          ...ring.map(([id, text, colour, dx, dy]) => sticky(id, cx + dx * s * 1.3, cy + dy * s * 1.25, text, colour)),
          ...ring.map(([id]) => link(`q-${id}`, 'question', id)),
        ],
      };
    },
  },
  research: {
    title: 'User research',
    intro: 'Quotes grouped on the board, what they mean on a page.',
    pages: [
      {
        slug: 'findings',
        title: 'Interviews: how teams share',
        meta: 'Eight interviews',
        blocks: [
          { h: 'What we asked' },
          { p: 'How do you share work in progress, and where does it go wrong?' },
          { h: 'What we heard' },
          { quote: 'I send a link, then three messages explaining which part to look at.' },
          { quote: 'On my phone I can read it, but I can’t really move anything.' },
          { quote: 'Half the comments are about a version that no longer exists.' },
          { h: 'What it means' },
          { p: 'People want to point at a part, not send the whole thing; the phone is where they review; comments need to follow the work as it changes.' },
          { h: 'Next' },
          { todo: 'Links that open at a page or a board inside it' },
          { todo: 'A review pass designed for the phone first' },
        ],
      },
    ],
    board: ({ W, G, top, card, sticky, section }) => {
      const x0 = G + W + G * 3;
      const width = W * 0.9;
      const height = W * 1.5;
      const themes = [
        ['pointing', 'Pointing at a part', 'sky', ['“Which part?” every time', 'Screenshots with arrows']],
        ['phone', 'Reviewing on the phone', 'mint', ['Reads it, can’t move it', 'Saves it for the laptop']],
        ['versions', 'Old versions', 'coral', ['Comments on a page that changed', 'Two copies, both “final”']],
      ];
      return {
        cards: [card(0)],
        items: themes.flatMap(([id, label, colour, notes], k) => {
          const x = x0 + k * (width + G);
          return [
            section(id, x, top, width, height, label, colour),
            ...notes.map((text, n) => sticky(`${id}-${n + 1}`, x + G, top + G * 2.2 + n * (W * 0.4 + G), text, colour)),
          ];
        }),
      };
    },
  },
  trip: {
    title: 'Trip plan',
    intro: 'The days on a page, the places on the board.',
    pages: [
      {
        slug: 'days',
        title: 'Lisbon, four days',
        meta: '12 to 15 June',
        blocks: [
          { h: 'Days' },
          { table: { header: true, rows: [['Day', 'Plan'], ['Thursday', 'Arrive, Alfama on foot, dinner in Graça'], ['Friday', 'Belém in the morning, LX Factory after'], ['Saturday', 'Day trip to Sintra'], ['Sunday', 'Market, then the airport at 16:00']] } },
          { h: 'Booked' },
          { todo: 'Flights', done: true },
          { todo: 'Flat in Alfama', done: true },
          { todo: 'Sintra train tickets' },
          { h: 'Packing' },
          { bullet: 'Shoes for hills' },
          { bullet: 'A light jacket for the evenings' },
        ],
      },
    ],
    board: ({ W, G, top, card, sticky, section }) => {
      const x0 = G + W + G * 3;
      const width = W * 0.9;
      const height = W * 1.5;
      const areas = [
        ['alfama', 'Alfama', 'coral', ['Miradouro de Santa Luzia', 'Fado on Thursday night']],
        ['belem', 'Belém', 'sky', ['The tower before 10:00', 'Pastéis at the old bakery']],
        ['food', 'To eat', 'lemon', ['Market hall on Sunday', 'Grilled sardines in Graça']],
      ];
      return {
        cards: [card(0)],
        items: areas.flatMap(([id, label, colour, notes], k) => {
          const x = x0 + k * (width + G);
          return [
            section(id, x, top, width, height, label, colour),
            ...notes.map((text, n) => sticky(`${id}-${n + 1}`, x + G, top + G * 2.2 + n * (W * 0.4 + G), text, colour)),
          ];
        }),
      };
    },
  },
  sample: {
    title: 'Studio portfolio',
    intro: 'Five case studies on one board, grouped and linked. Open any page, then pinch it small to come back.',
    pages: SAMPLE_PAGES,
  },
};

export const TEMPLATE_IDS = Object.keys(TEMPLATES);
