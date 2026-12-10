import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';

const config = [
  ...nextVitals,
  ...nextTypescript,
  {
    ignores: ['.next/**', '.next-*/**', '.data/**', 'node_modules/**', 'playwright-report/**', 'test-results/**', 'next-env.d.ts', 'prototype/**', '**/.wrangler/**', 'captures/**'],
  },
];

export default config;
