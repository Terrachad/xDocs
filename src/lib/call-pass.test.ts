import { isMeetingCode, readCallPass, signCallPass, type CallPass } from './call-pass';

const SECRET = 'a-secret-only-for-these-checks-0123456789';
const pass = (change: Partial<CallPass> = {}): CallPass => ({
  m: 'abc-defg-hjk',
  t: 'Design review',
  u: 'user-1',
  n: 'Олена Шевченко',
  o: false,
  e: Math.floor(Date.now() / 1000) + 60,
  ...change,
});

describe('call passes', () => {
  it('reads back what was signed, names in any script included', async () => {
    // One pass, so its expiry is the same second on both sides.
    const sent = pass();
    expect(await readCallPass(await signCallPass(sent, SECRET), SECRET)).toEqual(sent);
  });

  it('refuses a pass signed with another secret', async () => {
    expect(await readCallPass(await signCallPass(pass(), 'another-secret-entirely-0123456789'), SECRET)).toBeNull();
  });

  it('refuses a pass that has ended', async () => {
    expect(await readCallPass(await signCallPass(pass({ e: Math.floor(Date.now() / 1000) - 1 }), SECRET), SECRET)).toBeNull();
  });

  it('refuses a changed pass, and one with a meeting code that is not a code', async () => {
    const signed = await signCallPass(pass(), SECRET);
    const [, signature] = signed.split('.');
    const bytes = new TextEncoder().encode(JSON.stringify(pass({ o: true })));
    const body = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const forged = `${body}.${signature}`;
    expect(await readCallPass(forged, SECRET)).toBeNull();
    expect(await readCallPass(await signCallPass(pass({ m: '../../etc' }), SECRET), SECRET)).toBeNull();
    expect(await readCallPass('not.a.pass', SECRET)).toBeNull();
  });

  it("takes MeetSphere's meeting codes and nothing that could leave the meeting's address", () => {
    expect(isMeetingCode('abc-defg-hjk')).toBe(true);
    for (const code of ['ab', 'ABC-DEFG', '../../etc', 'abc defg', 'abc%2Fdef', 'a'.repeat(41)]) expect(isMeetingCode(code)).toBe(false);
  });
});
