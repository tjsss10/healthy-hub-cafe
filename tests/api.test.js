// Security and business-rule tests. Run: npm test   (node:test, no extra packages)
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { start } = require('./server');

let S, auth, P, db;
function client(origin) {
  const jar = {};
  const call = async (p, { method = 'GET', body, headers = {}, raw } = {}) => {
    const h = { ...headers };
    if (method !== 'GET') { h['Content-Type'] = h['Content-Type'] || 'application/json'; if (origin !== null) h.Origin = h.Origin || origin || S.url; }
    const ck = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
    if (ck) h.Cookie = ck;
    const r = await fetch(S.url + p, { method, headers: h, body: raw != null ? raw : body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual' });
    for (const c of r.headers.getSetCookie ? r.headers.getSetCookie() : []) { const [kv] = c.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i), v = kv.slice(i + 1); if (v) jar[k] = v; else delete jar[k]; }
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch (e) {}
    return { status: r.status, json, text, headers: r.headers, cookies: r.headers.getSetCookie ? r.headers.getSetCookie() : [] };
  };
  return { call, jar };
}
async function ownerLogin(c, code) {
  const r1 = await c.call('/api/owner?a=login', { method: 'POST', body: { password: 'owner-test-pw-long' } });
  assert.equal(r1.status, 200);
  if (r1.json.step === 'setup') {
    const step = Math.floor(Date.now() / 30e3);
    const r2 = await c.call('/api/owner?a=login-code', { method: 'POST', body: { ticket: r1.json.ticket, code: auth.hotp(r1.json.secret, step) } });
    assert.equal(r2.status, 200); global.__totp = r1.json.secret; global.__recovery = r2.json.recovery; return r2;
  }
  const r2 = await c.call('/api/owner?a=login-code', { method: 'POST', body: { ticket: r1.json.ticket, code: code || auth.hotp(global.__totp, Math.floor(Date.now() / 30e3) + 1) } });
  return r2;
}

before(async () => { S = await start({ gateway: true }); auth = require('../api/_auth'); P = require('../api/_pass'); db = require('../api/_db'); });
after(async () => { await S.close(); });

describe('security headers (vercel.json)', () => {
  test('every page has CSP, HSTS, framing and sniffing protection', async () => {
    const r = await client().call('/');
    const csp = r.headers.get('content-security-policy');
    assert.match(csp, /default-src 'self'/); assert.match(csp, /script-src 'self'/); assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/);
    assert.match(csp, /frame-ancestors 'none'/); assert.match(csp, /object-src 'none'/);
    assert.equal(r.headers.get('strict-transport-security'), 'max-age=31536000; includeSubDomains');
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(r.headers.get('referrer-policy')); assert.ok(r.headers.get('permissions-policy')); assert.ok(r.headers.get('cross-origin-opener-policy'));
  });
  test('no inline scripts or inline event handlers in any page', () => {
    for (const f of ['index.html', 'owner.html', 'kitchen.html']) {
      const html = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
      assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i, f + ' has an inline <script>');
      assert.doesNotMatch(html, /\son[a-z]+\s*=\s*["']/i, f + ' has an inline event handler');
      assert.doesNotMatch(html, /fonts\.googleapis|fonts\.gstatic/, f + ' loads Google Fonts');
    }
  });
  test('scanner paths are blocked', async () => {
    for (const p of ['/.env', '/.git/config', '/wp-login.php', '/index.php', '/package.json', '/phpmyadmin/']) assert.equal((await client().call(p)).status, 404, p);
  });
  test('security.txt is published', async () => { const r = await client().call('/.well-known/security.txt'); assert.equal(r.status, 200); assert.match(r.text, /^Contact: /m); assert.match(r.text, /^Expires: /m); });
});

describe('request guard', () => {
  test('changing requests from another site are refused (CSRF)', async () => {
    assert.equal((await client('https://evil.example').call('/api/member?a=login', { method: 'POST', body: { phone: '9999999999', pin: '1234' } })).status, 403);
    assert.equal((await client(null).call('/api/order', { method: 'POST', body: {} })).status, 403);
  });
  test('JSON only, bad JSON and large bodies refused', async () => {
    const c = client();
    assert.equal((await c.call('/api/order', { method: 'POST', raw: 'a=1', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })).status, 415);
    assert.equal((await c.call('/api/order', { method: 'POST', raw: '{bad' })).status, 400);
    assert.equal((await c.call('/api/order', { method: 'POST', raw: JSON.stringify({ x: 'a'.repeat(20000) }) })).status, 413);
    assert.equal((await c.call('/api/order', { method: 'PUT', body: {} })).status, 405);
  });
  test('rate limit answers 429 with Retry-After', async () => {
    const c = client(); let last;
    for (let i = 0; i < 70; i++) last = await c.call('/api/pay-config');
    assert.equal(last.status, 429); assert.ok(Number(last.headers.get('retry-after')) > 0);
  });
});

describe('owner login: password + authenticator, server-side sessions', () => {
  test('wrong password refused; dashboard needs a session', async () => {
    const c = client();
    assert.equal((await c.call('/api/owner?a=login', { method: 'POST', body: { password: 'nope' } })).status, 401);
    assert.equal((await c.call('/api/owner?a=data')).status, 401);
  });
  test('first login sets up the authenticator; cookie is __Host-, HttpOnly, Secure, SameSite=Strict', async () => {
    const c = client();
    const r = await ownerLogin(c);
    assert.equal(r.json.recovery.length, 6);
    const ck = r.cookies.find(x => x.startsWith('__Host-hh_o='));
    assert.ok(ck); for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) assert.ok(ck.includes(flag), flag);
    assert.doesNotMatch(ck, /Domain=/i);
    assert.equal((await c.call('/api/owner?a=data')).status, 200);
    global.__owner = c;
  });
  test('password alone is not enough; a wrong code is refused; a code cannot be reused', async () => {
    const c = client();
    const r1 = await c.call('/api/owner?a=login', { method: 'POST', body: { password: 'owner-test-pw-long' } });
    assert.equal(r1.json.step, 'code'); assert.equal(r1.cookies.length, 0);
    assert.equal((await c.call('/api/owner?a=login-code', { method: 'POST', body: { ticket: r1.json.ticket, code: '000000' } })).status, 401);
    assert.equal((await c.call('/api/owner?a=login-code', { method: 'POST', body: { ticket: 'forged.ticket', code: '123456' } })).status, 401);
    assert.equal((await c.call('/api/owner?a=data')).status, 401);
    // one fixed code, used twice: the second use must fail (no matter when the 30-second window ticks over)
    const code = auth.hotp(global.__totp, Math.floor(Date.now() / 30e3) + 1);
    const ok = await ownerLogin(c, code); assert.equal(ok.status, 200);
    const again = await ownerLogin(client(), code); assert.equal(again.status, 401, 'same time-step code used twice');
  });
  test('recovery code works once', async () => {
    const code = global.__recovery[0];
    const c = client(); assert.equal((await ownerLogin(c, code)).status, 200);
    assert.equal((await ownerLogin(client(), code)).status, 401);
  });
  test('the data file stores only session hashes, never the token', async () => {
    const d = JSON.parse(fs.readFileSync(process.env.HH_LOCAL_DB, 'utf8'));
    const tok = global.__owner.jar['__Host-hh_o'];
    assert.ok(!JSON.stringify(d).includes(tok));
    assert.ok(d.sessions[auth.sha(tok)]);
    assert.ok(!JSON.stringify(d.ownerMfa).includes(global.__totp), 'authenticator secret is encrypted');
  });
  test('forged cookies do not work', async () => {
    const c = client(); c.jar['__Host-hh_o'] = 'A'.repeat(43);
    assert.equal((await c.call('/api/owner?a=data')).status, 401);
  });
  test('backup download has no sessions or authenticator secret', async () => {
    const r = await global.__owner.call('/api/owner?a=backup');
    assert.equal(r.status, 200); assert.equal(r.json.kind, 'healthy-hub-backup');
    assert.ok(!('sessions' in r.json.main) && !('ownerMfa' in r.json.main));
  });
});

describe('members: PINs, sessions, ownership, pass rules', () => {
  let pin;
  test('owner adds a member; PIN is peppered + salted scrypt', async () => {
    const r = await global.__owner.call('/api/owner?a=member-add', { method: 'POST', body: { name: 'Test <img src=x onerror=alert(1)> Member', phone: '98765 43210', plan: 'nonveg', paid: 5500 } });
    assert.equal(r.status, 200); pin = r.json.pin; assert.match(pin, /^\d{4}$/);
    assert.doesNotMatch(r.json.member.name, /[<>]/, 'markup stripped from names');
    const m = JSON.parse(fs.readFileSync(process.env.HH_LOCAL_DB, 'utf8')).members['9876543210'];
    assert.equal(m.pinV, 2); assert.ok(m.pinSalt.length >= 32); assert.ok(!JSON.stringify(m).includes(pin));
  });
  test('same answer for unknown number and wrong PIN', async () => {
    const a = await client().call('/api/member?a=login', { method: 'POST', body: { phone: '9000000000', pin: '1111' } });
    const b = await client().call('/api/member?a=login', { method: 'POST', body: { phone: '9876543210', pin: pin === '1111' ? '2222' : '1111' } });
    assert.equal(a.status, 401); assert.equal(b.status, 401); assert.equal(a.json.error, b.json.error);
  });
  test('login sets an HttpOnly cookie; the member is taken from the session, not the request', async () => {
    const c = client();
    const r = await c.call('/api/member?a=login', { method: 'POST', body: { phone: '9876543210', pin } });
    assert.equal(r.status, 200); assert.ok(c.jar['__Host-hh_m']); assert.ok(!r.text.includes(c.jar['__Host-hh_m']));
    const me = await c.call('/api/member?a=me'); assert.equal(me.status, 200); assert.equal(me.json.member.phone, '9876543210');
    global.__mem = c;
  });
  test('pass rules: fish refused, 1 per order, 2 per day, extras paid first', async () => {
    const c = global.__mem;
    assert.equal((await c.call('/api/member?a=redeem', { method: 'POST', body: { n: 26 } })).status, 400, 'fish');
    assert.equal((await c.call('/api/member?a=redeem', { method: 'POST', body: { n: 6, extras: [{ id: 'A1', qty: 2 }] } })).status, 402, 'extras must be paid first');
    assert.equal((await c.call('/api/member?a=redeem', { method: 'POST', body: { n: 6 } })).status, 200);
    assert.equal((await c.call('/api/member?a=redeem', { method: 'POST', body: { n: 7 } })).status, 200);
    assert.equal((await c.call('/api/member?a=redeem', { method: 'POST', body: { n: 8 } })).status, 429, 'daily limit');
  });
  test('parallel redeems never pass the daily limit (transactions)', async () => {
    const r = await global.__owner.call('/api/owner?a=member-add', { method: 'POST', body: { name: 'Race Test', phone: '9123456780', plan: 'veg', pin: '4321' } });
    assert.equal(r.status, 200);
    const c = client(); await c.call('/api/member?a=login', { method: 'POST', body: { phone: '9123456780', pin: '4321' } });
    const all = await Promise.all([1, 2, 3, 4, 5].map(() => c.call('/api/member?a=redeem', { method: 'POST', body: { n: 1 } })));
    assert.equal(all.filter(x => x.status === 200).length, 2);
  });
  test('extras paid online: signature, amount and replay checks', async () => {
    const c = global.__mem;
    // a fresh day for this member: move their meals to yesterday
    const f = process.env.HH_LOCAL_DB, d = JSON.parse(fs.readFileSync(f, 'utf8'));
    d.meals.forEach(x => { if (x.phone === '9876543210') x.day = '2000-01-01'; }); fs.writeFileSync(f, JSON.stringify(d));
    const o = await c.call('/api/member?a=extras-order', { method: 'POST', body: { n: 6, extras: [{ id: 'A1', qty: 2 }] } });
    assert.equal(o.status, 200); assert.equal(o.json.amount, 8000);
    const bad = await c.call('/api/member?a=redeem', { method: 'POST', body: { payment: { orderId: o.json.orderId, paymentId: 'pay_FAKE12345', signature: 'a'.repeat(64) } } });
    assert.equal(bad.status, 400);
    const p = S.fake.pay(o.json.orderId);
    const ok = await c.call('/api/member?a=redeem', { method: 'POST', body: { payment: { orderId: o.json.orderId, paymentId: p.id, signature: p.signature } } });
    assert.equal(ok.status, 200); assert.equal(ok.json.meal.extrasStatus, 'paid-online');
    const replay = await c.call('/api/member?a=redeem', { method: 'POST', body: { payment: { orderId: o.json.orderId, paymentId: p.id, signature: p.signature } } });
    assert.equal(replay.status, 409);
    const o2 = await c.call('/api/member?a=extras-order', { method: 'POST', body: { n: 6, extras: [{ id: 'A1', qty: 1 }] } });
    const p2 = S.fake.pay(o2.json.orderId, 100); // paid less than asked
    assert.equal((await c.call('/api/member?a=redeem', { method: 'POST', body: { payment: { orderId: o2.json.orderId, paymentId: p2.id, signature: p2.signature } } })).status, 400);
  });
  test('5 wrong PINs lock the account', async () => {
    const c = client();
    for (let i = 0; i < 5; i++) await c.call('/api/member?a=login', { method: 'POST', body: { phone: '9123456780', pin: '0000' } });
    assert.equal((await c.call('/api/member?a=login', { method: 'POST', body: { phone: '9123456780', pin: '4321' } })).status, 429);
  });
  test('PIN reset logs the member out everywhere', async () => {
    const r = await global.__owner.call('/api/owner?a=reset-pin', { method: 'POST', body: { phone: '9876543210' } });
    assert.equal(r.status, 200);
    assert.equal((await global.__mem.call('/api/member?a=me')).status, 401);
  });
  test('member removal erases personal data', async () => {
    assert.equal((await global.__owner.call('/api/owner?a=member-delete', { method: 'POST', body: { phone: '9123456780' } })).status, 200);
    const txt = fs.readFileSync(process.env.HH_LOCAL_DB, 'utf8');
    assert.ok(!txt.includes('9123456780') && !txt.includes('Race Test'));
  });
  test('member cookie cannot open the owner dashboard', async () => {
    const c = client();
    await c.call('/api/member?a=login', { method: 'POST', body: { phone: '9876543210', pin: '9999' } });
    c.jar['__Host-hh_o'] = c.jar['__Host-hh_m'] || 'x'.repeat(43);
    assert.equal((await c.call('/api/owner?a=data')).status, 401);
  });
});

describe('payments and orders: prices on the server', () => {
  test('pay-order totals come from the menu, custom plates from their build', async () => {
    const c = client();
    const r = await c.call('/api/pay-order', { method: 'POST', body: { ref: 'T1', name: 'A', lines: [{ n: 1, qty: 2, price: 1 }, { custom: true, price: 1, qty: 1, build: { protein: 'chicken', grams: 200, style: 'tikka', carb: 'plain', carbAmt: 75, sides: ['veg', 'salad'], amt: { veg: 100, salad: 100 } } }] } });
    assert.equal(r.status, 200);
    const H = require('../api/_lib').menu();
    const want = H.meals.find(m => m.n === 1).price * 2 + H.calcCustom(H.validBuild({ protein: 'chicken', grams: 200, style: 'tikka', carb: 'plain', carbAmt: 75, sides: ['veg', 'salad'], amt: { veg: 100, salad: 100 } })).price;
    assert.equal(r.json.total, want);
    const bad = await c.call('/api/pay-order', { method: 'POST', body: { ref: 'T2', name: 'A', lines: [{ custom: true, price: 1, qty: 1, build: { protein: 'chicken', grams: 7, style: 'tikka', carb: 'plain', carbAmt: 75, sides: [] } }] } });
    assert.equal(bad.status, 400, 'made-up portion refused');
  });
  test('orders are re-priced, de-duplicated by ref, and "paid online" needs a real matching payment', async () => {
    const c = client();
    const body = { ref: 'HH-77', name: 'Asha', branch: 'Amanora (Velox Fitness)', mode: 'pickup', lines: [{ n: 6, qty: 1 }], pay: 'online', payId: 'pay_NOTREAL01' };
    const r1 = await c.call('/api/order', { method: 'POST', body });
    assert.equal(r1.status, 200);
    const r2 = await c.call('/api/order', { method: 'POST', body: { ...body, lines: [{ n: 6, qty: 2 }] } });
    assert.equal(r2.json.id, r1.json.id, 'same ref updates the same order');
    const f = process.env.HH_LOCAL_DB.replace(/\.json$/, '') + '.orders-' + P.today().slice(0, 7) + '.json';
    const o = JSON.parse(fs.readFileSync(f, 'utf8')).orders;
    assert.equal(o.length, 1); assert.equal(o[0].pay, 'upi', 'fake payment id is not trusted');
    const H = require('../api/_lib').menu();
    assert.equal(o[0].total, H.meals.find(m => m.n === 6).price * 2);
    // a real payment for the wrong amount is not trusted either
    const po = await c.call('/api/pay-order', { method: 'POST', body: { ref: 'HH-78', name: 'Ravi', lines: [{ n: 1, qty: 1 }] } });
    const p = S.fake.pay(po.json.orderId, 100);
    await c.call('/api/order', { method: 'POST', body: { ref: 'HH-78', name: 'Ravi', lines: [{ n: 1, qty: 1 }], pay: 'online', payId: p.id } });
    const p2 = S.fake.pay(po.json.orderId);
    await c.call('/api/order', { method: 'POST', body: { ref: 'HH-79', name: 'Meera', lines: [{ n: 1, qty: 1 }], pay: 'online', payId: p2.id } });
    const o2 = JSON.parse(fs.readFileSync(f, 'utf8')).orders;
    assert.equal(o2.find(x => x.ref === 'HH-78').pay, 'upi'); assert.equal(o2.find(x => x.ref === 'HH-79').pay, 'online');
    const reuse = await c.call('/api/order', { method: 'POST', body: { ref: 'HH-80', name: 'Kiran', lines: [{ n: 1, qty: 1 }], pay: 'online', payId: p2.id } });
    assert.equal(reuse.status, 409, 'one payment cannot pay two orders');
  });
  test('pay-verify checks the signature in constant time and the amount with Razorpay', async () => {
    const c = client();
    const po = await c.call('/api/pay-order', { method: 'POST', body: { ref: 'HH-81', name: 'Z', lines: [{ n: 1, qty: 1 }] } });
    const p = S.fake.pay(po.json.orderId);
    assert.equal((await c.call('/api/pay-verify', { method: 'POST', body: { orderId: po.json.orderId, paymentId: p.id, signature: p.signature.replace(/.$/, '0') } })).status, 400);
    assert.equal((await c.call('/api/pay-verify', { method: 'POST', body: { orderId: po.json.orderId, paymentId: p.id, signature: p.signature } })).json.ok, true);
  });
});

describe('Excel feed', () => {
  test('needs the private key or the owner session; formulas from data are neutralised', async () => {
    assert.equal((await client().call('/api/sheet?f=csv&tab=members')).status, 401);
    const d = (await global.__owner.call('/api/owner?a=data')).json;
    await global.__owner.call('/api/owner?a=member-add', { method: 'POST', body: { name: '=HYPERLINK("http://evil")', phone: '9000011111', plan: 'veg' } });
    const r = await client().call('/api/sheet?f=csv&tab=members&k=' + d.feedKey);
    assert.equal(r.status, 200); assert.ok(!/(^|,)=HYPERLINK/m.test(r.text));
    const rot = await global.__owner.call('/api/owner?a=feed-rotate', { method: 'POST', body: {} });
    assert.equal((await client().call('/api/sheet?f=csv&k=' + d.feedKey)).status, 401, 'old link stops working');
    assert.equal((await client().call('/api/sheet?f=csv&k=' + rot.json.feedKey)).status, 200);
  });
});

describe('backups', () => {
  test('backup, wipe, restore gives back the same data (restore test)', async () => {
    const before = JSON.parse(fs.readFileSync(process.env.HH_LOCAL_DB, 'utf8'));
    assert.equal((await client().call('/api/backup')).status, 401, 'random visitors cannot start a backup');
    const cron = { headers: { 'user-agent': 'vercel-cron/1.0' } };
    const r = await client().call('/api/backup', cron);
    assert.equal(r.status, 200); assert.ok(r.json.path);
    const snap = JSON.parse(fs.readFileSync(path.join(S.dir, 'cafe.' + r.json.path.split('/').pop()), 'utf8'));
    assert.ok(!('sessions' in snap.main));
    assert.equal((await client().call('/api/backup', cron)).json.skipped, 'recent', 'cannot be spammed');
    await db.update(d => { d.members = {}; d.meals = []; });
    await db.restore(snap);
    const now = JSON.parse(fs.readFileSync(process.env.HH_LOCAL_DB, 'utf8'));
    assert.deepEqual(Object.keys(now.members).sort(), Object.keys(before.members).sort());
    assert.equal(now.meals.length, before.meals.length);
    assert.ok(Object.keys(now.sessions).length > 0, 'logins kept after restore');
  });
});

describe('owner can cancel fake or test orders', () => {
  test('cancelled order stays listed, leaves totals, cannot be marked paid, can be restored', async () => {
    const c = client();
    const o = await c.call('/api/order', { method: 'POST', body: { ref: 'CNX1', name: 'Fake order', lines: [{ n: 1, qty: 2 }], pay: 'counter' } });
    assert.equal(o.status, 200);
    const own = global.__owner;
    const before = (await own.call('/api/owner?a=data')).json.orders.filter(x => x.status !== 'cancelled').length;
    const x = await own.call('/api/owner?a=order-cancel', { method: 'POST', body: { id: o.json.id } });
    assert.equal(x.status, 200); assert.equal(x.json.order.status, 'cancelled');
    assert.equal((await own.call('/api/owner?a=order-paid', { method: 'POST', body: { id: o.json.id, paid: true } })).status, 409);
    const d = (await own.call('/api/owner?a=data')).json;
    assert.equal(d.orders.filter(x => x.status !== 'cancelled').length, before - 1);
    const csv = (await own.call('/api/sheet?f=csv&tab=orders')).text;
    assert.match(csv, /CANCELLED/);
    assert.equal((await c.call('/api/owner?a=order-cancel', { method: 'POST', body: { id: o.json.id } })).status, 401, 'customers cannot cancel');
    const r = await own.call('/api/owner?a=order-cancel', { method: 'POST', body: { id: o.json.id, cancel: false } });
    assert.equal(r.json.order.status, 'open');
  });
});

describe('Excel link safety', () => {
  test('uses are logged by app, link can be switched off, phones can be hidden, new link clears the log', async () => {
    const own = global.__owner;
    const key = (await own.call('/api/owner?a=data')).json.feedKey;
    const xl = client(), hx = { headers: { 'user-agent': 'Microsoft.Data.Mashup (https://go.microsoft.com/fwlink/?LinkID=304225)', 'x-real-ip': '10.9.9.9' } };
    const r = await xl.call('/api/sheet?f=csv&tab=members&k=' + key, hx);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('x-robots-tag'), 'noindex, nofollow'); assert.match(r.headers.get('cache-control'), /no-store/);
    const phone = (r.text.match(/\b9\d{9}\b/) || [])[0]; assert.ok(phone, 'full phone shown by default');
    let d = (await own.call('/api/owner?a=data')).json;
    assert.equal(d.feedLog[0].app, 'Excel'); assert.ok(!d.feedLog[0].ip.includes('10.9'), 'address is stored coded');
    assert.equal((await own.call('/api/owner?a=feed-settings', { method: 'POST', body: { mask: true } })).json.feedMask, true);
    const m = await xl.call('/api/sheet?f=csv&tab=members&k=' + key, hx);
    assert.ok(!m.text.includes(phone)); assert.ok(m.text.includes(phone.slice(0, 2) + 'xxxxx' + phone.slice(-3)));
    assert.ok((await own.call('/api/sheet?f=csv&tab=members')).text.includes(phone), 'the owner still sees full numbers');
    await own.call('/api/owner?a=feed-settings', { method: 'POST', body: { off: true } });
    assert.equal((await xl.call('/api/sheet?f=csv&k=' + key, hx)).status, 403);
    assert.equal((await own.call('/api/sheet?f=csv')).status, 200, 'owner download still works');
    await own.call('/api/owner?a=feed-settings', { method: 'POST', body: { off: false, mask: false } });
    assert.equal((await client().call('/api/owner?a=feed-settings', { method: 'POST', body: { off: true } })).status, 401);
    const rot = await own.call('/api/owner?a=feed-rotate', { method: 'POST', body: {} });
    assert.equal((await own.call('/api/owner?a=data')).json.feedLog.length, 0);
    assert.equal((await xl.call('/api/sheet?f=csv&k=' + key, hx)).status, 401, 'old link stops');
    assert.equal((await xl.call('/api/sheet?f=csv&k=' + rot.json.feedKey, hx)).status, 200);
  });
});

describe('owner lockout and password change', () => {
  test('wrong passwords lock only the device that made them', async () => {
    const bad = client(), ip = { 'x-real-ip': '10.66.66.66' };
    for (let i = 0; i < 5; i++) assert.equal((await bad.call('/api/owner?a=login', { method: 'POST', body: { password: 'nope-' + i }, headers: ip })).status, 401);
    assert.equal((await bad.call('/api/owner?a=login', { method: 'POST', body: { password: 'owner-test-pw-long' }, headers: ip })).status, 429, 'attacker device locked');
    const me = await client().call('/api/owner?a=login', { method: 'POST', body: { password: 'owner-test-pw-long' }, headers: { 'x-real-ip': '10.1.2.3' } });
    assert.equal(me.status, 200, 'owner on another device can still log in');
  });
  test('change password: needs the current one, 10+ characters, logs out other devices, not in backups', async () => {
    const own = global.__owner, other = client();
    assert.equal((await ownerLogin(other, global.__recovery[1])).status, 200);
    assert.equal((await own.call('/api/owner?a=change-password', { method: 'POST', body: { current: 'wrong-current-pw', next: 'brand-new-pass-123' } })).status, 401);
    assert.equal((await own.call('/api/owner?a=change-password', { method: 'POST', body: { current: 'owner-test-pw-long', next: 'short' } })).status, 400);
    const ok = await own.call('/api/owner?a=change-password', { method: 'POST', body: { current: 'owner-test-pw-long', next: 'brand-new-pass-123' } });
    assert.equal(ok.status, 200);
    assert.equal((await own.call('/api/owner?a=data')).status, 200, 'this device stays logged in');
    assert.ok((await own.call('/api/owner?a=data')).json.pwChanged > 0);
    assert.equal((await other.call('/api/owner?a=data')).status, 401, 'other devices logged out');
    assert.equal((await client().call('/api/owner?a=login', { method: 'POST', body: { password: 'owner-test-pw-long' }, headers: { 'x-real-ip': '10.7.7.1' } })).status, 401, 'old password stops working');
    assert.equal((await client().call('/api/owner?a=login', { method: 'POST', body: { password: 'brand-new-pass-123' }, headers: { 'x-real-ip': '10.7.7.2' } })).status, 200);
    const d = JSON.parse(fs.readFileSync(process.env.HH_LOCAL_DB, 'utf8'));
    assert.ok(!JSON.stringify(d).includes('brand-new-pass-123'), 'password not stored in plain text');
    const bk = await own.call('/api/owner?a=backup'); assert.ok(!('ownerPw' in bk.json.main));
  });
});

describe('order alerts (web push)', () => {
  const goodSub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc123:XYZ_test-endpoint', keys: { p256dh: 'B' + 'x'.repeat(86), auth: 'a'.repeat(22) } };
  test('only the owner can add a phone, and only real push services are accepted', async () => {
    const own = global.__owner;
    assert.equal((await client().call('/api/owner?a=push-subscribe', { method: 'POST', body: { sub: goodSub } })).status, 401);
    for (const endpoint of ['https://evil.example.com/x', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://169.254.169.254/latest', 'https://fcm.googleapis.com.evil.com/x'])
      assert.equal((await own.call('/api/owner?a=push-subscribe', { method: 'POST', body: { sub: { ...goodSub, endpoint } } })).status, 400, endpoint);
    const r = await own.call('/api/owner?a=push-subscribe', { method: 'POST', body: { sub: goodSub, label: 'Android <b>phone</b>' } });
    assert.equal(r.status, 200);
    const d = (await own.call('/api/owner?a=data')).json;
    assert.match(d.pushKey, /^[\w-]{80,90}$/, 'public key for the browser');
    assert.equal(d.pushDevices.length, 1); assert.ok(!d.pushDevices[0].label.includes('<'));
    assert.ok(!JSON.stringify(d).includes(goodSub.keys.auth), 'push secrets never sent back');
    const bk = await own.call('/api/owner?a=backup'); assert.ok(!('pushSubs' in bk.json.main));
  });
  test('a new order alerts every phone once; an update of the same order does not; dead phones are removed', async () => {
    const push = require('../api/_push'), real = push.send, calls = [];
    push.send = async (subs, payload) => { calls.push({ n: Object.keys(subs).length, payload }); return Object.keys(subs).filter(() => payload.title.includes('999')); };
    try {
      const body = { ref: 'AL1', name: 'Neha', lines: [{ n: 1, qty: 2 }], pay: 'counter', mode: 'pickup', branch: 'Amanora (Velox Fitness)' };
      const c = client();
      assert.equal((await c.call('/api/order', { method: 'POST', body })).status, 200);
      assert.equal(calls.length, 1); assert.equal(calls[0].n, 1);
      assert.match(calls[0].payload.title, /New order · ₹\d+/); assert.match(calls[0].payload.body, /Neha/); assert.match(calls[0].payload.body, /Pick up · Pay at counter · Amanora/);
      await c.call('/api/order', { method: 'POST', body }); // same ref+name today = same order
      assert.equal(calls.length, 1, 'no second alert for the same order');
    } finally { push.send = real; }
    const own = global.__owner;
    assert.equal((await own.call('/api/owner?a=push-unsubscribe', { method: 'POST', body: { endpoint: goodSub.endpoint } })).status, 200);
    assert.equal((await own.call('/api/owner?a=data')).json.pushDevices.length, 0);
    assert.equal((await own.call('/api/owner?a=push-test', { method: 'POST', body: {} })).status, 400, 'no phones yet');
  });
  test('push keys are stable and valid P-256', () => {
    const push = require('../api/_push'), k = push.publicKey();
    assert.equal(Buffer.from(k, 'base64url').length, 65); assert.equal(k, push.publicKey());
  });
});

describe('Turnstile bot check', () => {
  test('passing gets normal limits; failing is saved but capped and marked unverified', async () => {
    await S.close();
    S = await start({ gateway: false, turnstile: true });
    const c = client();
    const body = n => ({ ref: 'TS' + n, name: 'Bot test', lines: [{ n: 1, qty: 1 }], pay: 'counter' });
    const ok = await c.call('/api/order', { method: 'POST', body: { ...body(0), human: 'good-token' } });
    assert.equal(ok.status, 200);
    const st = [];
    for (let i = 1; i <= 4; i++) st.push((await c.call('/api/order', { method: 'POST', body: { ...body(i), human: 'bad-token-xx' } })).status);
    assert.deepEqual(st, [200, 200, 200, 429]);
    const f = process.env.HH_LOCAL_DB.replace(/\.json$/, '') + '.orders-' + require('../api/_pass').today().slice(0, 7) + '.json';
    const o = JSON.parse(fs.readFileSync(f, 'utf8')).orders;
    assert.equal(o.find(x => x.ref === 'TS0').verified, true);
    assert.equal(o.find(x => x.ref === 'TS1').verified, false);
    const cfg = await c.call('/api/pay-config'); assert.ok(cfg.json.turnstile);
  });
});
