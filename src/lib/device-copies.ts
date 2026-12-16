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

/** Deletes every copy kept in this browser. A browser that cannot list its databases keeps them until it can. */
export async function forgetCopies(): Promise<void> {
  if (typeof indexedDB === 'undefined' || typeof indexedDB.databases !== 'function') return;
  const all = await indexedDB.databases().catch(() => []);
  await Promise.all(all.flatMap(({ name }) => (name?.startsWith(COPY_PREFIX) ? [deleteDatabase(name)] : [])));
}
