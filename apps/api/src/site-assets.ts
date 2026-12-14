import { applySecurityHeaders, NO_INDEX } from './middleware/security-headers.ts';

const PRODUCTION_ORIGIN = 'https://scripta.mksdr.bid';
const OFFICIAL_PATHS = ['/', '/about', '/privacy', '/security', '/terms'];

const PRODUCTION_ROBOTS = [
  'User-agent: *',
  ...OFFICIAL_PATHS.map((path) => `Allow: ${path}$`),
  'Allow: /llms.txt$',
  'Allow: /sitemap.xml$',
  'Allow: /.well-known/security.txt$',
  'Allow: /assets/',
  'Disallow: /',
  '',
  `Sitemap: ${PRODUCTION_ORIGIN}/sitemap.xml`,
  '',
].join('\n');

export async function serveSiteAsset(
  request: Request,
  url: URL,
  assets: Fetcher,
  isProduction: boolean,
): Promise<Response> {
  const isOfficialHost = isProduction && url.origin === PRODUCTION_ORIGIN;
  const isRead = request.method === 'GET' || request.method === 'HEAD';

  if (isOfficialHost && isRead && url.pathname === '/robots.txt') {
    const headers = new Headers({
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
      'X-Robots-Tag': NO_INDEX,
    });
    applySecurityHeaders(headers, url, isProduction);
    return new Response(request.method === 'HEAD' ? null : PRODUCTION_ROBOTS, { headers });
  }

  const isOfficialPage =
    isOfficialHost && isRead && !url.search && OFFICIAL_PATHS.includes(url.pathname);
  // Request the SPA shell explicitly so crawlers and browsers receive the same HTML.
  const assetRequest = isOfficialPage
    ? new Request(new URL('/', url), { method: request.method })
    : request;
  const asset = await assets.fetch(assetRequest);
  const response = new Response(asset.body, asset);
  response.headers.set('X-Robots-Tag', NO_INDEX);

  if (
    isOfficialPage &&
    response.ok &&
    response.headers.get('Content-Type')?.startsWith('text/html')
  ) {
    response.headers.delete('X-Robots-Tag');
    if (request.method === 'GET') {
      return new HTMLRewriter()
        .on('meta[name="robots"]', {
          element(element) {
            element.remove();
          },
        })
        .transform(response);
    }
  }

  return response;
}
