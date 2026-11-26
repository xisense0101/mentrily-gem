import path from 'node:path';
import type { NextConfig } from 'next';

const config: NextConfig = {
  ...(process.env.DOCKER_BUILD === '1' ? { output: 'standalone' as const } : {}),
  transpilePackages: ['@mentrily/contracts'],
  serverExternalPackages: ['dd-trace', '@spotify-confidence/openfeature-server-provider-local'],
  turbopack: {
    root: path.resolve(__dirname, '../..'),
  },
  skipTrailingSlashRedirect: true,
  async headers() {
    return [
      {
        source: '/lab/web/:path*',
        headers: [
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
        ],
      },
    ];
  },
  async rewrites() {
    const ingestBase = process.env.POSTHOG_INGEST_PROXY_URL?.replace(/\/+$/, '');
    if (!ingestBase) {
      if (process.env.NODE_ENV === 'production') {
        return [];
      }
      return [
        { source: '/m-events/static/:path*', destination: 'https://us-assets.i.posthog.com/static/:path*' },
        { source: '/m-events/:path*', destination: 'https://us.i.posthog.com/:path*' },
      ];
    }
    return [{ source: '/m-events/:path*', destination: `${ingestBase}/m-events/:path*` }];
  },
};

export default config;
