/** How Your surfaces shows them: a list on hairlines, or tiles of their boards. */
export type SurfaceView = 'list' | 'tiles';

/** The cookie that keeps the reader's choice, read by the server so the page opens the way it was left. */
export const VIEW_COOKIE = 'xdocs-view';

export const viewFrom = (value: string | undefined): SurfaceView => (value === 'tiles' ? 'tiles' : 'list');
