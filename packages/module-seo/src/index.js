/**
 * @lume/module-seo
 *
 * Public API:
 *   - auditSite(site): fetches routes + resources, parses HTML, returns a structured per-site result.
 *   - auditCompetitor(competitor): lightweight comparable view of a competitor.
 *   - htmlSummary, robotsBotAccess, fetchInfo: lower-level helpers used by module-geo and tests.
 *
 * Schema is byte-compatible with seo-geo-agent's run-daily-audit.mjs output for `sites[].routes`,
 * `sites[].resources`, `sites[].aiCrawlerAccess`, `sites[].apex`, and `sites[].sitemapUrls`.
 */
export { auditSite, auditCompetitor } from './audit.js';
export { fetchInfo, htmlSummary, robotsBotAccess, AI_BOTS } from './html.js';
export { scoreSeo } from './score.js';
