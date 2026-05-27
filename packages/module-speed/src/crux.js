/**
 * CrUX (Chrome User Experience Report) — field data from real Chrome users.
 *
 * Three access modes, in order of preference:
 *   1. REMOTE via Lume backend (preferred when LUME_BACKEND_URL + LUME_OIDC_TOKEN
 *      are set, which is what the composite action wires up). Zero customer
 *      setup — the backend holds the API key and rate-limits centrally.
 *   2. CrUX API direct (chromeuxreport.googleapis.com) — needs LUME_CRUX_API_KEY env var.
 *      Used when a customer wants to BYO key.
 *   3. No data — returns ok: false with reason: 'no_api_key' on every record.
 *
 * For small sites without enough Chrome traffic to land in the CrUX dataset, every
 * mode will return ok:false (no_data). That's expected and not an error.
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

  // Backend path. When LUME_BACKEND_URL + LUME_OIDC_TOKEN are set (composite
  // action default) and the customer hasn't BYO'd a key, hit our proxy. The
  // proxy authenticates the runner via OIDC and uses the shared API key.
  const backendUrl = process.env.LUME_BACKEND_URL;
  const oidcToken = process.env.LUME_OIDC_TOKEN;
  if (!apiKey && backendUrl && oidcToken && !opts.preferLocal) {
    return fetchCruxRemote(url, { formFactors, backendUrl, oidcToken });
  }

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

/**
 * Backend-proxied CrUX fetch via /api/v1/measure-crux on apps/web.
 * Same return shape as the direct-API path so callers don't care which is used.
 */
async function fetchCruxRemote(url, { formFactors, backendUrl, oidcToken }) {
  const endpoint = backendUrl.replace(/\/+$/, '') + '/api/v1/measure-crux';
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'authorization': `Bearer ${oidcToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ url, formFactors }),
      signal: AbortSignal.timeout(20000),
    });
    let body = null;
    try {
      body = await res.json();
    } catch {
      /* leave body null */
    }
    if (!res.ok || !body?.ok) {
      // Surface backend errors as per-form-factor failures (same shape the
      // direct path uses when a key is missing), so the runner doesn't crash.
      const reason = body?.reason || body?.error || `http_${res.status}`;
      const ff = {};
      for (const f of formFactors) ff[f] = { ok: false, reason };
      return { url, formFactors: ff, source: null };
    }
    return {
      url: body.url || url,
      formFactors: body.formFactors || {},
      source: body.source || 'backend',
    };
  } catch (e) {
    const reason = `backend_error_${truncate(String(e?.message || e), 80)}`;
    const ff = {};
    for (const f of formFactors) ff[f] = { ok: false, reason };
    return { url, formFactors: ff, source: null };
  }
}
