import { isRole, strongerRole } from './roles';

describe('roles', () => {
  it('keeps the stronger of two roles', () => {
    expect(strongerRole(null, 'view')).toBe('view');
    expect(strongerRole('edit', 'view')).toBe('edit');
    expect(strongerRole('view', 'edit')).toBe('edit');
    expect(strongerRole('comment', 'comment')).toBe('comment');
  });

  it('accepts only known roles', () => {
    expect(isRole('edit')).toBe(true);
    expect(isRole('owner')).toBe(false);
    expect(isRole(undefined)).toBe(false);
  });
});
