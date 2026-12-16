// Access to a surface's live room: a short, signed note from the app saying who someone is and what they
// may do there. The app signs it; the sync server checks it. Both sides share one secret and nothing else.
// Works the same in Node, in browsers and on Cloudflare (Web Crypto only).

/**
 * The version of the browser's sync code, sent with each connection. The sync server takes no other: a tab
 * still running older code is told to reload, before any room is reached. Raise it when the browser's side of
 * the protocol changes, and deploy the sync server before the app. 3: records are maps of their fields, which
 * older code would read as broken records.
 */
export const SYNC_VERSION = '3';
/** Close code for a tab running older sync code; the browser asks to be reloaded. */
export const CLOSE_OUTDATED = 4426;

export type SyncRole = 'owner' | 'edit' | 'comment' | 'view' | 'admin';
/** s: surface, u: person, n: their name, r: what they may do, e: when it ends (seconds since 1970). */
export type SyncClaims = { s: string; u: string; n: string; r: SyncRole; e: number };

const text = new TextEncoder();
const keys = new Map<string, Promise<CryptoKey>>();

function key(secret: string) {
  let found = keys.get(secret);
  if (!found) {
    found = crypto.subtle.importKey('raw', text.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
    keys.set(secret, found);
  }
  return found;
}

const toBase64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64url = (value: string) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export async function signToken(claims: SyncClaims, secret: string): Promise<string> {
  const body = toBase64url(text.encode(JSON.stringify(claims)));
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', await key(secret), text.encode(body)));
  return `${body}.${toBase64url(signature)}`;
}

/** The claims, if the note was signed with this secret and has not ended; otherwise null. */
export async function readToken(token: string, secret: string, now = Date.now()): Promise<SyncClaims | null> {
  const [body, signature, extra] = token.split('.');
  if (!body || !signature || extra !== undefined) return null;
  try {
    const valid = await crypto.subtle.verify('HMAC', await key(secret), fromBase64url(signature), text.encode(body));
    if (!valid) return null;
    const claims = JSON.parse(new TextDecoder().decode(fromBase64url(body))) as SyncClaims;
    if (typeof claims.s !== 'string' || typeof claims.u !== 'string' || typeof claims.e !== 'number') return null;
    return claims.e * 1000 > now ? claims : null;
  } catch {
    return null;
  }
}

/** Room names are surface ids: letters, digits, dashes and underscores. */
export const isRoomName = (value: string) => /^[A-Za-z0-9_-]{1,64}$/.test(value);
