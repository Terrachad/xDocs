import 'server-only';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Anchor } from '@/lib/anchors';
import { randomId } from '@/lib/ids';
import { getDb } from './db';
import { comment, thread, user } from './db/schema';
import { accessTo } from './surfaces';

export type CommentView = { id: string; authorId: string | null; author: string; body: string; createdAt: string; editedAt: string | null };
export type ThreadView = { id: string; anchor: Anchor; resolved: boolean; createdAt: string; comments: CommentView[] };

const MAX_BODY = 4000;
const canComment = (access: string) => access === 'owner' || access === 'edit' || access === 'comment';
const cleanBody = (body: string) => body.replace(/\r\n?/g, '\n').trim().slice(0, MAX_BODY);

/** A surface's threads, oldest first, each with its comments in order. Anyone who can open the surface reads them. */
export async function listThreads(surfaceId: string, userId: string): Promise<ThreadView[] | null> {
  if (!(await accessTo(surfaceId, userId))) return null;
  const db = await getDb();
  const threads = await db.select().from(thread).where(eq(thread.surfaceId, surfaceId)).orderBy(asc(thread.createdAt));
  if (!threads.length) return [];
  // The author's current name; the one kept with the comment once their account is gone.
  const comments = await db
    .select({
      id: comment.id,
      threadId: comment.threadId,
      authorId: comment.authorId,
      authorName: comment.authorName,
      currentName: user.name,
      body: comment.body,
      createdAt: comment.createdAt,
      editedAt: comment.editedAt,
    })
    .from(comment)
    .leftJoin(user, eq(user.id, comment.authorId))
    .where(inArray(comment.threadId, threads.map((t) => t.id)))
    .orderBy(asc(comment.createdAt));
  return threads.map((t) => ({
    id: t.id,
    anchor: t.anchor,
    resolved: t.resolved,
    createdAt: t.createdAt.toISOString(),
    comments: comments
      .filter((c) => c.threadId === t.id)
      .map((c) => ({
        id: c.id,
        authorId: c.authorId,
        author: c.currentName ?? c.authorName,
        body: c.body,
        createdAt: c.createdAt.toISOString(),
        editedAt: c.editedAt ? c.editedAt.toISOString() : null,
      })),
  }));
}

async function authorName(userId: string) {
  const db = await getDb();
  const [row] = await db.select({ name: user.name }).from(user).where(eq(user.id, userId)).limit(1);
  return row?.name ?? 'Someone';
}

export async function startThread(surfaceId: string, userId: string, anchor: Anchor, body: string): Promise<string | null> {
  const access = await accessTo(surfaceId, userId);
  const text = cleanBody(body);
  if (!access || !canComment(access.access) || !text) return null;
  const db = await getDb();
  const id = randomId();
  await db.insert(thread).values({ id, surfaceId, anchor });
  await db.insert(comment).values({ id: randomId(), threadId: id, authorId: userId, authorName: await authorName(userId), body: text });
  return id;
}

/** The thread, if it is on this surface and this person may comment there. */
async function threadFor(threadId: string, userId: string, surfaceId: string) {
  const db = await getDb();
  const [row] = await db.select().from(thread).where(and(eq(thread.id, threadId), eq(thread.surfaceId, surfaceId))).limit(1);
  if (!row) return null;
  const access = await accessTo(row.surfaceId, userId);
  return access && canComment(access.access) ? { ...row, access: access.access } : null;
}

/** A reply opens a resolved thread again. */
export async function reply(threadId: string, userId: string, body: string, surfaceId: string): Promise<boolean> {
  const text = cleanBody(body);
  if (!text || !(await threadFor(threadId, userId, surfaceId))) return false;
  const db = await getDb();
  await db.insert(comment).values({ id: randomId(), threadId, authorId: userId, authorName: await authorName(userId), body: text });
  await db.update(thread).set({ resolved: false }).where(eq(thread.id, threadId));
  return true;
}

export async function resolveThread(threadId: string, userId: string, resolved: boolean, surfaceId: string): Promise<boolean> {
  if (!(await threadFor(threadId, userId, surfaceId))) return false;
  const db = await getDb();
  await db.update(thread).set({ resolved }).where(eq(thread.id, threadId));
  return true;
}

/** Only its author edits a comment. */
export async function editComment(commentId: string, userId: string, body: string, surfaceId: string): Promise<boolean> {
  const text = cleanBody(body);
  if (!text) return false;
  const db = await getDb();
  const [row] = await db.select({ threadId: comment.threadId }).from(comment).where(and(eq(comment.id, commentId), eq(comment.authorId, userId))).limit(1);
  if (!row || !(await threadFor(row.threadId, userId, surfaceId))) return false;
  await db.update(comment).set({ body: text, editedAt: new Date() }).where(eq(comment.id, commentId));
  return true;
}

/** An author deletes their own comment; the owner of the surface deletes any. A thread left empty goes too. */
export async function deleteComment(commentId: string, userId: string, surfaceId: string): Promise<boolean> {
  const db = await getDb();
  const [row] = await db.select({ threadId: comment.threadId, authorId: comment.authorId }).from(comment).where(eq(comment.id, commentId)).limit(1);
  if (!row) return false;
  const found = await threadFor(row.threadId, userId, surfaceId);
  if (!found || (row.authorId !== userId && found.access !== 'owner')) return false;
  await db.delete(comment).where(eq(comment.id, commentId));
  const [left] = await db.select({ id: comment.id }).from(comment).where(eq(comment.threadId, row.threadId)).limit(1);
  if (!left) await db.delete(thread).where(eq(thread.id, row.threadId));
  return true;
}
