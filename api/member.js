// Member accounts (monthly pass holders only). Accounts are created by the cafe owner.
//   POST ?a=login         { phone, pin }                       -> { token, member }
//   GET  ?a=me                                                  -> { member, meals }
//   POST ?a=quote         { n, extras }                        -> what this pass meal costs extra
//   POST ?a=extras-order  { n, extras }                        -> Razorpay order for the extras
//   POST ?a=redeem        { n, extras, branch, ref, payment? } -> records the pass meal
const { send, enabled, rzp, validSignature, KEY_ID } = require('./_lib');
const db = require('./_db');
const auth = require('./_auth');
const P = require('./_pass');

const fail = (res, e) => send(res, e.status || 500, { error: e.status ? e.message : 'Something went wrong. Please try again.' });

module.exports = async (req, res) => {
  const a = String((req.query && req.query.a) || '');
  if (!db.configured() || !auth.hasSecret()) return send(res, 503, { error: 'Member accounts are not switched on yet.' });
  const body = req.body || {};
  try {
    if (a === 'health') { // storage check for setup: reads the data file, returns nothing private
      await db.load({ fresh: true });
      return send(res, 200, { ok: true, storage: 'ok', owner: auth.ownerConfigured() });
    }
    if (a === 'login') {
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      const phone = P.cleanPhone(body.phone), pin = String(body.pin || '');
      if (phone.length !== 10 || !/^\d{4}$/.test(pin)) return send(res, 400, { error: 'Enter your 10-digit phone number and 4-digit PIN.' });
      // Reads are free-ish; only a wrong PIN (or clearing old wrong tries) writes to storage
      const d0 = await db.load({ fresh: true });
      const m0 = d0.members[phone];
      if (!m0) return send(res, 404, { error: 'No membership found for this number. Accounts are only for monthly pass members — ask at the counter.' });
      if (m0.lockUntil && m0.lockUntil > Date.now()) return send(res, 429, { error: 'Too many wrong PINs. Try again in 15 minutes or ask the cafe to reset it.' });
      if (!auth.pinOk(pin, m0)) {
        await db.update(d => { const m = d.members[phone]; if (!m) return; m.fails = (m.fails || 0) + 1; if (m.fails >= 5) { m.lockUntil = Date.now() + 15 * 60e3; m.fails = 0; } });
        await new Promise(r => setTimeout(r, 400));
        return send(res, 401, { error: 'Wrong PIN. Please try again.' });
      }
      if (m0.fails || m0.lockUntil) await db.update(d => { const m = d.members[phone]; if (m) { m.fails = 0; m.lockUntil = 0; } });
      const out = { member: P.publicMember(m0) };
      return send(res, 200, { token: auth.sign({ r: 'm', id: phone }, 60), member: out.member });
    }

    const who = auth.bearer(req);
    if (!who || who.r !== 'm') return send(res, 401, { error: 'Please log in again.' });

    if (a === 'me') {
      const d = await db.load({ fresh: true });
      const m = d.members[who.id];
      if (!m) return send(res, 401, { error: 'Please log in again.' });
      const meals = d.meals.filter(x => x.phone === who.id).slice(-60).reverse()
        .map(x => ({ id: x.id, t: x.t, day: x.day, no: x.no, of: x.of, n: x.n, dish: x.dish, extras: (x.extras || []).map(e => e.name), extrasAmt: x.extrasAmt, extrasStatus: x.extrasStatus, branch: x.branch, undone: !!x.undone }));
      const due = d.meals.filter(x => x.phone === who.id && x.extrasStatus === 'due' && !x.undone).reduce((s, x) => s + x.extrasAmt, 0);
      const usedToday = d.meals.filter(x => x.phone === who.id && x.day === P.today() && !x.undone).length;
      return send(res, 200, { member: P.publicMember(m), meals, due, usedToday, gateway: enabled() });
    }

    if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });

    if (a === 'quote' || a === 'extras-order') {
      const d = await db.load({ fresh: true });
      const m = d.members[who.id];
      if (!m) return send(res, 401, { error: 'Please log in again.' });
      const q = P.quote(m, body.n, body.extras);
      P.check(d, m, q);
      const out = { n: q.meal.n, dish: q.meal.dish, extras: q.extras, extrasAmt: q.extrasAmt, gateway: enabled() };
      if (a === 'quote' || !q.extrasAmt) return send(res, 200, out);
      if (!enabled()) return send(res, 400, { error: 'Online payment is not set up. Pay the extras at the counter.' });
      const o = await rzp('POST', '/orders', {
        amount: q.extrasAmt * 100, currency: 'INR', receipt: 'PASS-' + who.id.slice(-4) + '-' + Date.now().toString(36),
        notes: { kind: 'pass-extras', phone: who.id, n: String(q.meal.n), extras: q.extras.map(x => x.id + ':' + x.qty).join(','), amount: String(q.extrasAmt) },
      });
      return send(res, 200, { ...out, orderId: o.id, amount: o.amount, key: KEY_ID });
    }

    if (a === 'redeem') {
      const pay = body.payment || null;
      let paid = null;
      if (pay) { // extras paid online: confirm with Razorpay before recording anything
        if (!enabled() || !validSignature(pay.orderId, pay.paymentId, pay.signature)) return send(res, 400, { error: 'Payment could not be verified.' });
        const p = await rzp('GET', '/payments/' + encodeURIComponent(pay.paymentId));
        const o = await rzp('GET', '/orders/' + encodeURIComponent(pay.orderId));
        if (p.order_id !== pay.orderId || !['captured', 'authorized'].includes(p.status) || (o.notes || {}).phone !== who.id) return send(res, 400, { error: 'Payment could not be verified.' });
        paid = { id: pay.paymentId, amount: Math.round(p.amount / 100), n: Number((o.notes || {}).n), extras: String((o.notes || {}).extras || '') };
      }
      const row = await db.update(d => {
        const m = d.members[who.id];
        if (!m) throw P.err(401, 'Please log in again.');
        const q = P.quote(m, paid ? paid.n : body.n, paid ? paid.extras.split(',').filter(Boolean).map(x => { const [id, qty] = x.split(':'); return { id: id.replace(/^D/, ''), qty }; }) : body.extras);
        P.check(d, m, q);
        let extrasStatus = 'none';
        if (q.extrasAmt) {
          if (paid) {
            if (paid.amount !== q.extrasAmt) throw P.err(400, 'The amount paid does not match the extras.');
            if (d.meals.some(x => x.payId === paid.id)) throw P.err(409, 'This payment was already used.');
            extrasStatus = 'paid-online';
          } else if (enabled()) {
            throw P.err(402, `Please pay ₹${q.extrasAmt} for the extras first.`);
          } else {
            extrasStatus = 'due'; // no online payment set up: the kitchen collects before serving
          }
        }
        return P.record(d, m, q, { branch: body.branch, by: 'member', extrasStatus, payId: paid && paid.id, ref: body.ref });
      });
      const d2 = await db.load();
      return send(res, 200, { ok: true, meal: row, member: P.publicMember(d2.members[who.id]) });
    }

    if (a === 'extras-claim') { // member says they paid the extras by UPI to the cafe's QR
      const row = await db.update(d => {
        const r = d.meals.find(x => x.id === body.id && x.phone === who.id);
        if (!r) throw P.err(404, 'Not found.');
        if (r.extrasStatus === 'due') { r.extrasStatus = 'upi-claimed'; r.claimedAt = new Date().toISOString(); }
        return r;
      });
      return send(res, 200, { ok: true, meal: row });
    }

    send(res, 400, { error: 'Unknown action' });
  } catch (e) { fail(res, e); }
};
