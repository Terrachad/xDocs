// What a new surface can start from: finished examples of what a surface holds, each a team's real kind of work
// written out in full, so a new surface shows what pages and boards do together, and every word can be kept or
// written over. Each template has its pages, written as plain blocks, and a board laid out in page widths around
// them. The studio portfolio's five case pages lay out their own board in the engine.

import { SAMPLE_PAGES } from './sample-pages';

/** A smooth line through the given points (Catmull-Rom), as the many points a pen stroke is kept as. */
function through(points, steps = 10) {
  const out = [];
  for (let k = 0; k < points.length - 1; k += 1) {
    const [p0, p1, p2, p3] = [points[Math.max(0, k - 1)], points[k], points[k + 1], points[Math.min(points.length - 1, k + 2)]];
    for (let t = 0; t < steps; t += 1) {
      const u = t / steps;
      const at = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u * u * u);
      out.push([Math.round(at(p0[0], p1[0], p2[0], p3[0]) * 10) / 10, Math.round(at(p0[1], p1[1], p2[1], p3[1]) * 10) / 10]);
    }
  }
  const last = points[points.length - 1];
  out.push([Math.round(last[0] * 10) / 10, Math.round(last[1] * 10) / 10]);
  return out;
}

/** Where a sticker sits on a sticky's lower right corner, clear of its words: `nudge` steps a second one along. */
const corner = (note, W, nudge = 0) => [note.x + note.size - W * (0.13 + nudge * 0.09), note.y + note.size - W * (0.13 - nudge * 0.03)];

/** A loop drawn by hand around a spot: a little more than once round, wider than it is tall, never quite even. */
function loop(cx, cy, rx, ry) {
  const points = [];
  for (let k = 0; k <= 13; k += 1) {
    const a = -Math.PI * 0.62 + (k / 12) * Math.PI * 2.08;
    const wobble = 1 + 0.05 * Math.sin(k * 2.3);
    points.push([cx + Math.cos(a) * rx * wobble, cy + Math.sin(a) * ry * wobble]);
  }
  return through(points, 4);
}

/**
 * Blocks as written here, one key each: `h` (or `h2`, `h3`), `p`, `bullet`, `number`, `todo` (with
 * `done`), `quote`, `callout`, `divider`, `table` ({ header, rows }), and `list` and `rows` from the sample.
 */
export const TEMPLATES = {
  sprint: {
    title: 'Design sprint',
    intro: 'A week on one surface: the brief on a page, the map, the vote, the prototype and the test on the board.',
    pages: [
      {
        slug: 'brief',
        title: 'Sprint: the first ten minutes',
        meta: 'Week of 9 June',
        blocks: [
          { callout: 'One week, one question: can a new team set up its first project in ten minutes?' },
          { h: 'The team' },
          { table: { header: true, rows: [['Role', 'Who'], ['Decider', 'Ines'], ['Design', 'Theo'], ['Engineering', 'Lea'], ['Research', 'Marco']] } },
          { h: 'The week' },
          { table: { header: true, rows: [['Day', 'What we do'], ['Monday', 'Map the first ten minutes, pick a target'], ['Tuesday', 'Sketch answers, each on our own'], ['Wednesday', 'Vote, then storyboard the winner'], ['Thursday', 'Build a prototype that feels real'], ['Friday', 'Test it with five new teams']] } },
          { h: 'The map' },
          { p: 'From hearing of us to sharing a first board. The target is the first board: most teams stall before they have one.' },
          { h: 'Friday' },
          { todo: 'Book five teams for Friday', done: true },
          { todo: 'Write the interview script' },
          { todo: 'Prototype ready on Thursday' },
        ],
      },
    ],
    board: ({ W, G, top, card, sticky, section, shape, text, sticker, tape, pen, link, board, pageBoard, pageNote }) => {
      const x0 = G + W + G * 3;
      // Monday: the map, from hearing of it to sharing a board, the target circled.
      const steps = [
        ['hear', 'Hears of it', 'sky'],
        ['sign', 'Signs up', 'sky'],
        ['first', 'First board', 'coral'],
        ['invite', 'Invites the team', 'sky'],
        ['share', 'Shares a link', 'sky'],
      ];
      const stepW = W * 0.46;
      const stepH = W * 0.3;
      const stepY = top + W * 0.3;
      const stepX = (k) => x0 + W * 0.16 + k * W * 0.68;
      const map = steps.map(([id, words, colour], k) => shape(id, stepX(k), stepY, stepW, stepH, 'rounded', words, colour));
      const target = map[2];
      // Tuesday and Wednesday: three answers, voted on, the winner taped up.
      const y1 = top + W * 1.2;
      const ideas = [
        ['fills', 'A first board that fills itself in'],
        ['invite-first', 'Invite from the very first screen'],
        ['kind', 'Start from your kind of work'],
      ].map(([id, words], k) => sticky(id, x0 + W * 0.16 + k * W * 0.42, y1 + W * 0.22, words, 'lemon', 0.85));
      const [winner, , third] = ideas;
      const s = W * 0.34;
      // Thursday: the prototype, a board of its own; Friday: the test.
      const prototype = board('prototype', x0 + W * 1.7, y1 + W * 0.04, W * 1.02, W * 0.62, 'Prototype', (inside) => {
        const screens = [
          ['pick', 'Pick your kind of work'],
          ['filled', 'Your first board, filled in'],
          ['team', 'Invite your team'],
        ].map(([id, words], k) => inside.shape(`screen-${id}`, W * 0.2 + k * W * 0.58, W * 0.3, W * 0.42, W * 0.74, 'rounded', words, 'sand'));
        return [
          inside.text('screens', W * 0.2, W * 0.12, 'Three screens, clickable', 's'),
          ...screens,
          inside.link('screens-1', screens[0], screens[1], { style: 'elbow' }),
          inside.link('screens-2', screens[1], screens[2], { style: 'elbow' }),
          inside.sticker('ship', 'rocket', W * 1.66, W * 0.2, 12, 1.1),
        ];
      });
      const test = shape('test', x0 + W * 2.9, y1, W * 0.6, W * 0.6, 'diamond', 'Five teams on Friday', 'mint');
      // The map again, in small, between the brief's paragraphs, and a note beside Friday's list.
      pageBoard('brief', 7, 'map-sketch', 'Map sketch', (inside) => {
        const marks = ['Hears of it', 'Signs up', 'First board', 'Shares'].map((words, k) =>
          inside.shape(`sketch-${k + 1}`, W * 0.12 + k * W * 0.47, W * 0.42, W * 0.32, W * 0.24, 'rounded', words, k === 2 ? 'coral' : 'sky'),
        );
        const stall = inside.sticky('sketch-stall', W * 1.2, W * 0.86, 'Most teams stall here', 'coral', 0.75);
        return [
          inside.text('sketch-title', W * 0.12, W * 0.16, 'From hearing of us to a shared board', 's'),
          ...marks,
          ...marks.slice(1).map((mark, k) => inside.link(`sketch-${k + 1}-${k + 2}`, marks[k], mark)),
          inside.sticker('sketch-target', 'star', W * 1.31, W * 0.29, 10),
          stall,
          inside.link('sketch-stall-target', stall, marks[2]),
        ];
      });
      pageNote('brief', 9, 'phones', 'Ask about phones too', 'lemon', W * 0.46, -W * 0.03);
      return {
        cards: [card(0)],
        items: [
          section('map', x0, top, W * 3.5, W * 0.86, 'Map', 'sky'),
          ...map,
          ...map.slice(1).map((step, k) => link(`map-${k + 1}`, map[k], step)),
          pen('target-loop', loop(target.x + stepW / 2, target.y + stepH / 2, stepW * 0.54, stepH * 1.16), 'coral'),
          sticker('target-star', 'star', target.x + stepW - W * 0.06, target.y - W * 0.16, 10),
          section('vote', x0, y1, W * 1.5, W * 0.72, 'Sketch and vote', 'lemon'),
          ...ideas,
          tape('winner-tape', [winner.x - W * 0.05, winner.y + W * 0.03], [winner.x + W * 0.13, winner.y - W * 0.03], 'sky'),
          sticker('vote-1', 'plus', winner.x + s - W * 0.11, winner.y + s - W * 0.12, -6, 0.8),
          sticker('vote-2', 'plus', winner.x + s - W * 0.2, winner.y + s - W * 0.09, 7, 0.8),
          sticker('vote-3', 'plus', third.x + s - W * 0.11, third.y + s - W * 0.12, 5, 0.8),
          prototype,
          test,
          link('prototype-test', prototype, test, { style: 'elbow' }),
          sticker('test-eyes', 'eyes', test.x + W * 0.44, test.y - W * 0.04, -6, 0.9),
          text('question', x0 + W * 2.9, y1 + W * 0.66, 'Can they do it alone?', 's'),
        ],
      };
    },
  },
  journey: {
    title: 'Customer journey',
    intro: 'A team’s first month in four stages: what they do, how it feels, and what to change.',
    pages: [
      {
        slug: 'journey',
        title: 'Journey: a team’s first month',
        meta: 'Eight interviews, May',
        blocks: [
          { h: 'What we heard' },
          { quote: 'We tried it in a call, and by Friday the whole sprint lived there.' },
          { p: 'Teams arrive through someone else’s board. The first hour decides it: teams that start from a template stay, teams that start blank drift back to email.' },
          { h: 'Moments that matter' },
          { table: { header: true, rows: [['Stage', 'Feeling', 'What we change'], ['Discover', 'Curious', 'Open on a sample board'], ['Try', 'Lost', 'Keep edits made offline'], ['Buy', 'Relieved', 'Price per team'], ['Stay', 'At home', 'Share by link, not by seat']] } },
          { h: 'Next' },
          { todo: 'A sample board on the first open' },
          { todo: 'Edits kept on the device while offline', done: true },
          { todo: 'Pricing page for teams' },
        ],
      },
    ],
    board: ({ W, G, top, card, sticky, section, shape, sticker, pen }) => {
      const x0 = G + W + G * 3;
      const colW = W * 0.8;
      const colX = (k) => x0 + k * (colW + W * 0.08);
      const stages = ['Discover', 'Try', 'Buy', 'Stay'];
      const laneX = x0 - W * 0.08;
      const laneW = colW * 4 + W * 0.08 * 3 + W * 0.16;
      const gap = W * 0.2;
      const lane = W * 0.6;
      const doingY = top + W * 0.22 + gap;
      const feelY = doingY + lane + gap;
      const ideaY = feelY + W * 0.52 + gap;
      const s = W * 0.4;
      const inColumn = (k) => colX(k) + (colW - s) / 2;
      const doing = ['Sees a board in a call', 'Opens a template', 'Brings the team over', 'Plans every sprint here'];
      const ideas = ['Open on a sample board', 'Keep edits made offline', 'Price per team', 'Share by link'];
      // How it feels, from good (high) to bad (low), at each stage.
      const levels = [0.3, 0.86, 0.46, 0.1];
      const faces = ['eyes', 'question', 'yes', 'heart'];
      const at = (k) => [colX(k) + colW / 2, feelY + W * 0.07 + levels[k] * W * 0.38];
      const curve = [[colX(0) + W * 0.04, at(0)[1] + W * 0.06], ...stages.map((_, k) => at(k)), [colX(3) + colW - W * 0.04, at(3)[1] - W * 0.02]];
      const face = W * 0.17 * 0.9;
      return {
        cards: [card(0)],
        items: [
          ...stages.map((words, k) => shape(`stage-${k + 1}`, colX(k), top, colW, W * 0.22, 'slant', words, 'sand')),
          section('doing', laneX, doingY, laneW, lane, 'Doing', 'sky'),
          ...doing.map((words, k) => sticky(`doing-${k + 1}`, inColumn(k), doingY + W * 0.1, words, 'sky')),
          section('feeling', laneX, feelY, laneW, W * 0.52, 'Feeling', 'lilac'),
          pen('feeling-line', through(curve, 12), 'lilac'),
          ...faces.map((kind, k) => sticker(`feeling-${k + 1}`, kind, at(k)[0] - face / 2, at(k)[1] - face / 2, [-6, 8, -4, 6][k], 0.9)),
          section('ideas', laneX, ideaY, laneW, lane, 'Ideas', 'mint'),
          ...ideas.map((words, k) => sticky(`idea-${k + 1}`, inColumn(k), ideaY + W * 0.1, words, 'mint')),
          sticker('idea-bulb', 'idea', inColumn(0) + s - W * 0.1, ideaY + W * 0.03, 8, 0.9),
        ],
      };
    },
  },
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
    board: ({ W, G, top, card, sticky, section, sticker }) => {
      const x = G + W + G * 3;
      const later = [
        sticky('later-1', x + G, top + G * 2.2, 'Dark mode for the editor', 'lemon'),
        sticky('later-2', x + G * 1.6 + W * 0.4, top + G * 2.2, 'Move standup to 9:30?', 'lemon'),
        sticky('later-3', x + G, top + G * 3.2 + W * 0.4, 'Team offsite in spring', 'lemon'),
      ];
      return {
        cards: [card(0)],
        items: [
          section('parking', x, top, W * 1.2, W * 1.05, 'Parking lot', 'lemon'),
          ...later,
          sticker('later-idea', 'idea', ...corner(later[0], W), 8, 0.85),
          sticker('later-ask', 'question', ...corner(later[1], W), -6, 0.85),
          sticker('later-vote', 'plus', ...corner(later[2], W), 5, 0.8),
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
    board: ({ W, G, top, card, sticky, shape, text, sticker, pen, link }) => {
      // A roadmap beside the page: six weeks from 2 March, the milestones on a line across the top, the work as
      // bars under it, each joined to what waits on it, today marked, and what is still open in the corner left.
      const x0 = G + W + G * 3;
      const week = W * 0.6;
      const at = (t) => x0 + t * week;
      const lineY = top + W * 0.22;
      const mark = W * 0.16;
      const milestones = [
        ['agreed', 'Design agreed', '6 March', 0.57, 'sky'],
        ['first', 'First version', '27 March', 3.57, 'mint'],
        ['launch', 'Launch', '10 April', 5.57, 'coral'],
      ];
      const markers = milestones.map(([id, , , t, colour]) => shape(`m-${id}`, at(t) - mark / 2, lineY - mark / 2, mark, mark, 'diamond', '', colour));
      const barH = W * 0.24;
      const row = (k) => top + W * 0.66 + k * W * 0.34;
      const bars = [
        ['design', 'Design', 0, 0.57, 'sky'],
        ['words', 'Words for every page', 0.95, 2.7, 'lemon'],
        ['build', 'Build the new pages', 0.95, 3.57, 'mint'],
        ['test', 'Test with sales', 3.9, 4.6, 'coral'],
        ['polish', 'Polish and launch', 4.9, 5.57, 'tangerine'],
      ].map(([id, words, from, to, colour], k) => shape(`bar-${id}`, at(from), row(k), (to - from) * week, barH, 'rounded', words, colour));
      const [design, , build, test, polish] = bars;
      const today = at(2.2);
      const risk = sticky('risk', x0 + W * 0.06, row(3) - W * 0.04, 'Pricing words wait on the new plans', 'coral');
      const question = sticky('logos', x0 + W * 0.62, row(3) - W * 0.04, 'Keep the customer logos?', 'sky');
      return {
        cards: [card(0)],
        items: [
          ...markers,
          link('agreed-first', markers[0], markers[1], { heads: 'none' }),
          link('first-launch', markers[1], markers[2], { heads: 'none' }),
          ...milestones.flatMap(([id, name, date, t]) => [
            text(`name-${id}`, at(t) - W * 0.06, lineY - W * 0.24, name, 's'),
            text(`date-${id}`, at(t) - W * 0.06, lineY + W * 0.11, date, 's'),
          ]),
          sticker('launch-rocket', 'rocket', at(5.57) + W * 0.12, lineY - W * 0.1, 12, 0.85),
          pen('today', [[today, lineY + W * 0.3], [today, row(4) + barH]], 'coral'),
          text('today-label', today - W * 0.085, lineY + W * 0.11, 'Today', 's'),
          ...bars,
          link('design-build', design, build, { style: 'elbow' }),
          link('build-test', build, test, { style: 'elbow' }),
          link('test-polish', test, polish, { style: 'elbow' }),
          risk,
          question,
          sticker('logos-ask', 'question', question.x + question.size - W * 0.13, question.y + question.size - W * 0.13, -6, 0.85),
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
    board: ({ W, G, top, card, sticky, section, sticker }) => {
      const width = W * 0.9;
      const height = W * 1.5;
      const x0 = G + W + G * 3;
      const columns = [
        ['well', 'Went well', 'mint', ['Release went out on the day we said', 'Support and design paired on the empty states']],
        ['change', 'To change', 'coral', ['Flaky tests cost us a day', 'Release notes written at the last minute']],
        ['try', 'To try', 'sky', ['Pair on the flaky tests', 'Show support each release first']],
      ];
      // The votes: who agreed with what, and the feeling about it.
      const marks = { 'well-1': [['party', 0]], 'well-2': [['heart', 0]], 'change-1': [['plus', 0], ['plus', 1], ['fire', 2]], 'try-1': [['plus', 0], ['plus', 1]], 'try-2': [['idea', 0]] };
      return {
        cards: [card(0)],
        items: columns.flatMap(([id, label, colour, notes], k) => {
          const x = x0 + k * (width + G);
          const placed = notes.map((text, n) => sticky(`${id}-${n + 1}`, x + G, top + G * 2.2 + n * (W * 0.4 + G), text, colour));
          return [
            section(id, x, top, width, height, label, colour),
            ...placed,
            ...placed.flatMap((note, n) =>
              (marks[`${id}-${n + 1}`] || []).map(([kind, nudge], m) => sticker(`${id}-${n + 1}-${m + 1}`, kind, ...corner(note, W, nudge), [6, -5, 9][m], 0.8)),
            ),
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
    board: ({ W, G, top, card, sticky, section, sticker, link }) => {
      const x0 = G + (W + G) * 2 + G * 2;
      const width = W * 0.9;
      // Tall enough for the day's three notes.
      const height = W * 1.9;
      const stages = [
        ['before', 'Before', 'sky', ['Freeze the release on Monday', 'Brief support on Tuesday']],
        ['day', 'Launch day', 'lemon', ['Publish at 9:00', 'Post at 9:15', 'Watch support until 18:00']],
        ['after', 'After', 'mint', ['Read every reply on Friday', 'Write up what we learned']],
      ];
      const marks = { 'before-1': 'check', 'before-2': 'check', 'day-1': 'rocket', 'day-3': 'eyes', 'after-2': 'idea' };
      return {
        cards: [card(0), card(1)],
        items: [
          ...stages.flatMap(([id, label, colour, notes], k) => {
          const x = x0 + k * (width + G);
          const placed = notes.map((text, n) => sticky(`${id}-${n + 1}`, x + G, top + G * 2.2 + n * (W * 0.4 + G * 0.6), text, colour));
          return [
            section(id, x, top, width, height, label, colour),
            ...placed,
            ...placed.flatMap((note, n) => (marks[`${id}-${n + 1}`] ? [sticker(`${id}-${n + 1}-mark`, marks[`${id}-${n + 1}`], ...corner(note, W), n % 2 ? -7 : 8, 0.85)] : [])),
            ];
          }),
          // The run of the day, from what is ready into the launch and on to what comes after.
          link('ready-publish', { id: 's-before-2' }, { id: 's-day-1' }, { style: 'elbow' }),
          link('watch-read', { id: 's-day-3' }, { id: 's-after-1' }, { style: 'elbow' }),
        ],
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
    board: ({ W, G, top, card, sticky, shape, sticker, tape, link }) => {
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
      const question = shape('question', cx + s / 2 - W * 0.34, cy + s / 2 - W * 0.19, W * 0.68, W * 0.38, 'ellipse', 'First ten minutes', 'lilac');
      const ideas = ring.map(([id, text, colour, dx, dy]) => sticky(id, cx + dx * s * 1.3, cy + dy * s * 1.25, text, colour));
      const [guided, invite, kind] = ideas;
      return {
        cards: [card(0)],
        items: [
          question,
          ...ideas,
          ...ideas.map((idea) => link(`q-${idea.id.slice(2)}`, question, idea, { style: 'curve' })),
          tape('guided-tape', [guided.x - W * 0.05, guided.y + W * 0.04], [guided.x + W * 0.13, guided.y - W * 0.02], 'sky'),
          sticker('guided-1', 'plus', ...corner(guided, W), 6, 0.8),
          sticker('guided-2', 'plus', ...corner(guided, W, 1), -5, 0.8),
          sticker('guided-3', 'star', ...corner(guided, W, 2), 9, 0.8),
          sticker('invite-1', 'plus', ...corner(invite, W), -6, 0.8),
          sticker('kind-1', 'heart', ...corner(kind, W), 7, 0.8),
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
    board: ({ W, G, top, card, sticky, section, sticker }) => {
      const x0 = G + W + G * 3;
      const width = W * 0.9;
      const height = W * 1.5;
      const marks = { 'pointing-1': 'eyes', 'phone-1': 'wow', 'versions-1': 'question', 'versions-2': 'fire' };
      const themes = [
        ['pointing', 'Pointing at a part', 'sky', ['“Which part?” every time', 'Screenshots with arrows']],
        ['phone', 'Reviewing on the phone', 'mint', ['Reads it, can’t move it', 'Saves it for the laptop']],
        ['versions', 'Old versions', 'coral', ['Comments on a page that changed', 'Two copies, both “final”']],
      ];
      return {
        cards: [card(0)],
        items: themes.flatMap(([id, label, colour, notes], k) => {
          const x = x0 + k * (width + G);
          const placed = notes.map((text, n) => sticky(`${id}-${n + 1}`, x + G, top + G * 2.2 + n * (W * 0.4 + G), text, colour));
          return [
            section(id, x, top, width, height, label, colour),
            ...placed,
            ...placed.flatMap((note, n) => (marks[`${id}-${n + 1}`] ? [sticker(`${id}-${n + 1}-mark`, marks[`${id}-${n + 1}`], ...corner(note, W), n % 2 ? -7 : 8, 0.85)] : [])),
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
    board: ({ W, G, top, card, sticky, section, sticker }) => {
      const x0 = G + W + G * 3;
      const width = W * 0.9;
      const height = W * 1.5;
      const marks = { 'alfama-2': 'heart', 'belem-2': 'star', 'food-2': 'fire' };
      const areas = [
        ['alfama', 'Alfama', 'coral', ['Miradouro de Santa Luzia', 'Fado on Thursday night']],
        ['belem', 'Belém', 'sky', ['The tower before 10:00', 'Pastéis at the old bakery']],
        ['food', 'To eat', 'lemon', ['Market hall on Sunday', 'Grilled sardines in Graça']],
      ];
      return {
        cards: [card(0)],
        items: areas.flatMap(([id, label, colour, notes], k) => {
          const x = x0 + k * (width + G);
          const placed = notes.map((text, n) => sticky(`${id}-${n + 1}`, x + G, top + G * 2.2 + n * (W * 0.4 + G), text, colour));
          return [
            section(id, x, top, width, height, label, colour),
            ...placed,
            ...placed.flatMap((note, n) => (marks[`${id}-${n + 1}`] ? [sticker(`${id}-${n + 1}-mark`, marks[`${id}-${n + 1}`], ...corner(note, W), n % 2 ? -7 : 8, 0.85)] : [])),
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
