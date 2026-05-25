import lighthouse from 'lighthouse';
import * as chromeLauncher from 'chrome-launcher';

/**
 * Lab-data audit for a single URL via Lighthouse.
 *
 * Two execution paths:
 *   1. REMOTE (preferred when LUME_BACKEND_URL + LUME_OIDC_TOKEN are set):
 *      hands the URL to our centralized backend, which runs Google PSI on its
 *      shared API key. Auth is GitHub Actions OIDC. Zero customer setup.
 *      This is the path GitHub Actions runs take by default.
 *   2. LOCAL (fallback): spawns headless Chrome via chrome-launcher and runs
 *      Lighthouse in-process. Used when developing locally outside CI, or in
 *      environments where the backend isn't reachable. Heavy (30–60s/route),
 *      requires Chrome to be installed.
 *
 * Both paths return the same compact summary suitable for the artifact contract.
 *
 * Categories collected: performance, seo, best-practices, accessibility.
 * Metrics collected (from `lhr.audits`): FCP, LCP, TBT, CLS, Speed Index, TTI, TTFB.
 * Opportunities collected: anything with `details.type === 'opportunity'` and savings > 0,
 * sorted by savings descending, top 8.
 *
 * @param {string} url
 * @param {object} [opts]
 * @param {('mobile'|'desktop')} [opts.formFactor='mobile'] — Lighthouse default is mobile.
 * @param {number} [opts.timeoutMs=120000]
 * @param {boolean} [opts.preferLocal=false] — bypass the backend even if env vars are set.
 */
export async function runLighthouse(url, opts = {}) {
  const formFactor = opts.formFactor || 'mobile';
  const timeoutMs = opts.timeoutMs ?? 120000;

  // Backend path. When LUME_BACKEND_URL and LUME_OIDC_TOKEN are both set
  // (which is what the Lume composite action wires up), we delegate to the
  // proxy and never spawn Chrome locally. This is the production path.
  const backendUrl = process.env.LUME_BACKEND_URL;
  const oidcToken = process.env.LUME_OIDC_TOKEN;
  if (!opts.preferLocal && backendUrl && oidcToken) {
    return runLighthouseRemote(url, { formFactor, backendUrl, oidcToken, timeoutMs });
  }

  const chrome = await chromeLauncher.launch({
    chromeFlags: ['--headless=new', '--no-sandbox', '--disable-gpu'],
  });

  try {
    const config = {
      extends: 'lighthouse:default',
      settings: { formFactor, screenEmulation: pickScreenEmulation(formFactor) },
    };
    const flags = {
      logLevel: 'error',
      output: 'json',
      onlyCategories: ['performance', 'seo', 'best-practices', 'accessibility'],
      port: chrome.port,
      maxWaitForLoad: timeoutMs,
    };

    const runnerResult = await lighthouse(url, flags, config);
    const lhr = runnerResult?.lhr;
    if (!lhr) {
      return {
        url,
        formFactor,
        ok: false,
        error: 'Lighthouse returned no result',
      };
    }

    const cats = lhr.categories || {};
    const audits = lhr.audits || {};

    return {
      url,
      finalUrl: lhr.finalDisplayedUrl || lhr.finalUrl || url,
      formFactor,
      ok: true,
      runMs: Date.now() - parseDateSafe(lhr.fetchTime),
      lighthouseVersion: lhr.lighthouseVersion,
      scores: {
        performance: scoreOf(cats.performance),
        seo: scoreOf(cats.seo),
        bestPractices: scoreOf(cats['best-practices']),
        accessibility: scoreOf(cats.accessibility),
      },
      metrics: {
        fcp: numericValue(audits['first-contentful-paint']),
        lcp: numericValue(audits['largest-contentful-paint']),
        tbt: numericValue(audits['total-blocking-time']),
        cls: numericValue(audits['cumulative-layout-shift']),
        speedIndex: numericValue(audits['speed-index']),
        tti: numericValue(audits['interactive']),
        ttfb: numericValue(audits['server-response-time']),
      },
      opportunities: extractOpportunities(audits),
      diagnostics: extractDiagnostics(audits),
    };
  } catch (e) {
    return { url, formFactor, ok: false, error: String(e) };
  } finally {
    try {
      await chrome.kill();
    } catch {
      /* ignore */
    }
  }
}

/**
 * Backend-proxied Lighthouse via /api/v1/measure-speed on apps/web.
 * Returns the same shape as the local Lighthouse path — module callers don't
 * need to know which path produced the result.
 */
async function runLighthouseRemote(url, { formFactor, backendUrl, oidcToken, timeoutMs }) {
  const endpoint = backendUrl.replace(/\/+$/, '') + '/api/v1/measure-speed';
  let res;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'authorization': `Bearer ${oidcToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ url, formFactor }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    return { url, formFactor, ok: false, error: `backend request failed: ${e.message || e}` };
  }
  let body;
  try {
    body = await res.json();
  } catch {
    return { url, formFactor, ok: false, error: `backend returned non-JSON (HTTP ${res.status})` };
  }
  if (!res.ok || !body.ok) {
    return {
      url,
      formFactor,
      ok: false,
      error: body.error || `HTTP ${res.status}`,
      reason: body.reason || null,
    };
  }
  return {
    url: body.url,
    finalUrl: body.finalUrl,
    formFactor: body.formFactor,
    ok: true,
    engine: body.engine || 'psi-v5',
    scores: body.scores || {},
    metrics: body.metrics || {},
    metricsDisplay: body.metricsDisplay || {},
  };
}

function pickScreenEmulation(formFactor) {
  return formFactor === 'desktop'
    ? { mobile: false, width: 1350, height: 940, deviceScaleFactor: 1, disabled: false }
    : { mobile: true, width: 412, height: 823, deviceScaleFactor: 1.75, disabled: false };
}

function scoreOf(cat) {
  if (!cat || cat.score == null) return null;
  return Math.round(cat.score * 100);
}

function numericValue(audit) {
  if (!audit) return null;
  return audit.numericValue ?? null;
}

function parseDateSafe(s) {
  const d = Date.parse(s || '');
  return Number.isFinite(d) ? d : Date.now();
}

function extractOpportunities(audits) {
  return Object.values(audits)
    .filter((a) => a?.details?.type === 'opportunity' && (a.details.overallSavingsMs || 0) > 0)
    .map((a) => ({
      id: a.id,
      title: a.title,
      description: a.description,
      score: a.score,
      savingsMs: a.details.overallSavingsMs || 0,
      savingsBytes: a.details.overallSavingsBytes || 0,
    }))
    .sort((a, b) => b.savingsMs - a.savingsMs)
    .slice(0, 8);
}

function extractDiagnostics(audits) {
  const interesting = [
    'render-blocking-resources',
    'unused-css-rules',
    'unused-javascript',
    'modern-image-formats',
    'efficient-animated-content',
    'uses-text-compression',
    'uses-responsive-images',
    'uses-rel-preconnect',
    'font-display',
    'critical-request-chains',
    'main-thread-tasks',
  ];
  const out = {};
  for (const id of interesting) {
    const a = audits[id];
    if (!a) continue;
    out[id] = { score: a.score, displayValue: a.displayValue || null };
  }
  return out;
}
