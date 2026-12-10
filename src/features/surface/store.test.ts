import { applyText, textChange } from './store';

describe('textChange', () => {
  it('finds the one edit between two texts', () => {
    expect(textChange('Hello world', 'Hello, world')).toEqual({ index: 5, remove: 0, insert: ',' });
    expect(textChange('Hello world', 'Hello')).toEqual({ index: 5, remove: 6, insert: '' });
    expect(textChange('aaa', 'aaaa')).toEqual({ index: 3, remove: 0, insert: 'a' });
    expect(textChange('same', 'same')).toBeNull();
  });

  it('turns the first text into the second', () => {
    for (const [a, b] of [['', 'Привіт'], ['Привіт', 'При віт!'], ['abc', 'xyz'], ['The brief', 'The short brief']]) {
      expect(applyText(a!, textChange(a!, b!)!)).toBe(b);
    }
  });
});
