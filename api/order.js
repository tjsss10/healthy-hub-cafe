// Every order placed in the app is saved here, so the owner never types orders in.
//   POST { ref, name, branch, mode, lines:[{n,qty,addons,detail}|{custom,build,qty}], pay:'online'|'upi'|'counter', payId?, human? }
// Prices are worked out again on the server from the menu (custom plates from their build).
// The same ref + name on the same day updates that order instead of adding a second one (idempotent).
// "Paid online" is only trusted after Razorpay confirms the payment, its amount and that it was not used before.
const crypto = require('crypto');
const { menu, enabled, rzp, priceOf, clean } = require('./_lib');
const { wrap, send, human } = require('./_guard');
const db = require('./_db');
const P = require('./_pass');
const push = require('./_push');

const payTxt = { online: 'Paid online', upi: 'UPI — check Paytm', counter: 'Pay at counter' };
const modeTxt = { pickup: 'Pick up', dine: 'Dine in', delivery: 'Delivery' };
async function alertOwner(o) {
  const d = await db.load();
  const subs = d.pushSubs || {};
  if (!Object.keys(subs).length) return;
  const items = o.items.map(i => `${i.n === 'C' ? '' : '#' + i.n + ' '}${i.name} ×${i.qty}`).join(', ');
  const gone = await push.send(subs, {
    title: `New order · ₹${o.total}${o.verified === false ? ' · unverified' : ''}`,
    body: `${o.name} · ${items}`.slice(0, 220) + `\n${modeTxt[o.mode] || ''} · ${payTxt[o.pay] || ''} · ${(o.branch || '').split(' (')[0]}`,
    tag: o.id, url: '/owner.html#orders', t: Date.now(),
  });
  if (gone.length) await db.update(dd => { for (const id of gone) if (dd.pushSubs) delete dd.pushSubs[id]; }).catch(() => {});
}

module.exports = wrap(async (req, res) => {
  if (!db.configured()) return send(res, 503, { error: 'Storage is not connected.' });
  const b = req.body || {};
  // Turnstile passed: normal limit. Not passed (or Cloudflare unreachable): the order is still saved, so a real
  // customer is never lost, but only 3 per 10 minutes per device and marked unverified in the dashboard.
  const ok = await human(req, b.human, 'order');
  if (req.limit(ok ? 'save' : 'save-unverified', ok ? 12 : 3, 10 * 60e3)) return send(res, 429, { error: 'Too many orders from this device. Please order at the counter.' });
  menu();
  const { items, total } = priceOf(b.lines);
  const name = clean(b.name, 40), ref = String(b.ref || '').replace(/[^\w-]/g, '').slice(0, 16);
  if (!items.length || !name || !ref || total < 1 || total > 50000) return send(res, 400, { error: 'Missing order details.' });

  let pay = ['online', 'upi', 'counter'].includes(b.pay) ? b.pay : 'counter', payId = '';
  if (pay === 'online') { // only trust "paid online" after asking Razorpay
    pay = 'upi';
    const id = String(b.payId || '');
    if (enabled() && /^pay_\w{6,40}$/.test(id)) {
      try {
        const p = await rzp('GET', '/payments/' + encodeURIComponent(id));
        if (['captured', 'authorized'].includes(p.status) && p.amount === total * 100 && p.currency === 'INR') { pay = 'online'; payId = p.id; }
      } catch (e) { /* stays "upi": the owner checks it */ }
    }
  }
  const day = P.today();
  try {
    const row = await db.update(d => {
      if (payId && d.orders.some(o => o.payId === payId && !(o.ref === ref && o.name === name))) throw Object.assign(new Error('This payment was already used for another order.'), { status: 409 });
      const old = d.orders.find(o => o.ref === ref && o.day === day && o.name === name);
      const o = old || { id: crypto.randomBytes(5).toString('hex'), t: new Date().toISOString(), day };
      Object.assign(o, { ref, name, branch: clean(b.branch, 80), mode: ['pickup', 'dine', 'delivery'].includes(b.mode) ? b.mode : 'pickup',
        items, qty: items.reduce((s, i) => s + i.qty, 0), total, verified: ok, pay, payId: payId || o.payId || '', status: o.status || (pay === 'online' ? 'paid' : 'open') });
      if (pay === 'online') o.status = 'paid';
      if (!old) { if (d.orders.length >= 5000) throw Object.assign(new Error('Too many orders this month.'), { status: 429 }); d.orders.push(o); }
      return { ...o, isNew: !old };
    }, { path: db.ordersPath(day.slice(0, 7)) });
    if (row.isNew) await alertOwner(row).catch(() => {}); // the kitchen hears about it at once
    send(res, 200, { ok: true, id: row.id, total: row.total });
  } catch (e) { if (!e.status) throw e; send(res, e.status, { error: e.message }); }
}, { name: 'order', methods: ['POST'], rate: [30, 60e3] });
