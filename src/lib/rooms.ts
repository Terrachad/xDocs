// Every surface is one Liveblocks room. The room id carries the surface id.
const PREFIX = 'surface:';

export const roomOf = (surfaceId: string) => `${PREFIX}${surfaceId}`;

export function surfaceOf(room: unknown): string | null {
  if (typeof room !== 'string' || !room.startsWith(PREFIX)) return null;
  const id = room.slice(PREFIX.length);
  return /^[0-9a-zA-Z]{6,40}$/.test(id) ? id : null;
}
