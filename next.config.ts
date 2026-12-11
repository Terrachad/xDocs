import type { NextConfig } from 'next';

const config: NextConfig = {
  poweredByHeader: false,
  // A second server for the browser tests builds into its own folder; Next locks the default one.
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  agentRules: false,
  experimental: { agentUpgrade: false },
  devIndicators: false,
  serverExternalPackages: ['@electric-sql/pglite'],
  // Only xDocs itself, and a MeetSphere call it is set up for, may show its pages in a frame.
  async headers() {
    const callers = (process.env.CALL_BOARD_ORIGINS ?? '').split(',').map((origin) => origin.trim()).filter(Boolean);
    return [{ source: '/:path*', headers: [{ key: 'Content-Security-Policy', value: ["frame-ancestors 'self'", ...callers].join(' ') }] }];
  },
};

export default config;
