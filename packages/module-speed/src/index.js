/**
 * @lume/module-speed
 *
 * Public API:
 *   - auditSpeed(site, opts): runs Lighthouse on each keyRoute + fetches CrUX field data
 *     for each route, returns { lighthouse, crux } shaped for the artifact contract.
 *   - runLighthouse(url, opts): low-level lab audit for a single URL.
 *   - fetchCruxRecord(url, opts): low-level CrUX field data fetcher for a single URL.
 *
 * The runner consumes auditSpeed and writes two separate artifacts:
 *   - lighthouse-speed-audit.json (lab data, our own infra)
 *   - crux-vitals.json (field data, real Chrome users via Google CrUX dataset)
 */
export { auditSpeed } from './audit.js';
export { runLighthouse } from './lighthouse.js';
export { fetchCruxRecord } from './crux.js';
