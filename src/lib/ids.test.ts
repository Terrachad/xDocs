import { randomId } from './ids';

describe('randomId', () => {
  it('uses only letters and digits, at the asked length', () => {
    for (let i = 0; i < 200; i += 1) expect(randomId()).toMatch(/^[0-9a-zA-Z]{14}$/);
    expect(randomId(22)).toHaveLength(22);
  });

  it('does not repeat', () => {
    const ids = new Set(Array.from({ length: 2000 }, () => randomId()));
    expect(ids.size).toBe(2000);
  });
});
