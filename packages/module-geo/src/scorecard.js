/**
 * GEO (Generative Engine Optimization) scorecard.
 *
 * Inputs are the per-site audit result from @lume/module-seo. The scorecard reflects
 * how readable and citable a site is for AI crawlers / answer engines (GPTBot,
 * ClaudeBot, Perplexity, Google AI Overviews, Bing Copilot, etc).
 *
 * Categories (inherited from seo-geo-agent's GEO scorecard):
 *   - aiCitability         : how much primary text is rendered server-side / non-JS
 *   - brandEntityAuthority : placeholder until we wire entity-authority signals
 *   - contentTrust         : presence of privacy/legal/disclosure pages
 *   - technicalCrawlability: % of routes returning 2xx
 *   - structuredData       : JSON-LD schema coverage on key routes
 *   - platformReadiness    : llms.txt / llms-full.txt presence
 *
 * Total is the sum; max is documented per-category in seo-geo-agent's GEO_SEO_CLAUDE_CAPABILITY_REVIEW.
 */
export function scoreGeo(siteAudit, opts = {}) {
  const keyRoutes = opts.keyRoutes || Object.keys(siteAudit.routes || {});
  const routes = siteAudit.routes || {};
  const resources = siteAudit.resources || {};

  const visibleSamples = keyRoutes.map((r) => routes[r]?.visibleChars || 0);
  const avgVisible = visibleSamples.length
    ? Math.round(visibleSamples.reduce((a, b) => a + b, 0) / visibleSamples.length)
    : 0;

  const schemaCount = keyRoutes.reduce((a, r) => a + (routes[r]?.schemaTypes?.length || 0), 0);

  const llms = resources['/llms.txt'] || {};
  const missingLlms = !(llms.contentType || '').includes('text/plain') || /<html|<!doctype/i.test(llms.sample || '');

  const allRoutes = Object.values(routes);
  const okRouteRatio = allRoutes.length ? allRoutes.filter((r) => r.ok).length / allRoutes.length : 0;

  const privacyKey = keyRoutes.find((k) => /privacy/i.test(k)) || '/privacy';
  const contentTrust = routes[privacyKey]?.ok ? 12 : 6;

  const score = {
    aiCitability: avgVisible > 3000 ? 14 : avgVisible > 500 ? 8 : 3,
    brandEntityAuthority: 5,
    contentTrust,
    technicalCrawlability: okRouteRatio > 0.8 ? 10 : 5,
    structuredData: schemaCount > 3 ? 7 : schemaCount > 0 ? 4 : 1,
    platformReadiness: missingLlms ? 3 : 6,
    notes: { avgVisible, schemaCount, missingLlms },
  };

  score.total = Object.values(score)
    .filter((x) => typeof x === 'number')
    .reduce((a, b) => a + b, 0);

  return score;
}
