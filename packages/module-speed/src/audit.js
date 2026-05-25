import { runLighthouse } from './lighthouse.js';
import { fetchCruxRecord } from './crux.js';

/**
 * Per-site speed audit. Runs Lighthouse against keyRoutes (lab data) and CrUX against all
 * routes (field data).
 *
 * Lighthouse is slow (30-60s/route, sometimes more) so we restrict it to keyRoutes by
 * default. CrUX is fast and free, so we hit every route.
 *
 * @param {object} site - { name, base, routes, keyRoutes? }
 * @param {object} [opts]
 * @param {('mobile'|'desktop')} [opts.formFactor='mobile']
 * @param {string[]} [opts.lighthouseRoutes] - override which routes get LH (defaults to keyRoutes).
 * @param {string} [opts.cruxApiKey]
 */
export async function auditSpeed(site, opts = {}) {
  const formFactor = opts.formFactor || 'mobile';
  const lhRoutes = opts.lighthouseRoutes || site.keyRoutes || site.routes.slice(0, 3);
  const cruxRoutes = site.routes;

  const lighthouseAudits = {};
  for (const route of lhRoutes) {
    const url = site.base + route;
    lighthouseAudits[route] = await runLighthouse(url, { formFactor });
  }

  const cruxByRoute = {};
  for (const route of cruxRoutes) {
    const url = site.base + route;
    cruxByRoute[route] = await fetchCruxRecord(url, { apiKey: opts.cruxApiKey });
  }

  return {
    site: { name: site.name, base: site.base },
    formFactor,
    lighthouseAudits,
    cruxByRoute,
    summary: summarize(lighthouseAudits),
  };
}

function summarize(lhByRoute) {
  const scores = [];
  for (const r of Object.values(lhByRoute)) {
    if (r?.ok && r.scores?.performance != null) scores.push(r.scores.performance);
  }
  return {
    routesAudited: Object.keys(lhByRoute).length,
    routesOk: Object.values(lhByRoute).filter((r) => r?.ok).length,
    avgPerformance: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
  };
}
