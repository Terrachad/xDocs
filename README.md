# xDocs

Pages and boards on one surface. A surface holds pages and boards side by side. Pull back from a page and it shrinks into its card on the board; push into any card and you are back inside it. Boards open into boards of their own, and pages take mark-up and boards between their paragraphs.

Live at **[xdocs.vo.digital](https://xdocs.vo.digital)**.

## Showcase

![The Design sprint template on its board, in black and white: the brief as a page, Monday's map with its target circled by pen, three ideas voted on, the prototype as a board inside the board, and Friday's test](docs/showcase/sprint-board.png)

| | |
| --- | --- |
| ![The Customer journey template in colour: four stages, what a team does, a hand-drawn line of how it feels, and what to change](docs/showcase/journey-board.png) | ![The sprint's page: a board placed between its paragraphs, and a note stuck beside its to-dos](docs/showcase/sprint-page.png) |
| ![The prototype, opened: a board inside the board, with its own screens and connectors](docs/showcase/sprint-prototype.png) | ![The Project plan template in colour: a roadmap of milestones, work across six weeks with arrows to what waits on it, and today marked](docs/showcase/plan-board.png) |
| ![The Brainstorm template in black and white: the question in the middle, curved arrows out to the ideas, and the favourites voted for](docs/showcase/brainstorm-board.png) | ![Your surfaces as tiles, each with its board in small](docs/showcase/surfaces.png) |

<img src="docs/showcase/phone-page.png" width="280" alt="The sprint's page read on a phone, with the page tools in the dock">

Every picture is a surface made from a template on a fresh account, taken by `npm run showcase`.

## Features

**Accounts and surfaces**
- Sign up with email and password, or with GitHub and Google once their keys are set. A name is one line of at most 60 characters however it arrives (the form, a guest's join, a script), and a sign-in link only ever returns to a page of xDocs itself.
- Your account page changes your name and password, signs you out everywhere else, and deletes the account with the surfaces you own.
- The front door (`/`) is the landing page for everyone: a board in small under the word Surfaces, what a surface holds (write it, draw it, link it), the templates, and the way in. Signed in, it stays the same page, with the way to your surfaces in its top row and its opening; your surfaces themselves live at `/surfaces`, where signing in, the wordmark inside a surface and a surface's back control all lead.
- Your surfaces is a member's own place, with one big moment and then calm: the word set as large as the page allows, how many surfaces they have raised beside it, and New on its baseline, the word sized to leave it room (on a phone New floats at the bottom corner, under the thumb). New opens one sheet: a blank surface first, then the templates, each pictured by what it holds. Under the word, Find on its own, then the sort and two quiet marks for list or tiles, nothing else. As a list (the way it opens) each surface is a row on hairlines: its board small with the page's cut corner, its name in the display face, who has it and when; as tiles, its board in small cut like a page, the name and who has it beneath, two across on a phone and one across where two would leave a name no room. The choice is kept for next time, and the page opens the way it was left. Both are grouped by Pinned, Today, Yesterday, This week and Earlier by when a surface last changed (opening or pinning one does not count); opening one grows its picture to fill the screen until the surface takes over. Find one by name, sort by recent, name or newest, show yours or those shared with you, and pin the ones you use to the top. The page has no foot.
- A new surface's miniature is saved as soon as it opens, and going back home by Surfaces waits for it, so a fresh surface never shows up empty.
- Start a surface blank or from one of ten finished examples, each a real kind of work written out in full, its pages and its board made to show what the two do together: a design sprint (the brief as a page, with the team, the week and a sketch of the map on a board between its paragraphs; on the board the map drawn as shapes and arrows with its target circled by pen and starred, three ideas with their votes and the winner taped up, the prototype as a board inside the board, and Friday's test), a customer journey (four stages as arrows, what a team does and what to change as stickies, how it feels as a hand-drawn line marked with stickers, and a page of what it means), a team meeting (agenda, notes, decisions, actions, and a parking lot), a project plan for a website redesign (scope and milestone tables, risks and open questions on the page; on the board a roadmap beside the page: the milestones on a line across the top with their dates, the work as bars across six weeks with arrows to what waits on each, today marked by a line, and what is still open in the corner), a sprint retrospective (three columns of notes with the team's votes on them, the actions on a page), a product launch (the plan, the announcement and the run of the day, with elbow arrows carrying it from what is ready into the launch and on), a brainstorm (the question as an ellipse with curved arrows out to the ideas, the favourites voted for and taped up, the shortlist on a page), user research (interview quotes grouped into themes, the findings on a page), a trip plan (the days, bookings and places, the favourites marked) and a studio portfolio of five case studies grouped and linked on one board.
- Each surface on home has its options: rename, pin, duplicate (pages, words, tables and boards copied under a new name, comments left with the original, as the copy says when it opens) and delete, or leave one someone shared with you. Duplicate page copies all of a page: its words, its pen marks, its stickies and the boards between its paragraphs.
- The owner also renames a surface by typing over its title on the board; until then it reads as a prompt to name it. A name given on the list is the name inside too: the first person who can edit and opens the surface brings the board's copy of the name up to date.
- Share a surface by email with people who have an account, or by link with anyone. Each link carries a role: view, comment or edit. Someone without an account can open a link as a guest with just a name; a guest who later makes an account, or signs in to one, keeps the surfaces they joined and the comments they left. A role the owner changes or takes away reaches the person's open tab at once: it opens again with the tools the new role allows, or says the access has gone.
- The owner sees everyone with access, changes their role or removes them, and can turn a link off.
- Everyone on a surface sees the others' pointers on the board they are looking at, in each person's own colour with their name, and a row of who is here.
- A surface opens only for its owner and the people it is shared with; viewers get it read only.

**On a board**
- Sticky notes, shapes (rectangle, rounded, ellipse, diamond, triangle, slanted), text, sections, pen, highlighter, tape, stickers and images, with the hand for moving around (H, as in design tools) and an eraser (E) that lifts whole pen, highlighter and tape lines it passes over, as one step to undo, on the board and on pages.
- FigJam: a FigJam board's link, pasted or given in ⋯ (Show a FigJam board), shows that board live on the board as a card under its name, in clear space beside what is there; a double-click works inside it and a press outside hands the pointer back. Copy a FigJam board here brings its stickies, shapes, text, sections, connectors and washi tape across as this board's own, at xDocs' scale and in its colours (the nearest of the twelve, or the exact colour where none is near), as one step to undo. Copying reads the board through the app with a Figma token kept on the server; without one the board says so and the live card still works.
- Thirteen stickers drawn in xDocs' own hand (+1, yes, no, love it, star, done, question, wow, on fire, party, idea, looking, ship it), cut out with a white edge and a soft shadow; one that arrives (placed, by someone else, or brought back by undo) lands with a short pop and settles on its tilt, a fade where motion is reduced, and in black and white they show in greys.
- Pen and highlighter lines come thin or thick. Tape goes on in a straight strip from where it is pressed to where it is let go, see-through, with torn ends.
- Twelve colours, then a colour wheel for any other (in the pick bar, one Colour button that opens them just above it): hue around the ring, strength from the middle out, lightness on its own slider, or a hex value typed in; a colour of your own joins the row while it is in use. A colour chosen while the board is black and white is kept and shows once Colour is on; choosing one never changes the look (in a call the look is everyone's).
- Connectors attach to anything. Elbow lines round their corners, curved and straight lines are one press away, and an end dragged onto empty space comes loose. A head is a solid dart cut in at the back at the angle of the wordmark's x, and the line stops inside it; between things set close together the gaps at the ends and the head shrink, so a connector always shows its line, at any zoom and in a board's picture.
- Boards inside boards, shown live in their cards, to any depth. A board keeps the frame it was made with, so its picture and the view it opens on show things where they were put (a sticky put in a corner shows in that corner), and the frame grows only to take in what goes past it.
- Box selection, resize handles, alignment, front and back, copy, cut, paste, duplicate, nudge, and undo with redo. Everything on a board stands in one order, whatever its kind: a shape brought to front covers a sticky, an image can sit over a drawing, and sections stay at the back. A section moves by its rim or its name; its name stays above everything on the board, so it is in reach whatever lies over the section, and a press inside it goes to the board and to what is on it. Front and back reach everyone at once, and undo takes them back. A delete or a cut says so at the foot of the board with Undo beside it for a few seconds, and undo and redo show dimmed while there is nothing to take back or bring back. Cut takes what it copies; pages picked with other things stay where they are, since a page is deleted only from its own menu or Delete, which asks first.
- The grid switch beside zoom (Shift+G) shows the grid either only around what is moved, sized or drawn, in a field around the pointer that fades when you let go, or quietly over the whole board, where a move also lines up with the nearest mark when it comes close; marks keep a steady size on screen however far you zoom, and each browser keeps its choice. A move goes exactly where the hand puts it: it lines up with a neighbour's edge or centre, or goes back to where it started, only when it comes within a few pixels of one, so anything can be put back where it was made; Alt moves freely.
- Picked things get a fine outline in the look's own ink; shapes are solid, and stickies lift off the light board.
- Pick stickies and Write up turns them into a page under them: a bullet for each, read in rows from the top, named after the section they share and joined to it by a line. The page opens to be finished, and one undo takes it all back.
- A pick stays picked while other people change the board, and through undo and redo, until the thing itself goes.
- A right click, or a long press on a touch screen, picks a page card or anything else without opening it; the selection bar then renames, duplicates or deletes pages, and deleting a page asks first.
- Zoom with a pinch, Ctrl + scroll or the zoom control. Move around with scroll, Space + drag or the middle mouse button.
- On a touch screen a tap selects and brings up the selection bar (colour, front and back, duplicate, delete); a finger on something selected moves it and its handles resize it, a second tap writes in it, and a finger anywhere else moves the board. Two fingers pinch, and a drawing tool turns a finger into a pen.
- Undo and redo buttons on touch screens, which have no keyboard for Ctrl+Z.
- A pinch the browser cancels, or a window that loses focus mid-zoom, settles like a finished gesture, so the board is never left caught between a page and itself.
- Where the tools scroll or would run off the screen, the chosen tool's colours and stickers stand in a tray above them, every one in view.
- A board opens fitted to what is on it: the surface's name stands in the header, not across the board.
- A phone's dock, and a tablet's or a sideways phone's with zoom on the same line, is one row along the bottom, fitted to the room it has: Select and More always, then, as room allows, Sticky, Pen, Undo and Redo, Shape and Text; whatever does not fit waits behind More. More swaps the row for those tools, each with its name beside its mark, and a second tap on the tool in use (a dot under it says so) swaps the row for its colours or kinds. A choice, the way back or Esc brings the tools again; the dock never grows a second row. It steps up only while others are here, to make room for their names.
- On a phone a finger works the board the way a hand works paper on a desk: it moves whatever it lands on, picked or not, and the bare board under it moves the board; two fingers pan and pinch, and a second finger mid-drag puts the dragged thing back and pinches instead. A tap picks (a page or a board's picture opens), a tap on what is already picked writes in it, and a finger held still picks without opening anything. On a page a finger opens a board placed in it, and picks and moves the page's notes and pen marks. The resize handle is drawn larger for a fingertip and takes touches well past its edge.
- On a phone the dock keeps the tools used most in reach (on a surface's own board, New page among them) and the rest behind More. Where zoom is not on screen, ⋯ holds Show everything, the way back to the whole board after moving far away.
- On a phone, and on one held sideways, a pick's actions take the dock's place, in one row at the dock's height (where the row has no room, Write up, Duplicate and the style choices wait behind More, so Done, Colour and Delete stay in reach), so the board never moves when something is picked and nothing rises under a finger: Done (which gives the tools back), then marks for Colour, Shape, Line or Size, Write up, Duplicate, Delete and More, with their names beside them where the row has room. Each choice swaps the same row for its options, with a way back, and a choice brings the actions again. A held page offers Open, Rename, Duplicate and Delete.
- Writing on a sticky, a shape or text on a phone brings it close first, high on the screen where the keyboard can't cover it, and the board goes back to where it was when the writing ends.
- Search the board you are on, pages included.

**Pages**
- New page (N) on the surface's board places a page card in view. A new page has no name until you give it one: write its title, or select its card and press F2 (or Rename) to name it from the board.
- Under a page's title sits one line of its own, for a date, a team or a status. It is written like any text (a click or one arrow down from the title reaches it, and Enter from the title still starts the page), it syncs live, and it shows under the page's card on the board.
- The page menu counts words and reading time, copies the page's link, duplicates the page beside it, exports it as Markdown, prints it or saves it as a PDF on its own, and deletes it. Someone reading or writing in a page another person deletes goes back to the board with Restore, which brings the page back as they had it: its words, its notes and marks, and the boards between its paragraphs.
- The browser tab names where you are: the page or board, then the surface.
- Pages sync live like everything else: a page made or deleted in one place appears or goes everywhere.
- Blocks: text, headings at three levels, bulleted, numbered and to-do lists that nest five deep, quotes, code, callouts, dividers, tables and boards.
- Inline styles: bold, italic, underline, strikethrough, inline code, links and highlights in the board's colours. Select words for the format bar, or use the keys (Ctrl+B, I, U, E, K, Ctrl+Shift+X, Ctrl+Shift+H).
- The block chooser lists every kind of block in its group (text, lists, blocks, insert), each with a line on what it is. Open it with the + beside any block, with Insert in the page tools, or by typing `/`, which filters as you type; on a phone it rises as a sheet above the keyboard. What you choose goes in after that block, and one undo takes it out. Markdown works as you write: `#`, `##`, `###`, `-`, `1.`, `[]`, `>`, ```` ``` ```` and `---` at the start of a line, and `**bold**`, `*italic*`, `` `code` `` and `~~strike~~` inside one.
- Tables: Tab and Enter move between cells and grow the table at its end, columns resize by dragging the line between them, and the table menu (right click, or the button above the table) inserts and deletes rows and columns and turns the header row on and off. Two people adding rows at once both keep theirs.
- A drag that starts in a paragraph's words and goes on into other blocks picks them, whole, as words cannot be chosen across two blocks; Shift with ↑ or ↓ at a block's first or last word does the same from the keys. Typing replaces the picked blocks with a paragraph of what was typed, Delete takes them, and copy and cut carry them as Markdown.
- Every block has a handle beside its +: it picks the block, and Shift with a handle, a click on words or the arrows picks a run of them. Picked blocks are turned into another kind, duplicated, moved up or down, or deleted, from their menu or the keys (Ctrl+D, Alt+↑ and ↓, Delete), and one undo takes each step back. On a phone, Select a block in the page tools opens the same actions as a sheet.
- Enter splits a block and Backspace at its start joins or unwraps it; arrow keys move from block to block as if the page were one text. Undo and redo while writing go through the same history as the board, and a run of typing is one step.
- Pasting keeps headings, lists, tables, links and styles from other apps; plain text is read as markdown, and a pasted address over selected words links them.
- Several people can type in the same paragraph or cell at once; every word and every style survives.
- Reading mode with native scrolling and an outline of the page's headings that follows you.
- Pen, highlighter, arrows, tape, stickers and sticky notes on the page, each staying with its paragraph as the words around it change; the eraser lifts any of them, and each is picked and deleted like the rest. Words take a highlight in any of the twelve colours from the bar over them.
- Images between paragraphs: from Image in the block chooser or the page tools, pasted while writing, or dropped on the page. Each is shrunk and kept with the surface like a board's, shown at its own shape up to the width of the words, and moves, copies and deletes as a block.
- On a wide screen the page's tools stand in a column just beside the page's left edge, level with its top: the ones used most (and the one in use); ⋯ at its foot brings every page tool to the row along the bottom, which has its own way back to the column. Each browser keeps the choice; on a phone the tools are in the dock with More.
- Boards placed between paragraphs. A mouse carries one to another place on the page by its picture or its name, with a line showing where it lands. A board picked on the page shows its actions beside it: Move up and Move down (or Alt+↑ and ↓) take it past the next paragraph or the next board, Rename and Delete; undo takes each move back. On a phone a finger scrolls the page, and a tap on a board, a note or a pen mark on it picks that; a board's actions open in a sheet at the foot of the screen.

**Comments**
- Select words on a page and choose Comment, or pick the comment tool (C) on a board and click where it belongs.
- A thread holds replies; its author edits or deletes a comment, the owner deletes any, and anyone who may comment resolves or reopens it.
- Words with a comment are marked on the page without changing them, and the mark follows its words as people write around them, even into another paragraph. On a board a thread is a pin with its author's initial. A pin left on a sticky, shape, text, image, section or board inside the board stays on that spot of it as it is moved or resized, by anyone, and through undo; a pin on the bare board stays where it was put.
- The Comments panel lists every thread on the surface, newest first, resolved ones on request, and takes you to each one: it opens the page or board and shows the thread.
- People who may only comment can do exactly that: they read everything, leave and answer comments, and change nothing else. Viewers read comments.
- New comments reach everyone on the surface as they are posted.

**In a MeetSphere call**
- A call opens a board for everyone in it, once the board has opened in the frame and told the call so, with when the person's access runs out (or that the board is theirs for good): the meeting's own board, or a page or board pasted from xDocs. Whoever opens the meeting's board needs an xDocs account; everyone else in the call edits it, guests included, under their call names, and each pointer carries its person's voice bar. The meeting's own board stays with the people of the meeting. A surface opened in the call by its address or a link is theirs for the call only: their access runs out 12 hours after the board last opened for them, unless they already had access of their own, which a call never widens.
- Follow the speaker, a switch in the board's ⋯ menu in a call (off unless chosen): the view eases to what the person speaking has in view, as the call names them and holds them through pauses, and into a board inside the board when they go into one; with nothing in view from them it stays put, and a pan or zoom of one's own lets go, with a note. Each screen in a call shares the part of the board it shows, a few times a second while it moves.
- Anyone live in the call shows on the board as MeetSphere's point, the mark that means live there, where their pointer is, with their voice bar; a moment after the call stops naming them, the pointer is an ordinary one again.
- Everyone in the call sees the same board in one look. Whoever opens it first gives it their look, and the Colour switch in the call changes it for everyone; in black and white the board takes the call's tile colour.
- A press anywhere on the board brings the keys to it, so every shortcut (select all, delete, undo, the tools' letters) works inside the call's frame as it does on xDocs; until its pass arrives, the frame tells the call it is ready every few seconds, so one lost message never leaves the board opening.
- After the call, `/meeting/<code>` (linked from MeetSphere's past meetings) opens the board last shown in that meeting, or else the meeting's own board, for whoever xDocs already lets in: its owner, anyone it was shared with, anyone who was in the call while their access lasts. Anyone else hears the same thing whether the meeting had a board or not, so a code gives nothing away.
- When a meeting is deleted in MeetSphere, MeetSphere says so to xDocs directly, server to server, in a note signed with the secret the two share (`POST /api/call-board/meeting-deleted`). Everyone the meeting's calls let in, and only for that, is let out of its boards at once, open tabs included, and its link leads nowhere. The meeting's own board stays with whoever made it, and anyone let in some other way (an invite, a link they opened, a role the owner set) keeps their access.
- The board fits whatever frame the call gives it, down to a small phone: the board sits between its own header and dock, undo and redo move behind More when the frame is narrow, and the board's name leaves a frame held sideways.

**Throughout**
- Laid out for every screen: phones upright and on their side, tablets both ways, laptops and wide desktops, checked screen by screen in each.
- Deleting a surface, a page, a comment or the account asks first, in the app's own dialog; the safe answer is the default.
- When the connection to the sync server drops, a note says so. Anyone who can edit keeps a copy of the surface in their browser (IndexedDB, one per person and surface), so edits made meanwhile outlive a reload or a closed tab and go to the room on the next connection. A copy goes once its person can no longer edit the surface, and all of them go on signing out, on deleting the account, or when someone else signs in to that browser. Where a browser cannot keep one, leaving the tab before the connection is back asks first. Without a sync server, a browser whose storage is full says that it can no longer keep the surface, and leaving the tab asks first.
- A surface shows the wordmark's D while its room answers, instead of a blank screen.
- Installable on a phone's home screen, opening on its own like an app.
- Every page and board has its own address; reload or Back climbs out one level at a time.
- Black and white, xDocs' own look, by default; a Colour mark at the end of every page's top row (a circle half black and half white, the colours around it once on) and Colour in a surface's ⋯ menu turn on the light board in colour. The choice is kept only once someone makes it, and set before the first paint so no screen flashes the other look; picking a colour while in black and white turns colour on.
- One way out, always top left: Surfaces from the surface itself, Board from an open page or a board inside the board (Esc and a phone's Back do the same). Beside it the header names where you are, the surface (its owner renames it there, by typing over its name), a board inside it or a page, then Comments, Share and ⋯, which holds Rename, Search, Keyboard shortcuts and Colour on a board and the page's own actions on a page, and closes again on a press anywhere outside it, on Escape or from its own button. The header gives up words, then the wordmark, as it narrows, and on the narrowest phone Comments waits in ⋯; on a phone it steps out of the way while a page is read downwards and comes back on the way up.
- The tool row sits in the middle of the bottom line while that keeps it clear of zoom, moves to the left end when it would not, and folds into the compact dock with More when the line has no room for every tool (the comments open beside the board, say). Every control is at least 40 pixels: the header's buttons, the tools, undo and redo, and a pick's actions. No button's words ever wrap, and no bar runs to a second row. An open panel shows its button pressed, and a step that deletes is set apart in its menu by a line, never by a colour. On a phone the ⋯ menu rises as a sheet at the dock's edges.
- The comments stand beside the board on a wide screen, with the tools and zoom moved over to make room; narrower, they rise from the bottom and the tools step aside until they close. Their empty line says how to comment on the device in hand.
- Bars, buttons and menus are filled panels with a fine edge in both looks, dark on black and white with a soft shadow on the light board; Share is the one solid button.
- On a phone a page reads edge to edge, its words on the same line as the header's.
- The full keyboard set is behind the `?` button, and a unit test keeps it naming every tool's key. On a board a tool answers its letter; on a page the tools take Alt with their letter (`/` and V stay single keys), so a letter typed while the words are out of focus never adds a board or picks a block. A resize or a turn of the phone keeps your place: the board keeps what was in the middle at its size, and a page keeps the words that were at the top of the screen.

## Status

| Part | State |
| --- | --- |
| Accounts, surfaces, access checks | Done |
| Board and page engine in the app | Done |
| Live sync: every sticky, card and line is its own record, so edits merge | Done |
| Pages made and deleted on the surface | Done |
| Writing on pages, together | Done |
| Rich text: inline styles, links, lists, to-dos, quotes, code, callouts | Done |
| Tables on pages | Done |
| Miniatures, renaming and deleting surfaces | Done |
| Drawing tools on phones | Done |
| Naming pages from the board, the page menu, Markdown and print | Done |
| Templates, finding, sorting, pinning and copying surfaces | Done |
| Account page | Done |
| Comments on words and on boards, with a comment-only role | Done |
| Sharing with roles, by email or link, with guest entry | Done |
| Live cursors and who is here | Done |
| Own sync server on Cloudflare (Yjs), images kept with their surface | Done |
| Live: the app on Vercel in Frankfurt next to the database, the sync server on Cloudflare | Done |

## Stack

| Concern | Choice |
| --- | --- |
| App | Next.js 16 (App Router), React 19, TypeScript |
| Accounts | Better Auth: email and password, GitHub, Google |
| Database | Postgres through Drizzle ORM: Neon in production, a local Postgres file (PGlite) otherwise |
| Live sync | Yjs, kept in step by the app's own sync server: one Cloudflare Durable Object per surface (`sync/`); y-indexeddb for the copy kept in the browser |
| Hosting | Vercel for the app, Cloudflare Workers for the sync server, Neon for the database |
| Surface engine | Plain DOM and SVG with a camera transform, no canvas library |
| Tests | Vitest, Playwright |
| Type | Unbounded and Onest, both with Cyrillic |

## Getting started

Requires Node.js 22 or later.

```
npm install
npm run dev
```

The app opens at http://localhost:3200, with its sync server beside it on port 3210 (the same Worker the site uses, run locally by Wrangler). With no configuration at all it runs on a local database under `.data/`, a development sign-in secret and live sync on this machine, so you can make an account and open the same surface in two browsers straight away. No Cloudflare account is needed until you deploy. `npm run dev:app` starts the app alone; each browser then keeps its own copy of a surface.

To connect real services, copy `.env.example` to `.env.local` and fill in what you need. Each entry says where its value comes from and what happens while it is empty.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Neon connection string. Empty: local Postgres file. |
| `BETTER_AUTH_SECRET` | Signing secret, 32 characters or more. Required for production builds. |
| `BETTER_AUTH_URL` | The site's public address. |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | GitHub sign-in. Empty: the button is hidden. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in. Empty: the button is hidden. |
| `SYNC_URL` | The sync server's address, `wss://…`. Set by `npm run dev` on this machine. Empty: each browser keeps its own copy, and its tabs stay in step. |
| `SYNC_SECRET` | The secret the app and the sync server share, 32 characters or more. Set by `npm run dev` on this machine. |
| `CALL_BOARD_SECRET`, `CALL_BOARD_ORIGINS` | The board in MeetSphere calls: the secret both apps share, and MeetSphere's addresses. Empty: no call boards. |
| `CALL_ACCESS_SECONDS` | How long access given by a call to a surface other than the meeting's own board lasts after the board last opened for someone. Empty: 12 hours. The browser tests set it short. |
| `FIGMA_ACCESS_TOKEN` | A Figma personal access token with `file_content:read`, for copying FigJam boards onto a board. Empty: FigJam boards still show live from their links. |

With a Neon database set, create its tables once, and again after pulling new migrations:

```
npm run db:migrate
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | The app on port 3200 and its sync server on 3210 |
| `npm run dev:app` | The app alone, without live sync |
| `npm run sync:dev` | The sync server alone, on port 3210 |
| `npm run sync:deploy` | Put the sync server on Cloudflare |
| `npm run build`, `npm start` | Production build and server |
| `npm run check` | Type check (the app and the sync server), lint and unit tests |
| `npm run test:e2e` | Browser tests on their own server, database and sync server |
| `npm run test:e2e:local` | Browser tests with no sync server at all, each browser keeping its surfaces (port 3202) |
| `npm run db:generate` | New migration from the schema |
| `npm run db:migrate` | Apply migrations to `DATABASE_URL` |
| `npm run prototype` | Serve the design prototypes on port 8947 |
| `npm run prototype:check` | Run the surface checks against the prototype |
| `npm run screens` | Frame every screen at eleven sizes in both looks and report what the design rules forbid |
| `npm run showcase` | Make the README's pictures from the templates (expects the test server on port 3201) |

## Testing

- **Unit tests** (`src/**/*.test.ts`, `sync/*.test.ts`) cover the sync server's rooms (two people in step, a document that outlives its room, viewers and commenters who cannot write, names on presence vouched for by the app, ended access notes, deleted rooms, batched writes and snapshots, storage that turns a write or a snapshot down and edits too large for one stored value, no timer left running between messages, presence that lasts as long as its connection however quiet, a reconnecting tab shown again without moving, ids that cannot be taken over by someone passing on another's presence, a room that wakes from rest keeping everyone's presence and greeting the connections it kept so they send back anything not yet written out), the access notes themselves, the shared-document store (exact styles, what other screens hear, undo of typing runs and groups, dropped texts coming back, presence), sign-in rules (return paths however they are dressed up, names in any script cut to length), the signed note MeetSphere sends when a meeting is deleted, the keyboard panel against the tools it names, ids, templates, where comments sit and how they find their words again, the surface records (round trips, merges, undo, drawing order, table rows added at once, a hundred blocks written into one gap, one person's fields put over another's), styled text (slicing, styles over ranges, what new typing inherits, safe links), the local store's undo of words, pasting markup and markdown, and reading FigJam (board links and their embeds, colours brought to the nearest of xDocs' own, a board's stickies, shapes, text, sections, tape and the lines between them).
- **Touch** is tested twice: a browser test on a phone-sized screen picks, moves, resizes and deletes by touch and holds a page, and each round is also checked on a real Android phone with real finger input (adb), through the same and the pick's row, its colours, the dock's options and renaming in the header.
- **Browser tests** (`e2e/`) start the app on port 3201 with a throwaway local database and its own sync server on port 3211 (the Worker, run locally), and every outside service switched off, so a run never touches real data. Every test runs on real live sync. They cover the board's tools (the grid switch, the hand, the eraser across pen, thick pen and tape, stickers, colours from the palette and the wheel without changing the look, the ⋯ menu closing on a press outside, a FigJam link shown live and a FigJam board copied in one step, with Figma itself stood in for), a board inside a call's frame (it tells the call page it is open once it is, and whether it is the person's for good; the keys reach it once pressed, everything picked moves together, a small move stays), two people on one surface (an image placed by one shown to the other and copied with the surface, a comment on page words from someone who may only comment arriving for the owner, an access note that ends mid-session replaced without a break and without either losing sight of the other, words written on a sticky kept while someone else moves it, a sticky deleted while someone writes on it staying deleted until their Undo brings it back with their words and its connector, a note on a page kept while someone else changes the board, the line under a page title reaching someone reading it, a pick kept while someone else changes the board, bring to front putting a shape over a sticky for both and undo taking it back, to-do ticks reaching someone reading a page while another person adds a page, a page deleted under someone writing in it brought back with Restore and their words, rows and pages deleted and brought back with undo for both, an open surface nobody touches sending nothing but pings for over a minute on one connection and still shown to whoever arrives, a connection whose pings go unanswered made again with both people still seeing each other, edits made while cut off kept through a closed tab and delivered on the next open, then deleted from the browser on sign-out, a tab on older sync code turned away and asked to reload), signing up, signing in and out, a wrong password, miniatures, renaming and deleting a surface, access to someone else's surface, sharing by link and by email, joining as a guest, a guest's surfaces and comments kept when they make an account, a role lowered or taken away reaching the open tab at once, a meeting's board opened from its link after the call, view-only access, turning a link off, two tabs of one surface following each other, undo, writing with styles, markdown and the block menu, lists and to-dos, Enter, Backspace and undo while writing, pasting, tables, naming pages, the page menu and its Markdown, templates, finding, pinning, renaming and copying surfaces, the account page, comments on words and on boards with the comment and view roles, a pin following the sticky it was left on through a move, undo and a reload while a pin on the bare board stays, a board between paragraphs moved up and down the page (by a finger from its sheet on a phone too), a board's picture and opening view keeping the places things were put in it, and the phone layout, images, arrows, tape and stickers on a page, and a drag across paragraphs picking them for typing over, copy and cut, and a board carried to another place on the page by the mouse. Broader runs check what each of a surface's addresses answers to someone signed out, a stranger and a viewer (`access.spec`); every template opening whole, and a template's page exported with its tables and boards (`templates.spec`); six people on one surface, with four names and +1 in the row, each pointer shown only on the board its person is on, and a tab nobody uses sending nothing (`people.spec`); two people writing and moving the same sticky over a connection 400 ms late each way (`slow.spec`); a board of a thousand stickies, two hundred connectors and twenty boards inside it opening within five seconds, panning at frame rate, taking another tab's change within half a second and moving all at once within one (`scale.spec`); an email already taken, a short password, an over-long name and a return address off the site (`accounts.spec`); names sorted as people count, and a shared surface shown, pinned and left on its member's own list (`home.spec`); writing, the chooser, the format bar, a comment and the page menu on a phone (`phone-writing.spec`); and a meeting deleted in MeetSphere letting its people out (`call.spec`).
- **Accessibility** (`e2e/accessibility.spec.ts`) runs axe against WCAG 2.1 A and AA on the welcome and sign-in pages, the list of surfaces and the new-surface chooser, a board, the Share dialog, an open page and the account page, once each has finished moving in. One finding is set aside on purpose: a page's card on the board is named by its page's title, and axe counts every word of the miniature as its label.
- **Without a sync server** (`e2e-local/`, `npm run test:e2e:local`) the app runs on port 3202 with no sync server at all, as `npm run dev:app` does: a page, its words and a sticky stay through a reload, and undo and redo work, all kept in the browser; two tabs of one surface follow each other; and a browser whose storage is full says so.
- **Screen checks** (`npm run screens`) frame every screen at eleven sizes, from a 280 px call frame to a 1891 px desktop, in both looks, and report anything the design rules forbid: a label on two lines, an icon over its words, a bar in two rows, a cut label, words or controls laid over each other (measured where the letters are), a target under 40 px, a top row or first line off the family's lines, and red outside the board. Any finding fails the run, so it gates each release.
- **Surface checks** (`prototype/checks/`) drive the board through about 80 scripted interactions: cards, nested boards, editing, connectors, stickers and images, search, links, reduced motion and touch. They run against the prototype, or against a signed-in sample surface in the app:

```
npm run prototype:check -- --app
```

The `--app` run gives each suite a sample surface of its own, and expects the test server on port 3201 with its sync server on 3211, which `npm run test:e2e` starts for its own run.

## Project layout

```
src/
  app/                 routes: home, sign-in, /s/[id] for a surface, /join/[token] for shared links, /meeting/[code] for a call's board afterwards, the auth and room APIs
  features/
    auth/              the sign-in sheet
    home/              the list of surfaces
    surface/           the engine, its markup and styles, the records and the stores they live in, styled text
                       (rich.ts), drawing it into the page (text-dom.js), pasting (paste.js), the sample pages
  server/              auth, database, sessions, surface access, sharing, comments, images, notes for the sync server
  lib/                 rules and helpers shared by server and client, the access notes (sync-token.ts)
sync/                  the sync server: a surface's live room (room.ts) and the Cloudflare Worker around it (worker.ts)
scripts/               the development command that runs the app and the sync server together
drizzle/               SQL migrations
e2e/                   browser tests
prototype/
  seed-a/              the page-to-card move on its own
  surface/             the full surface prototype the engine came from
  checks/              the scripted surface checks
```

## How live sync works

A surface is one shared Yjs document. Its content is kept as flat records, one for each page, block, table row and column, space, item, page card and page mark, with geometry in units that are the same on every screen. The engine edits its own copy; on every finished change it sends only the records that differ, as one step of undo, and of each record only the fields this person changed are written over the record as it is now, so words written on a sticky while someone else moves it keep both the words and the move. Changes from other people wait while you are in the middle of a drag, or writing on a sticky or a note, then land together. Something someone else deleted meanwhile stays deleted, rather than coming back without its connectors when you finish: a note names who deleted it, and its Undo brings it back as you left it, with your words, its connectors and, for a board, everything on it. Someone reading a page keeps getting everything else while pages come and go elsewhere: only the new or removed pages wait until they are back on the board, and until then their records are left to whoever changed them, so nothing the reader writes takes a new page away or brings a deleted one back. If the page being read is the one deleted, the reader goes back to the board with a note naming who deleted it and Restore, which brings the page back as they had it, every word they wrote included. In the shared document each record is a map of its fields, and only the fields a change touches are written, so two people changing different fields of one thing in the very same instant (one recolours a shape while the other resizes it) both keep theirs, and undoing your recolour never takes back their resize; only the same field changed by both at once goes to one of them. Records written by older versions are read as they are and kept field by field from their next change. Block and row order is a number between the neighbours' numbers, and when one gap has been halved too often the run around it is spaced out again, so a long list written above the same paragraph keeps its order. The words on pages are different: each title, text block and table cell is a shared Yjs text with inline styles kept as attributes on its characters, so two people typing in the same paragraph merge letter by letter, a style set by one person survives the other's typing, and edits reach you while you type, with your caret and selection kept in place. On screen each block is its own editable element: what you type is read back as one edit and written to the shared text with exactly the styles it should carry, and the element is drawn again from the shared text whenever the two differ, never in the middle of composing a word on a phone keyboard. A table's rows and columns are records of their own, so adding a row never overwrites a row someone else just added, and the text for a new block or cell is made by whoever makes it, so two people's first keystrokes never each make their own. Undo is each person's own, and a run of typing is one step.

The sync server is the app's own (`sync/`): a Cloudflare Worker with one Durable Object per surface, holding the surface's room. It speaks the standard Yjs sync and presence protocol, so the browser uses the stock Yjs client, which reconnects by itself and sends anything typed while offline. The app hands each person a short signed note saying who they are, which surface, and what they may do there, sent as a WebSocket subprotocol so it never appears in an address or a request log; the room checks it, takes changes only from owners and editors (viewers and commenters read), puts the name from the note on each person's pointer so nobody can pass for someone else, and closes a connection whose note has ended so the browser asks the app again, which checks access again. The room writes its document out in batches and keeps it as a snapshot plus the changes since, compacted as they pile up. A write that storage turns down keeps its batch and is tried again (after 1, 5 and then 30 seconds) ahead of anything newer, an edit too large for one stored value goes into the snapshot, which is stored in parts, and a snapshot that fails leaves the log as it was, so nothing written to the room is lost to one bad write. Deleting a surface deletes its room and tells everyone in it.

A Durable Object is billed for every second it is awake and unable to sleep, and the free plan has a daily allowance, so a room sleeps whenever nobody is doing anything, even with the surface open in many tabs:

- Connections use the WebSocket Hibernation API, and the room sets no timer while it is quiet (the presence library's own clock is stopped on the server).
- A note is checked by the Worker before any room is reached, so an ended or forged note never wakes one, and a refused connection never holds one awake.
- The browser stops the stock client's clocks. Presence is no longer renewed every 15 seconds; it lasts as long as its connection, is announced once per connection, and goes when the connection closes. The connection is checked with a `ping` every 30 seconds, which Cloudflare answers for the room without waking it, instead of being dropped after 30 seconds without a message.
- Each tab sends only its own presence. The stock client passes on everyone's, which the room ignores, so those messages only woke it.
- What the room knows about presence is kept with each connection, so a room that slept still tells a newcomer who is there. A connection that has neither pinged nor sent anything for three minutes is closed the next time the room is awake, so nobody is shown as here who left without closing their tab.
- Each connection says which version of the browser's sync code it runs (`SYNC_VERSION` in `src/lib/sync-token.ts`). The Worker turns any other away with a code that stops the tab retrying and asks the person to reload, so a tab left open from before an update cannot keep a room awake. A room closes any such connection it still holds when it wakes.

So a room is awake only while someone types, draws, moves their pointer or joins.

Images are not in the shared document: the app keeps them with their surface in its database and serves them with long browser caching, so a surface stays light to open on a phone. An image the server turns down (offline, too large, access just changed) is not placed, and the board says so, rather than going into the shared document where everyone would download it. A copy of a surface gets its own copies of its images.

Comments are not in the room either: they live in the app's database, because people who may only comment cannot write to a room, and because they should not depend on live sync. A thread on a page keeps the words it was left on with a few words either side, and finds them again by those words, so it follows them as the page changes. When someone posts, their screen raises a counter in its presence in the room, which everyone may write; the other screens see it change and fetch the comments again.

## Deploying

The app goes on Vercel, the sync server on Cloudflare, and the database stays on Neon. All three have free plans that fit a personal site, and none of them bills when a limit is reached: the service pauses or refuses instead. Vercel's Hobby plan is for personal, non-commercial use.

1. **Sync server.** With a Cloudflare account, run `npx wrangler login`. Make a secret with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`, put it in a JSON file outside the repository as `{"SYNC_SECRET": "..."}`, and run `npm run sync:deploy -- --secrets-file <that file>`. The Worker's address (`https://xdocs-sync.<account>.workers.dev`) becomes `SYNC_URL`, with `wss://` in front instead of `https://`. A custom domain for the Worker needs the domain's DNS on Cloudflare; the workers.dev address works without it. Later updates go out the same way, the sync server before the app: when `SYNC_VERSION` changes, the server must already take the new version when the new app reaches browsers.
2. **Database.** `npm run db:migrate` with Neon's pooled address as `DATABASE_URL` (`-pooler` in the host name), since Vercel runs many short-lived servers.
3. **App.** `vercel.json` sets Next.js and the Frankfurt region, next to the database; change `regions` to match yours. Create a Vercel project and set these for Production: `DATABASE_URL`, `BETTER_AUTH_SECRET` (a new random string), `BETTER_AUTH_URL` (the site's address), `SYNC_URL`, `SYNC_SECRET` (the Worker's), and the GitHub or Google sign-in keys if used. Then connect the GitHub repository in the project's settings, or deploy with `vercel deploy --prod`; `.vercelignore` keeps secrets and local data out of uploads from a working folder.
4. **Domain.** Add the domain to the project with `vercel domains add <domain> <project>` and create the record `vercel domains verify <domain>` asks for at the DNS host: for a subdomain, one CNAME record. Vercel issues the certificate once the record is live. If GitHub or Google sign-in is used, add `<domain>/api/auth/callback/github` and `/google` to their apps.

## Design

The motion and geometry live in named constants at the top of the engine (`MOTION`, `BOARD`, `LAYOUTS`), so every duration and curve has one place. Shapes come from the wordmark: page cards and the home screen's cards are cut with the bowl of its D, buttons and tools are rounded like its o, and arrowheads and the slanted shape lean at the angle of its x.

The board carries no pattern of its own. Guides appear only where they help, under the hand while something is placed, and the panels around the board share one set of colours (`--panel-*` in `globals.css`) in both looks.

### Layout

Every screen is built from one UI layer in `src/ui/`, so nothing is placed by hand and a fix in one place reaches every screen:

- `tokens.css`: the values, shared with MeetSphere where the two apps meet. `--edge` is the distance from the window's sides (48 px, 20 px on a phone); `--band-top` puts the top row's middle on MeetSphere's line (57 px down, 36 px on a phone); a page's first line sits at `--page-top` (172 px, 120 px on a phone), its sub line `--sub-gap` under it and its sections `--section-gap` apart. One control height (40 px), one control corner, a bar's corner as the control's plus the bar's padding and a panel's as the control's plus its inset, so nested curves run parallel; one type scale; breakpoints at 640, 960 and 1200 only.
- `controls.css`: one button family (primary once per view, secondary, quiet, icon, a larger page primary, and a name that may end in an ellipsis), the family's bare fields with their label above and an error line in the foreground colour (no red), the switch, quiet links.
- `panels.css`: one panel for menus, sheets and dialogs, white being kept for pages; the confirm dialog is one of them.
- `page.css`: the top row and the page frame for every page outside a surface.
- Shared pieces: `Band` (the top row: Your surfaces, About, the person's name for their account, Sign out, then Colour; on a phone Your surfaces, About and Account), `PageFoot` (the foot with a page's quiet links, left out where a page has none), `ColourSwitch` (Colour's mark in the top row), `Notice` (a page that says one thing, such as a link that opens nothing) and the Colour switch.

Spacing is one system across the whole app. Every margin, padding and gap in every stylesheet is a step on one scale, 4, 8, 12, 16, 24, 32, 48, 64, 96, 128 and 192 px (`--gap-*`), or a hairline of 1 or 2 px; only the board's own geometry, which grows and shrinks with the page, is drawn in its own units. Layout uses a few named spacings on that scale: a headline and its line belong together (`--sub-gap`, 12 px, 8 on a phone), blocks stand a clear step apart (`--section-gap`, 32 px, 24 on a phone), a block's parts 16 apart (`--block-gap`) and controls in a row 8 (`--row-gap`).

Buttons are one family: one solid primary per screen, everything else a quiet tint with no outline, so no button reads as a field; all of them a control's height and only as wide as their words.

`src/ui/css-rules.test.ts` holds it: every stylesheet in the app takes its spacing from the scale, and every finished directory also has no pill corners, no red, no breakpoints but the three, type from the scale, and an ellipsis only on names.

Your surfaces, the landing page, sign-in, the account page and a surface all share one top row, centred on one line. A surface's header is a container that drops its words, then the wordmark, as its own width shrinks, with no script measuring it. At the bottom a single stack holds the tools, with whatever they open above them; on a phone every part of it takes the full width between the edges, and a pick's row of actions takes the tools' place. The surface's chrome lives in `src/features/surface/chrome.css`.

Share is laid out in the order it is used: invite by email (address, role and Invite in one row), everyone with access and what they can do, and the link for anyone else, which Copy link makes and copies in one press (choosing what the link lets people do only shows that link if it is already on, so trying the choices never leaves an edit link open); an existing link shows as soon as it opens, and Close sits in its corner. A note at the foot of the board never stands in the way of what is under it; only its Undo takes a press. On a phone it rises as a sheet from the bottom.

Dialogs, menus and sheets follow the same rules: one panel (its colour, edge, corner and padding), rows and fields at the control height, a single secondary button style beside the one solid primary, and focus rings in ink; yellow stays for people. Menus are kept inside the page's edge, and on a phone a sheet (the block chooser, comments) rises to the same edges as the dock. A window too short for two rows of controls, such as a phone held sideways, gets the compact dock on the left edge with zoom on the right, on one line.

Inside a MeetSphere call the same rules apply to the frame the call gives the board: the edges tighten to 12 px, the surface's name moves into the header, and the tools fit the frame's width.

## Licence

No licence has been chosen yet.
