// Copies of surfaces kept in this browser (IndexedDB), one per person and surface, so edits made while cut off
// from the sync server outlive a reload or a closed tab. Signing out, or deleting the account, deletes them all.

/** Every copy's database name starts with this, then the person's id and the surface's. */
export const COPY_PREFIX = 'xdocs-copy:';

export const copyName = (userId: string, surfaceId: string) => `${COPY_PREFIX}${userId}:${surfaceId}`;

const deleteDatabase = (name: string) =>
  new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = request.onerror = request.onblocked = () => resolve();
  });

/** Deletes one copy, as when its surface is deleted or its person's access goes. */
export async function forgetCopy(name: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  await deleteDatabase(name);
}

const names = async () =>
  typeof indexedDB === 'undefined' || typeof indexedDB.databases !== 'function'
    ? []
    : (await indexedDB.databases().catch(() => [])).flatMap(({ name }) => (name?.startsWith(COPY_PREFIX) ? [name] : []));

/**
 * Deletes the copies kept in this browser, all of them, or all but one person's (someone else signed in here).
 * A browser that cannot list its databases keeps them until it can.
 */
export async function forgetCopies(exceptUserId?: string): Promise<void> {
  const keep = exceptUserId ? `${COPY_PREFIX}${exceptUserId}:` : null;
  await Promise.all((await names()).filter((name) => !keep || !name.startsWith(keep)).map(deleteDatabase));
}

/** Deletes every copy of one surface, whoever it was kept for: the surface is gone, or it is closed to them. */
export async function forgetCopiesOf(surfaceId: string): Promise<void> {
  await Promise.all((await names()).filter((name) => name.endsWith(`:${surfaceId}`)).map(deleteDatabase));
}

/** Deletes one person's copies of every surface but these, the ones they can still edit. */
export async function forgetCopiesBeyond(userId: string, surfaceIds: string[]): Promise<void> {
  const own = `${COPY_PREFIX}${userId}:`;
  const kept = new Set(surfaceIds.map((id) => `${own}${id}`));
  await Promise.all((await names()).filter((name) => name.startsWith(own) && !kept.has(name)).map(deleteDatabase));
}
