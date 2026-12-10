import { roomOf, surfaceOf } from './rooms';

describe('rooms', () => {
  it('maps a surface to its room and back', () => {
    expect(surfaceOf(roomOf('Ab3dEf9hIj2kLm'))).toBe('Ab3dEf9hIj2kLm');
  });

  it('refuses anything that is not a surface room', () => {
    for (const room of [undefined, 42, 'other:Ab3dEf9hIj2kLm', 'surface:', 'surface:../x', 'surface:a b']) {
      expect(surfaceOf(room)).toBeNull();
    }
  });
});
