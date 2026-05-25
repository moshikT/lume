/**
 * Google API access check (GSC + GA4 Admin) using ADC user OAuth tokens.
 * Ported from seo-geo-agent/measurement/google-api-smoke-check.mjs.
 *
 * Service accounts are explicitly NOT used — the workflow is user-OAuth via
 * `gcloud auth application-default login`. See seo-geo-agent's
 * OPENCLAW_USER_OAUTH_ONLY_INSTRUCTIONS.md for setup.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const GCLOUD_CANDIDATES = [
  process.env.GCLOUD_BIN,
  '/opt/homebrew/bin/gcloud',
  '/usr/local/bin/gcloud',
  `${process.env.HOME || ''}/google-cloud-sdk/bin/gcloud`,
  '/usr/local/Caskroom/google-cloud-sdk/latest/google-cloud-sdk/bin/gcloud',
].filter(Boolean);

function resolveGcloud() {
  for (const p of GCLOUD_CANDIDATES) {
    try {
      if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
    } catch {
      /* skip */
    }
  }
  const w = spawnSync('which', ['gcloud'], { encoding: 'utf8' });
  if (w.status === 0 && w.stdout?.trim()) return w.stdout.trim().split('\n')[0];
  return null;
}

function adcToken(gcloudPath) {
  if (!gcloudPath) return { ok: false, stderr: 'gcloud not found' };
  const r = spawnSync(gcloudPath, ['auth', 'application-default', 'print-access-token'], {
    encoding: 'utf8',
    maxBuffer: 1024 * 1024,
  });
  if (r.status !== 0) return { ok: false, stderr: (r.stderr || '').trim().slice(0, 2000) };
  const t = (r.stdout || '').trim();
  if (!t) return { ok: false, stderr: 'empty_token' };
  return { ok: true, token: t };
}

async function apiGet(url, token) {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  return { url, httpStatus: res.status, ok: res.ok, bodySample: text.slice(0, 400) };
}

async function getTokenInfo(token) {
  const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${token}`, {
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) return { ok: false, status: res.status };
  return { ok: true, data: await res.json() };
}

/**
 * Run the Google API smoke check. Returns the report (no token saved).
 *
 * @param {object} opts
 * @param {string} opts.artifactDate - YYYY-MM-DD label written into the report.
 */
export async function runGoogleApiCheck({ artifactDate }) {
  const gcloudPath = resolveGcloud();

  const report = {
    checked_at: new Date().toISOString(),
    artifact_date: artifactDate,
    environment: process.env.OPENCLAW_AGENT_ENV_LABEL || 'lume runner',
    gcloud_cli: gcloudPath
      ? {
          available: true,
          path: gcloudPath,
          path_source: process.env.GCLOUD_BIN ? 'GCLOUD_BIN' : 'resolved',
        }
      : {
          available: false,
          detail: '`gcloud` not on PATH; install Google Cloud SDK and run `gcloud auth application-default login`.',
        },
    gsc_result: 'not_attempted',
    ga4_admin_result: 'not_attempted',
  };

  let token = null;
  const adc = adcToken(gcloudPath);
  if (adc.ok) {
    token = adc.token;
    report.token = { obtained: true };
    report.token_source = 'application_default_credentials';

    const info = await getTokenInfo(token);
    if (info.ok) {
      report.token_info = info.data;
      const scopes = info.data.scope || '';
      report.has_webmasters_scope = scopes.includes('webmasters.readonly');
      report.has_analytics_scope = scopes.includes('analytics.readonly');
    } else {
      report.token_info = { ok: false, status: info.status };
    }
  } else {
    report.token = { obtained: false, detail: adc.stderr || 'no token source available' };
    report.token_source = 'application_default_credentials_failed';
    report.next_action =
      'Run: gcloud auth application-default login --scopes=https://www.googleapis.com/auth/webmasters.readonly,https://www.googleapis.com/auth/analytics.readonly';
  }

  if (token) {
    try {
      const gsc = await apiGet('https://searchconsole.googleapis.com/webmasters/v3/sites', token);
      report.gsc_result = gsc.ok ? 'ok' : `http_${gsc.httpStatus}`;
      report.gsc_http = gsc.httpStatus;
      if (!gsc.ok) {
        report.gsc_body_sample = gsc.bodySample;
      } else {
        try {
          const j = JSON.parse(gsc.bodySample + (gsc.bodySample.endsWith('}') ? '' : '}'));
          if (j.siteEntry) report.gsc_sites = j.siteEntry.map((s) => s.siteUrl).slice(0, 25);
        } catch {
          /* best-effort parse */
        }
      }
    } catch (e) {
      report.gsc_result = 'error';
      report.gsc_error = String(e);
    }
    try {
      const ga = await apiGet('https://analyticsadmin.googleapis.com/v1beta/accountSummaries', token);
      report.ga4_admin_result = ga.ok ? 'ok' : `http_${ga.httpStatus}`;
      report.ga4_admin_http = ga.httpStatus;
      if (!ga.ok) report.ga4_body_sample = ga.bodySample;
    } catch (e) {
      report.ga4_admin_result = 'error';
      report.ga4_error = String(e);
    }
  }

  return report;
}
