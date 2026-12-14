import type { MiddlewareHandler } from 'hono';

/**
 * Strict Content Security Policy:
 * - default-src 'none': deny everything by default
 * - script-src 'self' 'wasm-unsafe-eval': same-origin scripts only; 'wasm-unsafe-eval'
 *   is the minimal exception required for hash-wasm Argon2id WebAssembly compilation
 *   (strictly safer than 'unsafe-eval', which remains forbidden).
 * - style-src 'self' 'unsafe-inline': CodeMirror 6 style-mod injects dynamic <style> tags.
 * - img-src 'self': blocks external tracking pixels and remote image fetches at browser level.
 * - font-src 'self': system fonts only; zero external webfonts.
 * - connect-src 'self': same-origin API requests only.
 * - worker-src 'self': Argon2id Web Worker loaded from same origin.
 * - frame-ancestors 'none' / frame-src 'none' / object-src 'none': blocks framing and plugins.
 */
export function buildCspHeader(isProduction: boolean): string {
  const directives = [
    "default-src 'none'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self'",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ];

  if (isProduction) {
    directives.push('upgrade-insecure-requests');
  }

  return directives.join('; ');
}

export const PERMISSIONS_POLICY = [
  'accelerometer=()',
  'autoplay=()',
  'camera=()',
  'display-capture=()',
  'encrypted-media=()',
  'fullscreen=(self)',
  'geolocation=()',
  'gyroscope=()',
  'magnetometer=()',
  'microphone=()',
  'midi=()',
  'payment=()',
  'picture-in-picture=()',
  'publickey-credentials-get=()',
  'screen-wake-lock=()',
  'usb=()',
  'web-share=()',
  'xr-spatial-tracking=()',
].join(', ');

export const NO_INDEX = 'noindex, nofollow';

export function applySecurityHeaders(headers: Headers, url: URL, isProduction: boolean): void {
  headers.set('Content-Security-Policy', buildCspHeader(isProduction));
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('Permissions-Policy', PERMISSIONS_POLICY);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');

  if (isProduction || url.protocol === 'https:') {
    headers.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  }
}

export function securityHeadersMiddleware(isProduction: boolean): MiddlewareHandler {
  return async (c, next) => {
    await next();

    const headers = c.res.headers;
    const url = new URL(c.req.url);
    applySecurityHeaders(headers, url, isProduction);

    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      headers.set('Cache-Control', 'no-store, max-age=0');
      headers.set('Pragma', 'no-cache');
      headers.set('X-Robots-Tag', NO_INDEX);
    }
  };
}
