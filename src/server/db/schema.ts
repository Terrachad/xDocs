import { bigint, boolean, index, integer, jsonb, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import type { Anchor } from '@/lib/anchors';
import type { Preview } from '@/lib/preview';
import type { Template } from '@/lib/templates';

const createdAt = () => timestamp('created_at').notNull().defaultNow();
const updatedAt = () =>
  timestamp('updated_at')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// The four tables below follow the shape Better Auth expects.

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  isAnonymous: boolean('is_anonymous').default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = pgTable(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: timestamp('expires_at').notNull(),
    token: text('token').notNull().unique(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index('session_user_idx').on(table.userId)],
);

export const account = pgTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at'),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index('account_user_idx').on(table.userId)],
);

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Request counts per key and window, used by Better Auth's sign-in limits. */
export const rateLimit = pgTable('rate_limit', {
  id: text('id').primaryKey(),
  key: text('key').notNull().unique(),
  count: integer('count').notNull(),
  lastRequest: bigint('last_request', { mode: 'number' }).notNull(),
});

export type Role = 'edit' | 'comment' | 'view';

/** What a new surface starts from, when not from nothing (see lib/templates.ts). */
export type { Template };

/** A surface holds pages and boards. Its live content lives in the sync server's room of the same id. */
export const surface = pgTable(
  'surface',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    pinned: boolean('pinned').notNull().default(false),
    template: text('template').$type<Template>(),
    /** A miniature of the surface's board for the home screen, written by the board as it changes. */
    preview: jsonb('preview').$type<Preview>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index('surface_owner_idx').on(table.ownerId)],
);


/** Everyone besides the owner who can open a surface, and what they can do there. */
export const member = pgTable(
  'member',
  {
    surfaceId: text('surface_id')
      .notNull()
      .references(() => surface.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: text('role').$type<Role>().notNull(),
    /** Kept at the top of this member's home screen. The owner's pin is on the surface itself. */
    pinned: boolean('pinned').notNull().default(false),
    /**
     * When access given only for a call ends (call-board.ts); none for access that lasts. Past it, the person is
     * no longer a member, everywhere at once.
     */
    expiresAt: timestamp('expires_at'),
    /**
     * The MeetSphere meeting whose call let this person in, while that is the only reason they are here. Access
     * given any other way (an invite, a link they opened, a role the owner set) clears it. When MeetSphere says
     * the meeting is deleted, every membership it gave goes (call-board.ts › endMeeting).
     */
    meetingCode: text('meeting_code'),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.surfaceId, table.userId] }),
    index('member_user_idx').on(table.userId),
    index('member_meeting_idx').on(table.meetingCode),
  ],
);

/** A link that lets whoever opens it join a surface with the given role. */
/**
 * What a MeetSphere call has open: the surface on screen there and what everyone in the call may do on it.
 * ownSurfaceId is the meeting's own board, made once by whoever first opened a new one, and reused after.
 */
export const meetingBoard = pgTable('meeting_board', {
  meetingCode: text('meeting_code').primaryKey(),
  surfaceId: text('surface_id')
    .notNull()
    .references(() => surface.id, { onDelete: 'cascade' }),
  role: text('role').$type<Role>().notNull().default('edit'),
  ownSurfaceId: text('own_surface_id').references(() => surface.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
});

export const shareLink = pgTable(
  'share_link',
  {
    token: text('token').primaryKey(),
    surfaceId: text('surface_id')
      .notNull()
      .references(() => surface.id, { onDelete: 'cascade' }),
    role: text('role').$type<Role>().notNull(),
    createdAt: createdAt(),
  },
  (table) => [index('share_link_surface_idx').on(table.surfaceId)],
);

/**
 * A conversation on a surface, pinned to words of a page or a spot on a board. Threads outlive the page
 * or board they sit on, since undo can bring those back; a thread whose place is gone is listed apart.
 */
export const thread = pgTable(
  'thread',
  {
    id: text('id').primaryKey(),
    surfaceId: text('surface_id')
      .notNull()
      .references(() => surface.id, { onDelete: 'cascade' }),
    anchor: jsonb('anchor').$type<Anchor>().notNull(),
    resolved: boolean('resolved').notNull().default(false),
    createdAt: createdAt(),
  },
  (table) => [index('thread_surface_idx').on(table.surfaceId)],
);

/** One comment in a thread. Its author's name is kept with it, so it still reads right if the account goes. */
export const comment = pgTable(
  'comment',
  {
    id: text('id').primaryKey(),
    threadId: text('thread_id')
      .notNull()
      .references(() => thread.id, { onDelete: 'cascade' }),
    authorId: text('author_id').references(() => user.id, { onDelete: 'set null' }),
    authorName: text('author_name').notNull(),
    body: text('body').notNull(),
    createdAt: createdAt(),
    editedAt: timestamp('edited_at'),
  },
  (table) => [index('comment_thread_idx').on(table.threadId)],
);

/**
 * Images placed on a surface's boards, kept with the surface (base64, so every database driver reads them
 * the same). The board carries only their address. The id is the image's SHA-256, so the same image
 * twice is stored once.
 */
export const image = pgTable(
  'image',
  {
    surfaceId: text('surface_id')
      .notNull()
      .references(() => surface.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    type: text('type').notNull(),
    data: text('data').notNull(),
    bytes: integer('bytes').notNull(),
    createdAt: createdAt(),
  },
  (table) => [primaryKey({ columns: [table.surfaceId, table.id] })],
);

export const schema = { user, session, account, verification, rateLimit, surface, member, shareLink, thread, comment, image };
