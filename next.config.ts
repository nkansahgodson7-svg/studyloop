import type { NextConfig } from 'next';

const isDev = process.env.NODE_ENV !== 'production';
// `vercel dev` serves the analytics debug script from va.vercel-scripts.com;
// Vercel deployments also report Web Vitals to vitals.vercel-insights.com.
// Off Vercel the Analytics component is not rendered at all.
const onVercel = Boolean(process.env.VERCEL);

// PowerPoint originals are uploaded from the browser straight to UploadThing's
// regional ingest servers ({region}.ingest.uploadthing.com) and read back from
// signed URLs on {appId}.ufs.sh for the slide previews.
const uploadThingHosts = 'https://*.ingest.uploadthing.com https://*.ufs.sh';

// Next's App Router emits inline bootstrap scripts, so script-src needs
// 'unsafe-inline' unless nonces are wired through middleware. Everything else
// is locked to same-origin (fonts are self-hosted via @fontsource-variable).
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}${
    onVercel ? ' https://va.vercel-scripts.com' : ''
  }`,
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data: blob:",
  `connect-src 'self' ${uploadThingHosts}${
    onVercel ? ' https://va.vercel-scripts.com https://vitals.vercel-insights.com' : ''
  }`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }
];

// Public files are served with `max-age=0` by default, so every visit
// revalidates icons, the offline shell and the 1 MB PDF worker. They change
// rarely; the PDF worker is capped at a day because its path is not versioned
// and it must match the pdfjs build in the bundle.
const longCache = { key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=86400' };
const dayCache = { key: 'Cache-Control', value: 'public, max-age=86400' };
const revalidateCache = { key: 'Cache-Control', value: 'no-cache' };

const nextConfig: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  experimental: {
    staleTimes: {
      dynamic: 30,
      static: 180
    }
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      { source: '/icons/:path*', headers: [longCache] },
      { source: '/icon.svg', headers: [longCache] },
      { source: '/manifest.webmanifest', headers: [dayCache] },
      { source: '/offline.html', headers: [dayCache] },
      { source: '/pdf.worker.min.mjs', headers: [dayCache] },
      // A cached service worker could pin an old app version for days.
      { source: '/sw.js', headers: [revalidateCache] }
    ];
  }
};

export default nextConfig;
