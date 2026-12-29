// Local copy of the live site for tests: static files + every /api function + the headers from vercel.json.
// Razorpay and Cloudflare Turnstile are replaced by fakes, data goes to a temporary JSON file.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), os = require('os');
const ROOT = path.join(__dirname, '..');

function start({ port = 0, gateway = false, turnstile = false, env = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-'));
  Object.assign(process.env, { HH_LOCAL_DB: path.join(dir, 'cafe.json'), SESSION_SECRET: 'test-secret-' + crypto.randomBytes(4).toString('hex'), OWNER_PASSWORD: 'owner-test-pw-long' }, env);
  if (gateway) Object.assign(process.env, { RAZORPAY_KEY_ID: 'rzp_test_FAKE123', RAZORPAY_KEY_SECRET: 'fake_secret_abc', PAYMENT_GATEWAY: 'razorpay' });
  else { delete process.env.RAZORPAY_KEY_ID; delete process.env.RAZORPAY_KEY_SECRET; }
  if (turnstile) Object.assign(process.env, { TURNSTILE_SECRET: 'ts-secret', TURNSTILE_SITE_KEY: 'ts-site' }); else { delete process.env.TURNSTILE_SECRET; delete process.env.TURNSTILE_SITE_KEY; }
  for (const k of Object.keys(require.cache)) if (k.startsWith(path.join(ROOT, 'api'))) delete require.cache[k];

  // fake Razorpay + Turnstile
  const fake = { orders: {}, payments: {} };
  const realFetch = global.__realFetch || (global.__realFetch = global.fetch);
  global.fetch = async (url, opt = {}) => {
    url = String(url);
    const J = (o, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => o });
    if (url.includes('challenges.cloudflare.com')) { const b = JSON.parse(opt.body); return J({ success: b.response === 'good-token', hostname: 'healthy-hub-cafe.vercel.app', action: 'order' }); }
    if (!url.startsWith('https://api.razorpay.com')) return realFetch(url, opt);
    if (url.endsWith('/orders') && opt.method === 'POST') { const b = JSON.parse(opt.body); const id = 'order_T' + crypto.randomBytes(5).toString('hex'); fake.orders[id] = { id, ...b }; return J({ id, amount: b.amount }); }
    let m = url.match(/orders\/(.+)$/); if (m) return J(fake.orders[m[1]] || {}, !!fake.orders[m[1]]);
    m = url.match(/payments\/(.+)$/); if (m) return J(fake.payments[m[1]] || {}, !!fake.payments[m[1]]);
    return J({}, false);
  };
  fake.pay = (orderId, amount) => { const id = 'pay_T' + crypto.randomBytes(5).toString('hex'); fake.payments[id] = { id, order_id: orderId, status: 'captured', amount: amount != null ? amount : fake.orders[orderId].amount, currency: 'INR', method: 'upi' };
    return { id, signature: crypto.createHmac('sha256', 'fake_secret_abc').update(orderId + '|' + id).digest('hex') }; };

  const api = {};
  for (const f of fs.readdirSync(path.join(ROOT, 'api'))) if (!f.startsWith('_')) api['/api/' + f.replace(/\.js$/, '')] = require(path.join(ROOT, 'api', f));
  const vj = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  const rx = src => new RegExp('^' + src.replace(/\(\.\*\)/g, '.*') + '$');
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.txt': 'text/plain' };

  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    for (const h of vj.headers) if (rx(h.source).test(u.pathname)) for (const x of h.headers) res.setHeader(x.key, x.value);
    for (const r of vj.redirects || []) if (new RegExp('^' + r.source + '$').test(u.pathname)) { res.statusCode = 404; return res.end('Not found'); }
    if (api[u.pathname]) {
      let raw = '', size = 0;
      req.on('data', d => { size += d.length; if (size < 1e6) raw += d; });
      req.on('end', () => {
        let parsed, bad = false;
        try { parsed = raw ? JSON.parse(raw) : undefined; } catch (e) { bad = true; }
        Object.defineProperty(req, 'body', { get() { if (bad) throw new Error('Invalid JSON'); return parsed; } });
        req.query = Object.fromEntries(u.searchParams);
        res.status = c => { res.statusCode = c; return res; };
        res.json = o => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
        res.send = b => res.end(b);
        Promise.resolve(api[u.pathname](req, res)).catch(e => { console.error(e); res.statusCode = 500; res.end('err'); });
      });
      return;
    }
    let f = path.join(ROOT, decodeURIComponent(u.pathname === '/' ? 'index.html' : u.pathname));
    if (!f.startsWith(ROOT)) { res.statusCode = 400; return res.end(); }
    if (!path.extname(f) && fs.existsSync(f + '.html')) f += '.html';
    fs.readFile(f, (e, d) => { if (e) { res.statusCode = 404; return res.end('Not found'); } res.setHeader('Content-Type', types[path.extname(f)] || 'application/octet-stream'); res.end(d); });
  });
  return new Promise(ok => server.listen(port, '127.0.0.1', () => ok({ server, url: 'http://127.0.0.1:' + server.address().port, fake, dir, close: () => new Promise(r => server.close(r)) })));
}
module.exports = { start };
if (require.main === module) start({ port: +process.env.PORT || 8791, gateway: process.env.GW === '1' }).then(s => console.log('Test server', s.url));
