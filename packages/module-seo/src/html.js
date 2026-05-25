/**
 * HTML fetch + parse helpers, ported from seo-geo-agent/measurement/run-daily-audit.mjs.
 *
 * Pure functions where possible so they're trivial to unit-test.
 */

export const AI_BOTS = Object.freeze([
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'ClaudeBot',
  'PerplexityBot',
  'Googlebot',
  'Google-Extended',
  'Bingbot',
  'Applebot',
  'Applebot-Extended',
  'CCBot',
]);

const DEFAULT_UA = 'Mozilla/5.0 Lume audit (https://github.com/moshikT/lume-orchestrator)';

export async function fetchInfo(url, opts = {}) {
  const started = Date.now();
  try {
    const res = await fetch(url, {
      redirect: opts.redirect ?? 'follow',
      headers: { 'user-agent': opts.userAgent || DEFAULT_UA },
      signal: AbortSignal.timeout(opts.timeout ?? 15000),
    });
    const text = await res.text();
    return {
      url,
      ok: res.ok,
      status: res.status,
      finalUrl: res.url,
      ms: Date.now() - started,
      contentType: res.headers.get('content-type') || '',
      len: text.length,
      text,
    };
  } catch (e) {
    return { url, ok: false, error: String(e), ms: Date.now() - started, text: '' };
  }
}

export function strip(html = '') {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchAll(re, s) {
  return [...s.matchAll(re)].map((m) => m[1] || m[0]);
}

export function htmlSummary(info) {
  const h = info.text || '';
  const visible = strip(h);
  const title = (h.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').trim();
  const desc = (
    h.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)/i)?.[1] ||
    h.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i)?.[1] ||
    ''
  ).trim();
  const canonical = (
    h.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']*)/i)?.[1] ||
    h.match(/<link[^>]+href=["']([^"']*)["'][^>]+rel=["']canonical["']/i)?.[1] ||
    ''
  ).trim();
  const robotsMeta = matchAll(/<meta[^>]+name=["']robots["'][^>]+content=["']([^"']*)/gi, h);
  const h1s = matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, h).map(strip);
  const h2s = matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, h)
    .map(strip)
    .slice(0, 12);
  const links = matchAll(/<a[^>]+href=["']([^"'#?]*)/gi, h).filter(Boolean);
  const schemas = matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi, h).map((x) => {
    try {
      const j = JSON.parse(x.trim());
      return Array.isArray(j)
        ? j.map((y) => y['@type']).join(',')
        : j['@type'] || (j['@graph'] ? j['@graph'].map((y) => y['@type']).join(',') : 'unknown');
    } catch {
      return 'parse-error';
    }
  });
  const faqSignals = /FAQ|frequently asked|question/i.test(visible) || schemas.join(' ').includes('FAQ');
  const answerSignals = /(What is|How (to|do|does)|Can I|Why|When|Where|Steps|Requirements)/i.test(visible);

  return {
    status: info.status,
    ok: info.ok,
    finalUrl: info.finalUrl,
    ms: info.ms,
    contentType: info.contentType,
    bytes: info.len,
    visibleChars: visible.length,
    title,
    desc,
    canonical,
    robotsMeta,
    h1s,
    h2s,
    internalLinks: links.filter((x) => x.startsWith('/')).slice(0, 30),
    schemaTypes: schemas,
    faqSignals,
    answerSignals,
    visibleSample: visible.slice(0, 500),
  };
}

export function robotsBotAccess(robots = '', bots = AI_BOTS) {
  const lines = robots
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  const out = {};
  for (const bot of bots) out[bot] = 'no explicit block found';
  let agents = [];
  for (const line of lines) {
    const [rawKey, ...rest] = line.split(':');
    const key = rawKey?.toLowerCase();
    const val = rest.join(':').trim();
    if (key === 'user-agent') agents = [val];
    if (key === 'disallow') {
      for (const agent of agents) {
        for (const bot of bots) {
          if (agent === '*' || agent.toLowerCase() === bot.toLowerCase()) {
            if (val === '/') out[bot] = `blocked by User-agent: ${agent} Disallow: /`;
            else if (val) out[bot] = `partial disallow (${val}) under ${agent}`;
          }
        }
      }
    }
  }
  return out;
}
