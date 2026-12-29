// Real-browser checks (Playwright): the strict CSP doesn't break the pages, attack text typed into
// every field never runs, and the site can't be framed by another site.
// Run: npm run test:browser   (CI installs Chromium; locally set CHROME_PATH to use an installed Chrome)
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { start } = require('./server');

const ATTACK = `"><img src=x onerror="window.__xss=1"><script>window.__xss=1</script>'\`;javascript:window.__xss=1//`;
let S, browser;
before(async () => { S = await start({ gateway: false }); browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}); });
after(async () => { await browser.close(); await S.close(); });

async function page(path) {
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 }, serviceWorkers: 'block' });
  const p = await ctx.newPage();
  const errors = [], csp = [];
  p.on('pageerror', e => errors.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && /Content Security Policy|Refused to/i.test(m.text())) csp.push(m.text()); else if (m.type() === 'error' && !/Failed to load resource|ERR_|net::/.test(m.text())) errors.push(m.text()); });
  p.on('dialog', d => { errors.push('dialog opened: ' + d.message()); d.dismiss(); });
  await p.goto(S.url + path, { waitUntil: 'networkidle' });
  return { p, ctx, errors, csp };
}

test('menu, owner and kitchen pages load under the CSP with no errors', async () => {
  for (const path of ['/', '/owner', '/kitchen']) {
    const { p, ctx, errors, csp } = await page(path);
    assert.deepEqual(csp, [], path + ' CSP violations');
    assert.deepEqual(errors, [], path + ' errors');
    const fontOk = await p.evaluate(async () => { const fam = location.pathname.startsWith('/kitchen') ? 'Plus Jakarta Sans' : 'DM Sans'; const f = await document.fonts.load(`16px "${fam}"`); return f.length > 0 && f.every(x => x.status === 'loaded'); });
    assert.ok(fontOk, path + ' self-hosted font');
    await ctx.close();
  }
});

test('attack text in every field on the menu and order screens never runs', async () => {
  const { p, ctx, errors, csp } = await page('/');
  await p.evaluate(() => { const b = document.querySelector('[data-add], .m-add, .add'); if (b) b.click(); });
  for (const sel of await p.$$('input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea')) {
    try { if (await sel.isVisible()) await sel.fill(ATTACK); } catch (e) {}
  }
  await p.evaluate(a => { try { localStorage.setItem('hh-order', JSON.stringify({ name: a, addr: a, land: a, branch: a })); localStorage.setItem('hh-mphone', JSON.stringify(a)); } catch (e) {} }, ATTACK);
  await p.reload({ waitUntil: 'networkidle' });
  for (const sel of await p.$$('input, textarea')) { try { if (await sel.isVisible()) await sel.fill(ATTACK); } catch (e) {} }
  await p.waitForTimeout(300);
  assert.equal(await p.evaluate(() => window.__xss), undefined, 'injected script ran');
  assert.deepEqual(errors.filter(e => /dialog/.test(e)), []);
  await ctx.close();
});

test('owner dashboard shows attack text from customers as plain text', async () => {
  // an order placed with a hostile name, then the owner views it
  const r = await fetch(S.url + '/api/order', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: S.url }, body: JSON.stringify({ ref: 'X1', name: ATTACK, branch: ATTACK, lines: [{ n: 1, qty: 1, detail: ATTACK }], pay: 'counter' }) });
  assert.equal(r.status, 200);
  const auth = require('../api/_auth');
  const { p, ctx } = await page('/owner');
  await p.fill('#pw', 'owner-test-pw-long'); await p.click('#go');
  await p.waitForSelector('#code');
  const secret = await p.evaluate(() => document.querySelector('code').textContent.replace(/\s/g, ''));
  assert.ok(await p.$('svg'), 'authenticator QR code drawn');
  await p.fill('#code', auth.hotp(secret, Math.floor(Date.now() / 30e3))); await p.click('#cgo');
  await p.waitForSelector('#rgo'); await p.click('#rgo');
  await p.waitForSelector('.kpis');
  await p.waitForTimeout(500);
  assert.equal(await p.evaluate(() => window.__xss), undefined, 'injected script ran in the dashboard');
  const cookies = await ctx.cookies();
  const c = cookies.find(x => x.name === '__Host-hh_o');
  assert.ok(c && c.httpOnly && c.secure && c.sameSite === 'Strict');
  assert.equal(await p.evaluate(() => document.cookie.includes('hh_o')), false, 'session cookie hidden from scripts');
  // owner cancels that (fake) order from the Orders tab
  await p.click('text=Orders'); await p.waitForSelector('[data-ocancel]');
  await p.evaluate(() => { window.confirm = () => true; });
  await p.click('[data-ocancel][data-v="1"]');
  await p.waitForSelector('[data-ocancel][data-v="0"]');
  assert.match(await p.textContent('#pane'), /Cancelled/);
  await ctx.close();
});

test('another site cannot put the app in a frame', async () => {
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await p.setContent(`<iframe id="f" src="${S.url}/owner" width="400" height="400"></iframe>`);
  await p.waitForTimeout(1500);
  const loaded = await p.evaluate(() => { try { return !!document.getElementById('f').contentDocument; } catch (e) { return 'blocked'; } });
  const frame = p.frames().find(f => f.url().startsWith(S.url));
  const content = frame ? await frame.evaluate(() => document.body && document.body.innerText.length).catch(() => 0) : 0;
  assert.ok(!content, 'framed page rendered content');
  await ctx.close();
});

test('member logs in on the menu, sees the pass, logs out (cookie session)', async () => {
  const auth = require('../api/_auth');
  // owner (already set up by the test above) adds a member
  const H = { 'Content-Type': 'application/json', Origin: S.url };
  const r1 = await (await fetch(S.url + '/api/owner?a=login', { method: 'POST', headers: H, body: JSON.stringify({ password: 'owner-test-pw-long' }) })).json();
  const fs = require('fs'), d = JSON.parse(fs.readFileSync(process.env.HH_LOCAL_DB, 'utf8'));
  const secret = auth.open(d.ownerMfa.secret);
  const r2 = await fetch(S.url + '/api/owner?a=login-code', { method: 'POST', headers: H, body: JSON.stringify({ ticket: r1.ticket, code: auth.hotp(secret, Math.floor(Date.now() / 30e3) + 1) }) });
  const cookie = r2.headers.getSetCookie()[0].split(';')[0];
  const add = await (await fetch(S.url + '/api/owner?a=member-add', { method: 'POST', headers: { ...H, Cookie: cookie }, body: JSON.stringify({ name: 'Priya Shah', phone: '9811122233', plan: 'veg', pin: '2468' }) })).json();
  assert.equal(add.pin, '2468');
  const { p, ctx, errors } = await page('/#pass');
  await p.evaluate(() => document.getElementById('tracker').scrollIntoView());
  await p.fill('#mPhone', '9811122233'); await p.fill('#mPin', '2468'); await p.click('#mLogin');
  await p.waitForSelector('#mOut', { timeout: 8000 });
  assert.match(await p.innerText('#tracker'), /Priya/);
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForSelector('#mOut', { timeout: 8000 }); // still logged in after reload (cookie)
  await p.click('#mOut'); await p.waitForSelector('#mLogin');
  const ck = (await ctx.cookies()).find(c => c.name === '__Host-hh_m');
  assert.ok(!ck, 'cookie cleared on logout');
  assert.deepEqual(errors, []);
  await ctx.close();
});
