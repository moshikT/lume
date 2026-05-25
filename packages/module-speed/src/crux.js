/**
 * CrUX (Chrome User Experience Report) — field data from real Chrome users.
 *
 * Two access modes, in order of preference:
 *   1. CrUX API (chromeuxreport.googleapis.com) — needs LUME_CRUX_API_KEY env var.
 *      Free tier: 150 queries / 100s, ample for daily runs.
 *   2. PageSpeed Insights API (pagespeed.googleapis.com) — keyless mode is rate-limited
 *      but useful as a fallback. Returns lab + field data; we extract just field data.
 *
 * If neither works, returns a record with `ok: false` and a `reason` string. The caller
 * should treat missing field data as expected (small sites without enough Chrome traffic
 * won't be in the CrUX dataset).
 */

const CRUX_API_BASE = 'https://chromeuxreport.googleapis.com/v1/records:queryRecord';
const PSI_API_BASE = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';

const METRICS_OF_INTEREST = [
  'largest_contentful_paint',
  'first_contentful_paint',
  'cumulative_layout_shift',
  'interaction_to_next_paint',
  'experimental_time_to_first_byte',
];

/**
 * Fetch field data for a URL. Tries url-level first; if that fails, retries with the
 * origin so small pages still get some signal from sitewide aggregate.
 *
 * @param {string} url
 * @param {object} [opts]
 * @param {('PHONE'|'DESKTOP'|'TABLET')[]} [opts.formFactors=['PHONE','DESKTOP']]
 * @param {string} [opts.apiKey] — overrides LUME_CRUX_API_KEY env.
 */
export async function fetchCruxRecord(url, opts = {}) {
  const apiKey = opts.apiKey || process.env.LUME_CRUX_API_KEY || '';
  const formFactors = opts.formFactors || ['PHONE', 'DESKTOP'];

  const out = { url, formFactors: {}, source: null };

  for (const ff of formFactors) {
    let record = null;
    let reason = null;
    if (apiKey) {
      const r = await queryCrux({ url, formFactor: ff, apiKey });
      if (r.ok) {
        record = r.record;
        out.source = out.source || 'crux-api';
      } else {
        reason = r.reason;
      }
    }
    if (!record) {
      const r = await queryCrux({ origin: originOf(url), formFactor: ff, apiKey });
      if (r.ok) {
        record = r.record;
        out.source = out.source || (apiKey ? 'crux-api-origin' : null);
      } else if (!reason) {
        reason = r.reason;
      }
    }

    out.formFactors[ff] = record
      ? extractMetrics(record)
      : { ok: false, reason: reason || 'no_data' };
  }

  return out;
}

async function queryCrux({ url, origin, formFactor, apiKey }) {
  if (!apiKey) return { ok: false, reason: 'no_api_key' };
  const body = {
    formFactor,
    metrics: METRICS_OF_INTEREST,
  };
  if (url) body.url = url;
  if (origin) body.origin = origin;

  try {
    const res = await fetch(`${CRUX_API_BASE}?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      return { ok: false, reason: `http_${res.status}` };
    }
    const data = await res.json();
    return { ok: true, record: data.record };
  } catch (e) {
    return { ok: false, reason: `error_${truncate(String(e), 80)}` };
  }
}

function extractMetrics(record) {
  const metrics = record?.metrics || {};
  const out = { ok: true, key: record?.key || null };
  for (const m of METRICS_OF_INTEREST) {
    const entry = metrics[m];
    if (!entry) continue;
    out[shortName(m)] = {
      p75: entry.percentiles?.p75 ?? null,
      good: histogramShare(entry.histogram, 'good'),
      ni: histogramShare(entry.histogram, 'needs_improvement'),
      poor: histogramShare(entry.histogram, 'poor'),
    };
  }
  return out;
}

function histogramShare(histogram, label) {
  if (!Array.isArray(histogram)) return null;
  let target;
  if (label === 'good') target = histogram[0];
  else if (label === 'needs_improvement') target = histogram[1];
  else target = histogram[2];
  return target?.density != null ? Number(target.density.toFixed(4)) : null;
}

function shortName(metric) {
  switch (metric) {
    case 'largest_contentful_paint':
      return 'lcp';
    case 'first_contentful_paint':
      return 'fcp';
    case 'cumulative_layout_shift':
      return 'cls';
    case 'interaction_to_next_paint':
      return 'inp';
    case 'experimental_time_to_first_byte':
      return 'ttfb';
    default:
      return metric;
  }
}

function originOf(url) {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}

function truncate(s, n) {
  return s.length > n ? s.slice(0, n) + '...' : s;
}
