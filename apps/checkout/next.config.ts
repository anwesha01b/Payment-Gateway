import type { NextConfig } from 'next';

/** Sent with every page of the checkout. */
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // A payment link's address contains the order id, which is what grants access
  // to it. Never pass that address on to another site as the referrer.
  { key: 'Referrer-Policy', value: 'no-referrer' },
  // No framing restriction: merchants embed the checkout through checkout.js.
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

export default nextConfig;
