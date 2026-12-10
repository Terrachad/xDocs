// The templates a new surface can start from, by id, with the name the surface starts with.
// Their pages and boards live with the engine (features/surface/templates.js).

export const TEMPLATE_NAMES = {
  notes: 'Meeting notes',
  plan: 'Project plan',
  retro: 'Retrospective',
  sample: 'Portfolio',
} as const;

export type Template = keyof typeof TEMPLATE_NAMES;

/** What each template is for, on the home screen. */
export const TEMPLATE_HINTS: Record<Template, string> = {
  notes: 'Agenda, decisions and actions',
  plan: 'Goal, scope, milestones',
  retro: 'Went well, to change, to try',
  sample: 'Five case pages on a board',
};

export const isTemplate = (value: unknown): value is Template => typeof value === 'string' && Object.hasOwn(TEMPLATE_NAMES, value);
