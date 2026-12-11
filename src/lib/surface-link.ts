// The two kinds of xDocs link someone can paste: a share link, which carries its own role, and a surface's
// own address, which only works for people who already have access.

/** A link pasted in the call: a share link, or a surface's own address. Only this xDocs's own links count. */
export function readSurfaceLink(link: string, ownOrigin: string): { token: string } | { surfaceId: string } | null {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    return null;
  }
  if (url.origin !== ownOrigin) return null;
  const share = /^\/join\/([0-9a-zA-Z]{10,40})\/?$/.exec(url.pathname);
  if (share) return { token: share[1]! };
  const surface = /^\/s\/([A-Za-z0-9_-]{1,64})\/?$/.exec(url.pathname);
  return surface ? { surfaceId: surface[1]! } : null;
}
