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
const enabled = () => !!(KEY_ID && KEY_SECRET);

let MENU = null;
function menu() {
  if (MENU) return MENU;
  const src = fs.readFileSync(path.join(process.cwd(), 'js', 'data.js'), 'utf8');
  const box = { window: {} };
  vm.runInNewContext(src, box);
  MENU = box.window.HH;
  return MENU;
}

// The server works out the price itself, so the amount can't be changed in the browser.
// Custom plates are priced in the app (raw-weight builder); they are accepted within sane limits.
function priceOf(lines) {
  const H = menu();
  let total = 0;
  const summary = [];
  for (const l of Array.isArray(lines) ? lines.slice(0, 30) : []) {
    const qty = Math.max(1, Math.min(20, parseInt(l.qty, 10) || 1));
    let each;
    if (l.custom) {
      each = Math.max(40, Math.min(1500, Math.round(Number(l.price) || 0)));
      summary.push(`Custom x${qty}`);
    } else {
      const m = H.meals.find(x => x.n === Number(l.n));
      if (!m) continue;
      each = m.price;
      for (const id of (l.addons || []).slice(0, 10)) {
        const a = H.addons.find(x => x.id === id);
        if (a) each += a.price;
      }
      summary.push(`#${m.n} x${qty}`);
    }
    total += each * qty;
  }
  return { total, summary: summary.join(', ').slice(0, 250) };
}

async function rzp(method, url, body) {
  const r = await fetch('https://api.razorpay.com/v1' + url, {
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
  const expected = crypto.createHmac('sha256', KEY_SECRET).update(orderId + '|' + paymentId).digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(String(signature || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const send = (res, code, obj) => { res.setHeader('Cache-Control', 'no-store'); res.status(code).json(obj); };

module.exports = { KEY_ID, enabled, priceOf, rzp, validSignature, send, menu };
