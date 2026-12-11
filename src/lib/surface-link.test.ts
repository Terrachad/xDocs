import { readSurfaceLink } from './surface-link';

const XDOCS = 'https://xdocs.vo.digital';

describe('readSurfaceLink', () => {
  it('reads a share link and a surface address from this xDocs', () => {
    expect(readSurfaceLink('https://xdocs.vo.digital/join/AbC123xyz789', XDOCS)).toEqual({ token: 'AbC123xyz789' });
    expect(readSurfaceLink('  https://xdocs.vo.digital/s/k3J9_q-x  ', XDOCS)).toEqual({ surfaceId: 'k3J9_q-x' });
    expect(readSurfaceLink('https://xdocs.vo.digital/s/k3J9?from=home#top', XDOCS)).toEqual({ surfaceId: 'k3J9' });
  });

  it('refuses links to anywhere else, and anything that is not a link to a surface', () => {
    expect(readSurfaceLink('https://evil.example/join/AbC123xyz789', XDOCS)).toBeNull();
    expect(readSurfaceLink('https://xdocs.vo.digital.evil.example/s/abc', XDOCS)).toBeNull();
    expect(readSurfaceLink('https://xdocs.vo.digital/settings', XDOCS)).toBeNull();
    expect(readSurfaceLink('https://xdocs.vo.digital/s/../../api', XDOCS)).toBeNull();
    expect(readSurfaceLink('not a link', XDOCS)).toBeNull();
  });
});
