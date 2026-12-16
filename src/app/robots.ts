import type { MetadataRoute } from 'next';

/** Surfaces are private: search engines may see the sign-in page and nothing behind it. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: ['/$', '/sign-in'], disallow: ['/s/', '/join/', '/meeting/', '/settings', '/api/'] },
  };
}
