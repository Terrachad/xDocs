// A pass from a MeetSphere call: a short note, signed with the secret the two apps share, saying who someone
// is in the call and which meeting's board they may open. The same scheme as the sync note (sync-token.ts).

/** m: the meeting's code, t: its title, u: the person's id in the call, n: their name there, o: they asked to
 * open the board, e: when the pass ends (seconds since 1970). */
export type CallPass = { m: string; t: string; u: string; n: string; o: boolean; e: number };

const text = new TextEncoder();

const key = (secret: string) =>
  crypto.subtle.importKey('raw', text.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

const toBase64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64url = (value: string) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

const MEETING_CODE = /^[a-z0-9-]{3,40}$/;

/** A meeting's code as MeetSphere writes it: lower-case letters, digits and dashes. */
export const isMeetingCode = (code: string) => MEETING_CODE.test(code);

async function sign(claims: object, secret: string): Promise<string> {
  const body = toBase64url(text.encode(JSON.stringify(claims)));
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', await key(secret), text.encode(body)));
  return `${body}.${toBase64url(signature)}`;
}

/** What a note says, if it was signed with this secret; otherwise null. */
async function read(note: string, secret: string): Promise<Record<string, unknown> | null> {
  const [body, signature, extra] = note.split('.');
  if (!body || !signature || extra !== undefined) return null;
  try {
    const valid = await crypto.subtle.verify('HMAC', await key(secret), fromBase64url(signature), text.encode(body));
    if (!valid) return null;
    const claims: unknown = JSON.parse(new TextDecoder().decode(fromBase64url(body)));
    return claims && typeof claims === 'object' && !Array.isArray(claims) ? (claims as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export const signCallPass = (pass: CallPass, secret: string) => sign(pass, secret);

/** The pass, if it was signed with this secret, is well formed and has not ended; otherwise null. */
export async function readCallPass(pass: string, secret: string, now = Date.now()): Promise<CallPass | null> {
  const claims = (await read(pass, secret)) as CallPass | null;
  if (!claims) return null;
  const wellFormed =
    typeof claims.m === 'string' &&
    isMeetingCode(claims.m) &&
    typeof claims.t === 'string' &&
    typeof claims.u === 'string' &&
    claims.u.length > 0 &&
    typeof claims.n === 'string' &&
    typeof claims.o === 'boolean' &&
    typeof claims.e === 'number';
  return wellFormed && claims.e * 1000 > now ? claims : null;
}

/**
 * MeetSphere's word, server to server, that a meeting is gone: k says so (a call pass can never pass for one, nor
 * this for a pass), m names the meeting, e is when the note ends (seconds since 1970; a minute or two is plenty).
 */
export type MeetingDeleted = { k: 'meeting-deleted'; m: string; e: number };

export const signMeetingDeleted = (note: MeetingDeleted, secret: string) => sign(note, secret);

/** The meeting's code, if the note was signed with this secret, says the meeting was deleted and has not ended. */
export async function readMeetingDeleted(note: string, secret: string, now = Date.now()): Promise<string | null> {
  const claims = await read(note, secret);
  const valid =
    claims?.k === 'meeting-deleted' && typeof claims.m === 'string' && isMeetingCode(claims.m) && typeof claims.e === 'number' && claims.e * 1000 > now;
  return valid ? (claims.m as string) : null;
}
