import { authErrorMessage, cleanName, MAX_NAME_LENGTH, safeReturnPath } from './auth-rules';

describe('safeReturnPath', () => {
  it('keeps paths on this site, with their query and fragment', () => {
    expect(safeReturnPath('/s/abc')).toBe('/s/abc');
    expect(safeReturnPath('/meeting/abc-defg-hjk?from=call#board')).toBe('/meeting/abc-defg-hjk?from=call#board');
  });

  it('sends anything else to your surfaces, however it is dressed up', () => {
    for (const value of [
      undefined,
      null,
      '',
      'https://elsewhere.example',
      '//elsewhere.example',
      '/\\elsewhere.example',
      '/\t/elsewhere.example',
      '/\n/elsewhere.example',
      '\\/elsewhere.example',
      'javascript:alert(1)',
    ]) {
      expect(safeReturnPath(value)).toBe('/surfaces');
    }
  });
});

describe('authErrorMessage', () => {
  it('explains known failures in plain words', () => {
    expect(authErrorMessage({ code: 'INVALID_EMAIL_OR_PASSWORD' })).toMatch(/don’t match/);
    expect(authErrorMessage({ status: 429 })).toMatch(/Wait a minute/);
    expect(authErrorMessage({ code: 'SOMETHING_NEW' })).toBe('Something went wrong. Try again.');
  });
});

describe('cleanName', () => {
  it('keeps names in any script, emoji included, on one line', () => {
    expect(cleanName('  Олена   Шевченко ')).toBe('Олена Шевченко');
    expect(cleanName('Ōta 🌻\n\tYuki')).toBe('Ōta 🌻 Yuki');
  });

  it('cuts a long name to the length the form allows, never through a character', () => {
    expect(Array.from(cleanName('🌻'.repeat(200)))).toHaveLength(MAX_NAME_LENGTH);
    expect(cleanName('a'.repeat(500))).toHaveLength(MAX_NAME_LENGTH);
  });

  it('gives an empty name a word', () => {
    expect(cleanName(' \u0000 ')).toBe('Someone');
  });
});
