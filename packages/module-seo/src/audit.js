import { fetchInfo, htmlSummary, robotsBotAccess, matchAll } from './html.js';

const RESOURCE_PATHS = ['/robots.txt', '/sitemap.xml', '/llms.txt', '/llms-full.txt'];

/**
 * Run an SEO audit against a single site config.
 *
 * `site` shape:
 *   { name, base, apex?, routes: [string], keyRoutes?: [string] }
 *
 * Returns a structure compatible with seo-geo-agent's per-site shape (sans `geoScore`,
 * which is computed by @lume/module-geo).
 */
export async function auditSite(site) {
  const apexUrl = (site.apex || site.base.replace(/^(https?:\/\/)www\./, '$1')) + '/';
  const result = {
    name: site.name,
    base: site.base,
    checkedAt: new Date().toISOString(),
    routes: {},
    resources: {},
    aiCrawlerAccess: {},
  };

  result.apex = htmlSummary(await fetchInfo(apexUrl, { redirect: 'manual' }));

  for (const p of RESOURCE_PATHS) {
    const info = await fetchInfo(site.base + p);
    result.resources[p] = {
      status: info.status,
      ok: info.ok,
      finalUrl: info.finalUrl,
      contentType: info.contentType,
      bytes: info.len,
      sample: (info.text || '').slice(0, 500),
    };
    if (p === '/robots.txt') result.aiCrawlerAccess = robotsBotAccess(info.text || '');
    if (p === '/sitemap.xml') {
      result.sitemapUrls = matchAll(/<loc>([^<]+)<\/loc>/g, info.text || '').slice(0, 100);
    }
  }

  for (const route of site.routes) {
    result.routes[route] = htmlSummary(await fetchInfo(site.base + route));
  }

  return result;
}

/**
 * Lightweight competitor view: home page, robots, sitemap-derived hints.
 */
export async function auditCompetitor(c) {
  const base = c.url.replace(/\/$/, '');
  const [home, robots, sitemap] = await Promise.all([
    fetchInfo(base + '/'),
    fetchInfo(base + '/robots.txt'),
    fetchInfo(base + '/sitemap.xml'),
  ]);
  const sitemapUrls = matchAll(/<loc>([^<]+)<\/loc>/g, sitemap.text || '').slice(0, 80);
  const pageTypeHints = sitemapUrls
    .map((u) => {
      try {
        return new URL(u).pathname;
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .filter((p) => /loan|borrow|cash|credit|debt|personal|payday|installment|faq|blog|resource|article|review|rate/i.test(p))
    .slice(0, 30);

  return {
    name: c.name,
    url: c.url,
    home: htmlSummary(home),
    robots: {
      status: robots.status,
      contentType: robots.contentType,
      sample: (robots.text || '').slice(0, 500),
      aiCrawlerAccess: robotsBotAccess(robots.text || ''),
    },
    sitemap: {
      status: sitemap.status,
      urlCountSampled: sitemapUrls.length,
      pageTypeHints,
    },
  };
}
