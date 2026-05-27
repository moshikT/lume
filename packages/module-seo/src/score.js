/**
 * SEO score rollup.
 *
 * Per-site SEO results from `auditSite` are rich (per-route HTML signals +
 * site-wide resource probes), but the dashboard wants a single 0–100
 * headline number. This module computes that.
 *
 * Method:
 *   - 7 per-route binary checks averaged across audited routes (70% weight).
 *   - 3 site-wide resource checks (30% weight).
 *
 * The exact mix is documented in DASHBOARD-SCORING.md so customers can
 * understand why their score moved.
 */

const NOINDEX_RE = /noindex/i;

const PER_ROUTE_CHECKS = [
  { id: 'status-ok', test: (r) => !!r.ok && r.status >= 200 && r.status < 300 },
  { id: 'title', test: (r) => typeof r.title === 'string' && r.title.trim().length > 0 },
  { id: 'desc', test: (r) => typeof r.desc === 'string' && r.desc.trim().length > 0 },
  { id: 'canonical', test: (r) => typeof r.canonical === 'string' && r.canonical.length > 0 },
  { id: 'h1', test: (r) => Array.isArray(r.h1s) && r.h1s.length > 0 },
  { id: 'indexable', test: (r) => !(Array.isArray(r.robotsMeta) && r.robotsMeta.some((m) => NOINDEX_RE.test(String(m)))) },
  { id: 'schema', test: (r) => Array.isArray(r.schemaTypes) && r.schemaTypes.length > 0 },
];

const RESOURCE_CHECKS = [
  { id: 'robots-txt', path: '/robots.txt' },
  { id: 'sitemap-xml', path: '/sitemap.xml' },
  { id: 'llms-txt', path: '/llms.txt' },
];

const ROUTE_WEIGHT = 0.7;
const RESOURCE_WEIGHT = 0.3;

/**
 * @param {object} seoResult - one site from auditSite()
 * @returns {{ total: number|null, perRoute: object, resources: object } | null}
 *          - total: 0–100 integer, or null if nothing to score (no routes audited)
 *          - perRoute: { '<route>': { pass: string[], fail: string[] } }
 *          - resources: { '<id>': boolean }
 */
export function scoreSeo(seoResult) {
  const routes = seoResult?.routes || {};
  const routeEntries = Object.entries(routes);
  if (routeEntries.length === 0) return null;

  let routeFractionSum = 0;
  const perRoute = {};
  for (const [path, route] of routeEntries) {
    const pass = [];
    const fail = [];
    for (const check of PER_ROUTE_CHECKS) {
      if (check.test(route)) pass.push(check.id);
      else fail.push(check.id);
    }
    routeFractionSum += pass.length / PER_ROUTE_CHECKS.length;
    perRoute[path] = { pass, fail };
  }
  const avgRouteFraction = routeFractionSum / routeEntries.length;

  const resources = {};
  let resourceTrueCount = 0;
  for (const check of RESOURCE_CHECKS) {
    const ok = !!(seoResult.resources?.[check.path]?.ok);
    resources[check.id] = ok;
    if (ok) resourceTrueCount += 1;
  }
  const resourceFraction = resourceTrueCount / RESOURCE_CHECKS.length;

  const total = Math.round(
    (avgRouteFraction * ROUTE_WEIGHT + resourceFraction * RESOURCE_WEIGHT) * 100,
  );

  return { total, perRoute, resources };
}
