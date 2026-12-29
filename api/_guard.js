// One front door for every API function:
//   - same-site only: changing requests must come from this site (Origin check) and be JSON
//   - small bodies only (16 KB), rejected from the Content-Length before the body is read
//   - rate limits by IP (IPv6 grouped by /64), per function instance
//   - structured JSON logs without personal data, plus optional error reports to Sentry
const crypto = require('crypto');

const MAX_BODY = 16 * 1024;
const ALLOWED = (process.env.ALLOWED_ORIGINS || 'https://healthy-hub-cafe.vercel.app').split(',').map(s => s.trim()).filter(Boolean);

function clientIp(req) {
  const raw = String(req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0] || (req.socket && req.socket.remoteAddress) || '').trim();
  if (raw.includes(':') && !raw.startsWith('::ffff:')) return raw.split(':').slice(0, 4).join(':') + '::/64'; // IPv6 → /64
  return raw.replace(/^::ffff:/, '');
}
const anon = v => v ? crypto.createHash('sha256').update('hh-log:' + v).digest('hex').slice(0, 12) : '';

// Fixed-window counters kept in memory. Vercel keeps warm instances, so this stops floods and
// guessing from one address; the Vercel Firewall rate-limit rule is the second layer at the edge.
const buckets = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.reset <= now) { b = { n: 0, reset: now + windowMs }; buckets.set(key, b); }
  b.n++;
  if (buckets.size > 20000) for (const [k, v] of buckets) if (v.reset <= now) buckets.delete(k);
  return b.n > max ? Math.ceil((b.reset - now) / 1000) : 0;
}

function log(level, event, fields = {}) {
  const line = JSON.stringify({ t: new Date().toISOString(), level, event, ...fields });
  (level === 'error' ? console.error : console.log)(line);
}

// Optional: error reports to Sentry when SENTRY_DSN is set (no SDK needed, no personal data sent)
async function report(err, ctx) {
  // The DSN only allows sending events to this project (it is not a secret); SENTRY_DSN in Vercel overrides it.
  const dsn = process.env.SENTRY_DSN || (process.env.VERCEL_ENV === 'production' ? 'https://c82df00317ad809a465b16c87db06818@o4512681112633344.ingest.us.sentry.io/4512683554635776' : '');
  if (!dsn) return;
  try {
    const u = new URL(dsn), key = u.username, project = u.pathname.replace(/\//g, '');
    const id = crypto.randomBytes(16).toString('hex');
    const ev = { event_id: id, timestamp: Date.now() / 1000, platform: 'node', level: 'error', environment: process.env.VERCEL_ENV || 'dev',
      release: process.env.VERCEL_GIT_COMMIT_SHA || undefined, tags: { fn: ctx.fn, action: ctx.action },
      exception: { values: [{ type: err.name || 'Error', value: String(err.message || err).slice(0, 300), stacktrace: { frames: String(err.stack || '').split('\n').slice(1, 12).reverse().map(l => ({ function: l.trim().slice(0, 200) })) } }] } };
    const body = JSON.stringify({ event_id: id, sent_at: new Date().toISOString(), dsn }) + '\n' + JSON.stringify({ type: 'event' }) + '\n' + JSON.stringify(ev);
    await fetch(`${u.protocol}//${u.host}/api/${project}/envelope/?sentry_key=${key}&sentry_version=7`, { method: 'POST', body, headers: { 'Content-Type': 'application/x-sentry-envelope' }, signal: AbortSignal.timeout(2500) });
  } catch (e) { /* never let monitoring break a request */ }
}

const send = (res, code, obj, extra = {}) => {
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
  res.status(code).json(obj);
};

function originOk(req) {
  const o = String(req.headers.origin || '');
  if (!o) return false;
  if (ALLOWED.includes(o)) return true;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
  if (host && o === 'https://' + host) return true; // preview deployments of this project
  if (process.env.HH_LOCAL_DB && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o)) return true; // local tests only
  return false;
}

// wrap(handler, { name, rate: [max, windowMs], methods, open }) — open: GET-only feeds that skip the Origin check
function wrap(handler, opt = {}) {
  const methods = opt.methods || ['GET', 'POST'];
  const [max, win] = opt.rate || [120, 60e3];
  return async (req, res) => {
    const t0 = Date.now(), ip = clientIp(req), fn = opt.name || 'api';
    const action = String((req.query && req.query.a) || '').slice(0, 20);
    if (!methods.includes(req.method)) return send(res, 405, { error: 'Method not allowed' }, { Allow: methods.join(', ') });
    const wait = limited(fn + ':' + ip, max, win);
    if (wait) { log('warn', 'rate_limited', { fn, action, ip: anon(ip) }); return send(res, 429, { error: 'Too many requests. Please wait a moment and try again.' }, { 'Retry-After': String(wait) }); }
    if (req.method !== 'GET') {
      if (!originOk(req)) { log('warn', 'bad_origin', { fn, action, ip: anon(ip) }); return send(res, 403, { error: 'Requests must come from the Healthy Hub app.' }); }
      if (!/^application\/json\b/i.test(String(req.headers['content-type'] || ''))) return send(res, 415, { error: 'JSON only' });
      const len = Number(req.headers['content-length']);
      if (!Number.isFinite(len)) return send(res, 411, { error: 'Length required' });
      if (len > MAX_BODY) return send(res, 413, { error: 'Request too large' });
    }
    req.ip = ip; req.ipTag = anon(ip);
    req.limit = (k, m, w) => limited(fn + ':' + k + ':' + ip, m, w);
    try {
      if (req.method !== 'GET') { try { void req.body; } catch (e) { return send(res, 400, { error: 'Bad JSON' }); } }
      if (req.method !== 'GET' && (req.body == null || typeof req.body !== 'object' || Array.isArray(req.body))) return send(res, 400, { error: 'Bad request' });
      await handler(req, res);
      log('info', 'request', { fn, action, status: res.statusCode, ms: Date.now() - t0 });
    } catch (e) {
      log('error', 'unhandled', { fn, action, msg: String(e && e.message).slice(0, 200), ms: Date.now() - t0 });
      await report(e, { fn, action });
      if (!res.headersSent) send(res, 500, { error: 'Something went wrong. Please try again.' });
    }
  };
}

module.exports = { wrap, send, log, report, anon, clientIp, limited, originOk, MAX_BODY };

// Cloudflare Turnstile (bot check on ordering). Only enforced when TURNSTILE_SECRET is set in Vercel.
// The token is checked on the server: success, hostname and action must all match.
const turnstileOn = () => !!process.env.TURNSTILE_SECRET;
async function human(req, token, action) {
  if (!turnstileOn()) return true;
  if (typeof token !== 'string' || token.length < 10 || token.length > 2048) return false;
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(5000),
      body: JSON.stringify({ secret: process.env.TURNSTILE_SECRET, response: token, remoteip: req.ip && !req.ip.includes('/') ? req.ip : undefined }) });
    const j = await r.json();
    const hosts = ALLOWED.map(o => o.replace(/^https?:\/\//, '')).concat(String(req.headers['x-forwarded-host'] || req.headers.host || ''));
    return !!(j.success && hosts.includes(j.hostname) && j.action === action);
  } catch (e) { log('error', 'turnstile_unreachable', {}); return false; }
}
module.exports.human = human; module.exports.turnstileOn = turnstileOn;
