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

export async function signCallPass(pass: CallPass, secret: string): Promise<string> {
  const body = toBase64url(text.encode(JSON.stringify(pass)));
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', await key(secret), text.encode(body)));
  return `${body}.${toBase64url(signature)}`;
}

/** The pass, if it was signed with this secret, is well formed and has not ended; otherwise null. */
export async function readCallPass(pass: string, secret: string, now = Date.now()): Promise<CallPass | null> {
  const [body, signature, extra] = pass.split('.');
  if (!body || !signature || extra !== undefined) return null;
  try {
    const valid = await crypto.subtle.verify('HMAC', await key(secret), fromBase64url(signature), text.encode(body));
    if (!valid) return null;
    const claims = JSON.parse(new TextDecoder().decode(fromBase64url(body))) as CallPass;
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
  } catch {
    return null;
  }
}
