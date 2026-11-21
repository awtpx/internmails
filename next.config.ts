import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Enable `standalone` only for Docker / Coolify builds; Vercel uses its native Next.js output.
  ...(process.env.DOCKER_BUILD === '1' ? { output: 'standalone' as const } : {}),
  poweredByHeader: false,
  reactStrictMode: true,
  // cheerio is required at runtime by the Node.js route handlers instead of being bundled.
  serverExternalPackages: ['cheerio'],
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};

export default nextConfig;
