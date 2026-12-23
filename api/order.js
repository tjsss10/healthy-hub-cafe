// Every order placed in the app is saved here, so the owner never types orders in.
//   POST { ref, name, branch, mode, lines:[{n,qty,addons,detail}|{custom,qty,price,title,detail}], pay:'online'|'upi'|'counter', payId? }
// Prices are worked out again on the server from the menu. Sending the same ref again the
// same day updates that order instead of adding a second one.
const crypto = require('crypto');
const { send, menu, enabled, rzp } = require('./_lib');
const db = require('./_db');
const P = require('./_pass');

const clean = (s, n = 60) => String(s || '').replace(/[<>]/g, '').trim().slice(0, n);

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  if (!db.configured()) return send(res, 503, { error: 'Storage is not connected.' });
  const b = req.body || {};
  const H = menu();
  const items = [];
  let total = 0;
  for (const l of (Array.isArray(b.lines) ? b.lines : []).slice(0, 30)) {
    const qty = Math.max(1, Math.min(20, parseInt(l.qty, 10) || 1));
    if (l.custom) {
      const each = Math.max(40, Math.min(1500, Math.round(Number(l.price) || 0)));
      items.push({ n: 'C', name: clean(l.title || 'Custom plate', 50), qty, each, detail: clean(l.detail, 140) });
      total += each * qty; continue;
    }
    const m = H.meals.find(x => x.n === Number(l.n));
    if (!m) continue;
    const adds = (l.addons || []).slice(0, 10).map(id => H.addons.find(a => a.id === id)).filter(Boolean);
    const each = m.price + adds.reduce((s, a) => s + a.price, 0);
    items.push({ n: m.n, name: m.dish, qty, each, addons: adds.map(a => `${a.id} ${a.name}`).join(', '), detail: clean(l.detail, 140) });
    total += each * qty;
  }
  const name = clean(b.name, 40), ref = clean(b.ref, 16);
  if (!items.length || !name || !ref) return send(res, 400, { error: 'Missing order details.' });

  let pay = ['online', 'upi', 'counter'].includes(b.pay) ? b.pay : 'counter', payId = '';
  if (pay === 'online') { // only trust "paid online" after asking Razorpay
    try {
      const p = enabled() && b.payId ? await rzp('GET', '/payments/' + encodeURIComponent(String(b.payId).slice(0, 40))) : null;
      if (p && ['captured', 'authorized'].includes(p.status)) payId = p.id; else pay = 'upi';
    } catch (e) { pay = 'upi'; }
  }
  const day = P.today();
  try {
    const row = await db.update(d => {
      const old = d.orders.find(o => o.ref === ref && o.day === day && o.name === name);
      const o = old || { id: crypto.randomBytes(5).toString('hex'), t: new Date().toISOString(), day };
      Object.assign(o, { ref, name, branch: clean(b.branch), mode: ['pickup', 'dine', 'delivery'].includes(b.mode) ? b.mode : 'pickup',
        items, qty: items.reduce((s, i) => s + i.qty, 0), total, pay, payId: payId || o.payId || '', status: o.status || (pay === 'online' ? 'paid' : 'open') });
      if (pay === 'online') o.status = 'paid';
      if (!old) { if (d.orders.length >= 5000) throw Object.assign(new Error('Too many orders this month.'), { status: 429 }); d.orders.push(o); }
      return o;
    }, { path: db.ordersPath(day.slice(0, 7)) });
    send(res, 200, { ok: true, id: row.id, total: row.total });
  } catch (e) { send(res, e.status || 500, { error: e.status ? e.message : 'Could not save the order.' }); }
};
