import path from 'node:path';
import {
  loadConfig,
  writeArtifact,
  artifactDateForTimezone,
  modulesForTier,
  tierIncludes,
} from '@lume/core';
import { auditSite, auditCompetitor, scoreSeo } from '@lume/module-seo';
import { runGoogleApiCheck } from '@lume/module-seo/google-api-check';
import { scoreGeo } from '@lume/module-geo';
import { auditSpeed } from '@lume/module-speed';

/**
 * runOnce — execute one Lume audit pass for a given client config.
 *
 * Order of operations:
 *   1. Load + validate config.
 *   2. Resolve artifact date (tz-aware).
 *   3. Run enabled modules:
 *        - module-seo (always when seo or geo are enabled — they share fetch results).
 *        - module-geo (scores per-site SEO results).
 *        - google-api-check when tier features.gsc is true.
 *   4. Write artifacts: daily-seo-geo-audit.json, google-api-access-check.json,
 *      lume-summary.json (always).
 *
 * `module-speed` is intentionally not wired here yet — Phase 3 work.
 */
export async function runOnce({ configPath, repoRoot, artifactDate, dryRun = false }) {
  const config = await loadConfig(configPath);
  const tz = config.schedule?.tz || 'America/Chicago';
  const date = artifactDate || artifactDateForTimezone(tz);
  const modules = modulesForTier(config.tier);

  const summary = {
    version: 1,
    generatedAt: new Date().toISOString(),
    artifactDate: date,
    client: config.client,
    tier: config.tier,
    modulesRun: [],
    scores: {},
    artifacts: {},
    warnings: [],
  };

  const wantsSeo = modules.includes('seo');
  const wantsGeo = modules.includes('geo');
  const wantsSpeed = modules.includes('speed');

  // SEO + GEO share the same per-site fetch graph — we always do the SEO fetch when either
  // is enabled, so the artifact stays the historical `daily-seo-geo-audit.json` shape.
  if (wantsSeo || wantsGeo) {
    const sites = Array.isArray(config.site) ? config.site : [config.site];
    const competitors = Array.isArray(config.competitors) ? config.competitors : [];

    const auditOutput = {
      generatedAt: new Date().toISOString(),
      artifactDate: date,
      sites: [],
      competitors: [],
    };

    for (const site of sites) {
      const seoResult = await auditSite(site);
      if (wantsSeo) {
        // 7 per-route checks + 3 resource checks → single 0–100 number,
        // plus per-route pass/fail detail for the brain to consume later.
        seoResult.seoScore = scoreSeo(seoResult);
      }
      if (wantsGeo) {
        seoResult.geoScore = scoreGeo(seoResult, { keyRoutes: site.keyRoutes });
      }
      auditOutput.sites.push(seoResult);
    }

    for (const c of competitors) {
      auditOutput.competitors.push(await auditCompetitor(c));
    }

    if (!dryRun) {
      const file = await writeArtifact(repoRoot, date, 'daily-seo-geo-audit.json', auditOutput);
      summary.artifacts['daily-seo-geo-audit.json'] = path.relative(repoRoot, file);
    }

    summary.modulesRun.push(...(wantsSeo ? ['seo'] : []), ...(wantsGeo ? ['geo'] : []));

    // Headline scores for the summary header. First-site is the convention —
    // multi-site clients see additional sites as their own cards in the
    // dashboard, but the rollup score is for the primary property.
    const firstSeo = auditOutput.sites[0]?.seoScore;
    if (firstSeo && typeof firstSeo.total === 'number') summary.scores.seo = firstSeo.total;
    const firstGeo = auditOutput.sites[0]?.geoScore;
    if (firstGeo) summary.scores.geo = firstGeo.total;
  }

  if (tierIncludes(config.tier, 'gsc')) {
    const gsc = await runGoogleApiCheck({ artifactDate: date });
    if (!dryRun) {
      const file = await writeArtifact(repoRoot, date, 'google-api-access-check.json', gsc);
      summary.artifacts['google-api-access-check.json'] = path.relative(repoRoot, file);
    }
    if (gsc.gsc_result !== 'ok') {
      summary.warnings.push(`google-api-check: gsc_result=${gsc.gsc_result}`);
    }
  }

  if (wantsSpeed) {
    const sites = Array.isArray(config.site) ? config.site : [config.site];
    const lighthousePayload = {
      generatedAt: new Date().toISOString(),
      artifactDate: date,
      sites: [],
    };
    const cruxPayload = {
      generatedAt: new Date().toISOString(),
      artifactDate: date,
      sites: [],
    };

    for (const site of sites) {
      const speedResult = await auditSpeed(site, {
        formFactor: config.integrations?.lighthouse?.formFactor || 'mobile',
        cruxApiKey: process.env.LUME_CRUX_API_KEY,
      });
      lighthousePayload.sites.push({
        name: site.name,
        base: site.base,
        formFactor: speedResult.formFactor,
        summary: speedResult.summary,
        audits: speedResult.lighthouseAudits,
      });
      cruxPayload.sites.push({
        name: site.name,
        base: site.base,
        routes: speedResult.cruxByRoute,
      });

      if (speedResult.summary?.avgPerformance != null) {
        summary.scores.speed = speedResult.summary.avgPerformance;
      }
    }

    if (!dryRun) {
      const lhFile = await writeArtifact(repoRoot, date, 'lighthouse-speed-audit.json', lighthousePayload);
      summary.artifacts['lighthouse-speed-audit.json'] = path.relative(repoRoot, lhFile);
      const cruxFile = await writeArtifact(repoRoot, date, 'crux-vitals.json', cruxPayload);
      summary.artifacts['crux-vitals.json'] = path.relative(repoRoot, cruxFile);
    }

    summary.modulesRun.push('speed');

    // Only warn about a missing CrUX key when the runner is operating WITHOUT
    // the backend proxy. With LUME_BACKEND_URL + LUME_OIDC_TOKEN set (the
    // composite-action default) the proxy supplies the key centrally and the
    // warning is misleading. Field data can still be empty for low-traffic
    // URLs — that's a property of the dataset, not a config bug — so we don't
    // warn for those cases either.
    const usingBackend = !!(process.env.LUME_BACKEND_URL && process.env.LUME_OIDC_TOKEN);
    if (!usingBackend && !process.env.LUME_CRUX_API_KEY) {
      const cruxSourcesMissing = cruxPayload.sites.flatMap((s) =>
        Object.values(s.routes || {}).filter((r) => !r.source).length ? [s.name] : [],
      );
      if (cruxSourcesMissing.length) {
        summary.warnings.push(
          'CrUX API key (LUME_CRUX_API_KEY) not set; field data may be empty for low-traffic URLs.',
        );
      }
    }
  }

  if (!dryRun) {
    const file = await writeArtifact(repoRoot, date, 'lume-summary.json', summary);
    summary.artifacts['lume-summary.json'] = path.relative(repoRoot, file);
  }

  return summary;
}
