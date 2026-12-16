// The templates a new surface can start from, by id, with the name the surface starts with.
// Their pages and boards live with the engine (features/surface/templates.js).

export const TEMPLATE_NAMES = {
  sprint: 'Design sprint',
  journey: 'Customer journey',
  notes: 'Team meeting',
  plan: 'Project plan',
  retro: 'Retrospective',
  launch: 'Product launch',
  brainstorm: 'Brainstorm',
  research: 'User research',
  trip: 'Trip plan',
  sample: 'Studio portfolio',
} as const;

export type Template = keyof typeof TEMPLATE_NAMES;

/** The order the templates are offered in. */
export const TEMPLATE_ORDER = Object.keys(TEMPLATE_NAMES) as Template[];

/** What each template holds, in a line short enough to read whole on the narrowest phone. */
export const TEMPLATE_HINTS: Record<Template, string> = {
  sprint: 'Map, vote, prototype, test',
  journey: 'Stages, feelings, ideas',
  notes: 'Agenda, decisions, actions',
  plan: 'Goal, scope, milestones',
  retro: 'Went well, change, try',
  launch: 'Plan, announcement, the day',
  brainstorm: 'Ideas around one question',
  research: 'Quotes grouped into themes',
  trip: 'Days, bookings, places',
  sample: 'Five case studies, linked',
};

export const isTemplate = (value: unknown): value is Template => typeof value === 'string' && Object.hasOwn(TEMPLATE_NAMES, value);
