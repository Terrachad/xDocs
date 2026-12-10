import type { Role } from '@/server/db/schema';

/** What each role is called on screen. Comments arrive later; until then sharing offers view and edit. */
export const ROLE_LABELS: Record<Role, string> = { view: 'Can view', comment: 'Can comment', edit: 'Can edit' };
export const OFFERED_ROLES: Role[] = ['view', 'edit'];

const RANK: Record<Role, number> = { view: 0, comment: 1, edit: 2 };

/** Joining by link never takes away access someone already has. */
export const strongerRole = (a: Role | null | undefined, b: Role): Role => (a && RANK[a] >= RANK[b] ? a : b);

export const isRole = (value: unknown): value is Role => value === 'view' || value === 'comment' || value === 'edit';
