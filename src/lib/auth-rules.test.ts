import { authErrorMessage, safeReturnPath } from './auth-rules';

describe('safeReturnPath', () => {
  it('keeps paths on this site', () => {
    expect(safeReturnPath('/s/abc')).toBe('/s/abc');
  });

  it('sends anything else to your surfaces', () => {
    for (const value of [undefined, null, '', 'https://elsewhere.example', '//elsewhere.example', '/\\elsewhere.example']) {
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
