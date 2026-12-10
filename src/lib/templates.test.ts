import { TEMPLATES } from '@/features/surface/templates';
import { isTemplate, TEMPLATE_NAMES } from './templates';

describe('templates', () => {
  it('know only their own ids', () => {
    expect(isTemplate('notes')).toBe(true);
    expect(isTemplate('constructor')).toBe(false);
    expect(isTemplate(undefined)).toBe(false);
  });

  it('have content for every name the server gives', () => {
    expect(Object.keys(TEMPLATES).sort()).toEqual(Object.keys(TEMPLATE_NAMES).sort());
  });
});
