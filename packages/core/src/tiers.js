/**
 * Lume tier definitions. Each tier maps to a set of enabled modules and feature flags.
 *
 * Tiers are composable: a higher tier strictly includes everything in lower tiers.
 *
 * `modules` is the set of audit modules that run.
 * `features` is the set of optional capabilities (GSC integration, AI fixer, etc).
 */
export const TIERS = Object.freeze({
  'speed-lite': {
    label: 'Speed Lite',
    modules: ['speed'],
    features: { recommendationsOnly: true },
    defaultFrequency: 'weekly',
  },
  'seo-lite': {
    label: 'SEO Lite',
    modules: ['seo'],
    features: { recommendationsOnly: true },
    defaultFrequency: 'weekly',
  },
  'seo-pro': {
    label: 'SEO Pro',
    modules: ['seo'],
    features: { gsc: true, fixer: true, prOpening: true },
    defaultFrequency: 'daily',
  },
  'geo-pro': {
    label: 'GEO Pro',
    modules: ['geo'],
    features: { fixer: true, prOpening: true },
    defaultFrequency: 'daily',
  },
  'full-suite': {
    label: 'Full Suite',
    modules: ['seo', 'geo', 'speed'],
    features: {
      gsc: true,
      ga4: true,
      fixer: true,
      prOpening: true,
      leadFlowRegressionGate: true,
    },
    defaultFrequency: 'daily',
  },
});

export function modulesForTier(tierId) {
  const t = TIERS[tierId];
  if (!t) throw new Error(`Unknown tier: ${tierId}`);
  return t.modules;
}

export function tierIncludes(tierId, featureKey) {
  const t = TIERS[tierId];
  if (!t) return false;
  return Boolean(t.features[featureKey]);
}
