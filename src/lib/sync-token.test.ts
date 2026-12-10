import { isRoomName, readToken, signToken } from './sync-token';

const claims = { s: 'abc123', u: 'user-1', n: 'Ада', r: 'edit' as const, e: Math.floor(Date.now() / 1000) + 600 };

describe('room access notes', () => {
  it('read back what was signed', async () => {
    const token = await signToken(claims, 'secret-one');
    expect(await readToken(token, 'secret-one')).toEqual(claims);
  });

  it('refuse another secret, a changed note, and one that has ended', async () => {
    const token = await signToken(claims, 'secret-one');
    expect(await readToken(token, 'secret-two')).toBeNull();
    const [body, signature] = token.split('.');
    const bytes = new TextEncoder().encode(JSON.stringify({ ...claims, r: 'owner' }));
    const forged = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(await readToken(`${forged}.${signature}`, 'secret-one')).toBeNull();
    expect(await readToken(`${body}.${signature}.x`, 'secret-one')).toBeNull();
    expect(await readToken(token, 'secret-one', (claims.e + 1) * 1000)).toBeNull();
    expect(await readToken('nonsense', 'secret-one')).toBeNull();
  });

  it('accept only plain room names', () => {
    expect(isRoomName('Ab8MWstfZQVHj1')).toBe(true);
    expect(isRoomName('../etc')).toBe(false);
    expect(isRoomName('')).toBe(false);
  });
});
