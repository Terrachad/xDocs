import type { NextConfig } from 'next';

const config: NextConfig = {
  poweredByHeader: false,
  // A second server for the browser tests builds into its own folder; Next locks the default one.
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  agentRules: false,
  experimental: { agentUpgrade: false },
  devIndicators: false,
  serverExternalPackages: ['@electric-sql/pglite'],
};

export default config;
