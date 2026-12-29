// Shared helpers for the Razorpay payment functions (Vercel Node runtime).
// Keys come from Vercel environment variables, never from the browser:
//   RAZORPAY_KEY_ID      rzp_test_... or rzp_live_...
//   RAZORPAY_KEY_SECRET  the matching secret
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const KEY_ID = process.env.RAZORPAY_KEY_ID || '';
const KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || '';
// Online gateway is OFF: the cafe takes UPI by app link, QR and WhatsApp Pay. It only switches on if
// PAYMENT_GATEWAY=razorpay is set as well as the keys, so stray keys can never turn it on.
const enabled = () => process.env.PAYMENT_GATEWAY === 'razorpay' && !!(KEY_ID && KEY_SECRET);

let MENU = null;
function menu() {
  if (MENU) return MENU;
  const src = fs.readFileSync(path.join(process.cwd(), 'js', 'data.js'), 'utf8');
  const box = { window: {} };
  vm.runInNewContext(src, box);
  MENU = box.window.HH;
  return MENU;
}

// The server works out every price itself from the menu, so nothing can be changed in the browser.
// Custom plates are re-priced from their build (protein, grams, style, carbs, sides) with the same maths as the app.
const clean = (s, n = 60) => String(s == null ? '' : s).replace(/[<>"'`\u0000-\u001f]/g, '').trim().slice(0, n);
function priceOf(lines) {
  const H = menu();
  let total = 0;
  const items = [], summary = [];
  for (const l of Array.isArray(lines) ? lines.slice(0, 30) : []) {
    if (!l || typeof l !== 'object') continue;
    const qty = Math.max(1, Math.min(20, parseInt(l.qty, 10) || 1));
    if (l.custom) {
      const b = H.validBuild(l.build);
      if (!b) continue;
      const c = H.calcCustom(b);
      if (c.price < 1) continue;
      items.push({ n: 'C', name: c.title, qty, each: c.price, detail: c.parts.join(' · ').slice(0, 140) });
      summary.push(`Custom x${qty}`);
      total += c.price * qty;
      continue;
    }
    const m = H.meals.find(x => x.n === Number(l.n));
    if (!m) continue;
    const adds = (Array.isArray(l.addons) ? l.addons : []).slice(0, 10).map(id => H.addons.find(a => a.id === id)).filter(Boolean);
    const each = m.price + adds.reduce((s, a) => s + a.price, 0);
    items.push({ n: m.n, name: m.dish, qty, each, addons: adds.map(a => `${a.id} ${a.name}`).join(', '), detail: clean(l.detail, 140) });
    summary.push(`#${m.n} x${qty}`);
    total += each * qty;
  }
  return { total, items, summary: summary.join(', ').slice(0, 250) };
}

async function rzp(method, url, body) {
  const r = await fetch('https://api.razorpay.com/v1' + url, {
    signal: AbortSignal.timeout(8000),
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Basic ' + Buffer.from(KEY_ID + ':' + KEY_SECRET).toString('base64'),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((data.error && data.error.description) || 'Razorpay error ' + r.status);
  return data;
}

function validSignature(orderId, paymentId, signature) {
  if (!KEY_SECRET || typeof orderId !== 'string' || typeof paymentId !== 'string') return false;
  const expected = crypto.createHmac('sha256', KEY_SECRET).update(orderId + '|' + paymentId).digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(String(signature || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const { send } = require('./_guard');

module.exports = { KEY_ID, enabled, priceOf, rzp, validSignature, send, menu, clean };
