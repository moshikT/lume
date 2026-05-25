import fs from 'node:fs/promises';
import path from 'node:path';
import { TIERS } from './tiers.js';

export class ConfigError extends Error {
  constructor(message, details) {
    super(message);
    this.name = 'ConfigError';
    this.details = details;
  }
}

/**
 * Validate a parsed lume config. Returns the config (with defaults applied) on success,
 * or throws ConfigError on failure.
 */
export function validateConfig(cfg, ctx = {}) {
  const errors = [];

  if (cfg == null || typeof cfg !== 'object') errors.push('config must be an object');
  if (cfg?.version !== 1) errors.push('config.version must be 1');
  if (typeof cfg?.client !== 'string' || !cfg.client) errors.push('config.client must be a non-empty string');
  if (typeof cfg?.tier !== 'string' || !TIERS[cfg.tier]) {
    errors.push(`config.tier must be one of: ${Object.keys(TIERS).join(', ')}`);
  }

  if (cfg?.site == null || typeof cfg.site !== 'object') {
    errors.push('config.site must be an object');
  } else {
    if (typeof cfg.site.name !== 'string' || !cfg.site.name) errors.push('config.site.name required');
    if (typeof cfg.site.base !== 'string' || !/^https?:\/\//.test(cfg.site.base)) {
      errors.push('config.site.base must be a fully-qualified http(s) URL');
    }
    if (!Array.isArray(cfg.site.routes) || cfg.site.routes.length === 0) {
      errors.push('config.site.routes must be a non-empty array of pathnames');
    }
  }

  if (cfg?.schedule != null) {
    if (cfg.schedule.kind !== 'cron') errors.push('config.schedule.kind must be "cron" (only kind supported today)');
    if (typeof cfg.schedule.expr !== 'string') errors.push('config.schedule.expr must be a string');
  }

  if (errors.length) {
    throw new ConfigError(`Invalid lume config${ctx.path ? ` at ${ctx.path}` : ''}`, { errors });
  }

  return applyDefaults(cfg);
}

function applyDefaults(cfg) {
  const tier = TIERS[cfg.tier];
  return {
    ...cfg,
    site: {
      apex: cfg.site.base.replace(/^https?:\/\/www\./, (m) => m.replace('www.', '')),
      keyRoutes: cfg.site.routes.slice(0, 5),
      ...cfg.site,
    },
    schedule: cfg.schedule ?? { kind: 'cron', expr: '0 8 * * *', tz: 'America/Chicago' },
    integrations: cfg.integrations ?? {},
    brain: cfg.brain ?? { provider: 'cursor-cli', model: 'cursor/claude-4.6-sonnet-medium', timeoutSeconds: 600 },
    delivery: cfg.delivery ?? { githubPrs: true, openIssuesOnRegression: true },
    guardrails: {
      leadFlowRegressionGate: tier.features.leadFlowRegressionGate ?? false,
      noAutoMerge: true,
      noRobotsCanonicalChanges: true,
      ...cfg.guardrails,
    },
  };
}

export async function loadConfig(filePath) {
  const absPath = path.resolve(filePath);
  let raw;
  try {
    raw = await fs.readFile(absPath, 'utf8');
  } catch (e) {
    throw new ConfigError(`Could not read config file: ${absPath}`, { cause: e });
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    throw new ConfigError(`Config file is not valid JSON: ${absPath}`, { cause: e });
  }
  return validateConfig(parsed, { path: absPath });
}
