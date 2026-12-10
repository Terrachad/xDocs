import 'server-only';
import type { Access } from './surfaces';

/** Live sync runs on Liveblocks when its secret key is set; otherwise each browser keeps its own copy. */
export const liveEnabled = () => Boolean(process.env.LIVEBLOCKS_SECRET_KEY);

/** What each kind of access may do in a surface's room. Everyone present shows their cursor. */
export function roomPermissions(access: Access): string[] {
  if (access === 'owner' || access === 'edit') return ['*:write'];
  if (access === 'comment') return ['room:read', 'room:presence:write', 'comments:write'];
  return ['room:read', 'room:presence:write'];
}
