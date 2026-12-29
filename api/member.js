// Member accounts (monthly pass holders only). Accounts are created by the cafe owner.
//   POST ?a=login         { phone, pin }                       -> sets the session cookie, { member }
//   POST ?a=logout
//   GET  ?a=me                                                  -> { member, meals }
//   POST ?a=quote         { n, extras }                        -> what this pass meal costs extra
//   POST ?a=extras-order  { n, extras }                        -> Razorpay order for the extras
//   POST ?a=redeem        { n, extras, branch, ref, payment? } -> records the pass meal
//   POST ?a=extras-claim  { id }                               -> member says they paid extras by UPI
// The member is always found from the session cookie, never from an ID in the request.
const { z } = require('zod');
const { enabled, rzp, validSignature, KEY_ID } = require('./_lib');
const { wrap, send, log } = require('./_guard');
const db = require('./_db');
const auth = require('./_auth');
const P = require('./_pass');

const fail = (res, e) => send(res, e.status || 500, { error: e.status ? e.message : 'Something went wrong. Please try again.' });
const Extras = z.array(z.union([z.string().max(6), z.number().int(), z.object({ id: z.union([z.string().max(6), z.number().int()]), qty: z.coerce.number().int().min(1).max(6) })])).max(12).optional();
const S = {
  login: z.object({ phone: z.string().max(16), pin: z.string().regex(/^\d{4}$/) }),
  quote: z.object({ n: z.coerce.number().int().min(1).max(999), extras: Extras }),
  redeem: z.object({ n: z.coerce.number().int().min(1).max(999).optional(), extras: Extras, branch: z.string().max(80).optional(), ref: z.string().max(20).optional(),
    payment: z.object({ orderId: z.string().regex(/^order_\w{6,40}$/), paymentId: z.string().regex(/^pay_\w{6,40}$/), signature: z.string().regex(/^[a-f0-9]{64}$/) }).optional() }),
  claim: z.object({ id: z.string().regex(/^[a-f0-9]{10}$/) }),
};
const parse = (schema, body) => { const r = schema.safeParse(body); if (!r.success) throw P.err(400, 'Please check the details and try again.'); return r.data; };

module.exports = wrap(async (req, res) => {
  const a = String((req.query && req.query.a) || '');
  if (!db.configured() || !auth.hasSecret()) return send(res, 503, { error: 'Member accounts are not switched on yet.' });
  const body = req.body || {};
  try {
    if (a === 'health') { // uptime check (Sentry, every 5 min) — no storage read, so it costs no Blob operations.
      if (req.query.deep !== '1') return send(res, 200, { ok: true, owner: auth.ownerConfigured() });
      await db.load({ fresh: true }); // ?deep=1: also reads the data file (setup checks, post-deploy check)
      return send(res, 200, { ok: true, storage: 'ok', owner: auth.ownerConfigured() });
    }
    if (a === 'login') {
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      if (req.limit('login', 10, 15 * 60e3)) return send(res, 429, { error: 'Too many tries from this device. Please wait 15 minutes.' });
      const b = parse(S.login, body);
      const phone = P.cleanPhone(b.phone), pin = b.pin;
      if (phone.length !== 10) return send(res, 400, { error: 'Enter your 10-digit phone number and 4-digit PIN.' });
      const d0 = await db.load({ fresh: true });
      const m0 = d0.members[phone];
      // Same answer and timing for "no account" and "wrong PIN", so nobody can check who is a member
      if (!m0 || m0.deleted) { auth.hashPin(pin); await new Promise(r => setTimeout(r, 400)); return send(res, 401, { error: 'Phone number or PIN is wrong. Accounts are only for monthly pass members — ask at the counter.' }); }
      if (m0.lockUntil && m0.lockUntil > Date.now()) return send(res, 429, { error: 'Too many wrong PINs. Try again in 15 minutes or ask the cafe to reset it.' });
      if (!auth.pinOk(pin, m0)) {
        await db.update(d => { const m = d.members[phone]; if (!m) return; m.fails = (m.fails || 0) + 1; if (m.fails >= 5) { m.lockUntil = Date.now() + 15 * 60e3; m.fails = 0; } });
        log('warn', 'member_login_failed', { ip: req.ipTag });
        await new Promise(r => setTimeout(r, 400));
        return send(res, 401, { error: 'Phone number or PIN is wrong. Accounts are only for monthly pass members — ask at the counter.' });
      }
      const token = await db.update(d => {
        const m = d.members[phone]; if (!m) throw P.err(401, 'Please try again.');
        m.fails = 0; m.lockUntil = 0;
        if (m.pinV !== 2) { const h = auth.hashPin(pin); m.pinSalt = h.salt; m.pinHash = h.hash; m.pinV = 2; } // upgrade old hashes
        return auth.newSession(d, 'm', phone);
      });
      auth.setCookie(res, 'm', token);
      return send(res, 200, { ok: true, member: P.publicMember(m0) });
    }
    if (a === 'logout') {
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      const h = auth.logoutHash(req, 'm');
      if (h) await db.update(d => { if (d.sessions) delete d.sessions[h]; });
      auth.clearCookie(res, 'm');
      return send(res, 200, { ok: true });
    }

    const d0 = await db.load({ fresh: true });
    const who = auth.sessionOf(req, d0, 'm');
    if (!who || !d0.members[who.id] || d0.members[who.id].deleted) { auth.clearCookie(res, 'm'); return send(res, 401, { error: 'Please log in again.' }); }

    if (a === 'me') {
      const m = d0.members[who.id];
      const meals = d0.meals.filter(x => x.phone === who.id).slice(-60).reverse()
        .map(x => ({ id: x.id, t: x.t, day: x.day, no: x.no, of: x.of, n: x.n, dish: x.dish, extras: (x.extras || []).map(e => e.name), extrasAmt: x.extrasAmt, extrasStatus: x.extrasStatus, branch: x.branch, undone: !!x.undone }));
      const due = d0.meals.filter(x => x.phone === who.id && x.extrasStatus === 'due' && !x.undone).reduce((s, x) => s + x.extrasAmt, 0);
      const usedToday = d0.meals.filter(x => x.phone === who.id && x.day === P.today() && !x.undone).length;
      return send(res, 200, { member: P.publicMember(m), meals, due, usedToday, gateway: enabled() });
    }

    if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });

    if (a === 'quote' || a === 'extras-order') {
      const b = parse(S.quote, body);
      const m = d0.members[who.id];
      const q = P.quote(m, b.n, b.extras);
      P.check(d0, m, q);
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
      const b = parse(S.redeem, body);
      const pay = b.payment || null;
      let paid = null;
      if (pay) { // extras paid online: confirm with Razorpay before recording anything
        if (!enabled() || !validSignature(pay.orderId, pay.paymentId, pay.signature)) return send(res, 400, { error: 'Payment could not be verified.' });
        const p = await rzp('GET', '/payments/' + encodeURIComponent(pay.paymentId));
        const o = await rzp('GET', '/orders/' + encodeURIComponent(pay.orderId));
        if (p.order_id !== pay.orderId || !['captured', 'authorized'].includes(p.status) || (o.notes || {}).phone !== who.id || p.amount !== o.amount) return send(res, 400, { error: 'Payment could not be verified.' });
        paid = { id: pay.paymentId, amount: Math.round(p.amount / 100), n: Number((o.notes || {}).n), extras: String((o.notes || {}).extras || '') };
      } else if (b.n == null) return send(res, 400, { error: 'Pick a dish from the menu.' });
      const row = await db.update(d => {
        const m = d.members[who.id];
        if (!m) throw P.err(401, 'Please log in again.');
        const q = P.quote(m, paid ? paid.n : b.n, paid ? paid.extras.split(',').filter(Boolean).map(x => { const [id, qty] = x.split(':'); return { id: id.replace(/^D/, ''), qty }; }) : b.extras);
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
        return P.record(d, m, q, { branch: b.branch, by: 'member', extrasStatus, payId: paid && paid.id, ref: b.ref });
      });
      const d2 = await db.load();
      return send(res, 200, { ok: true, meal: row, member: P.publicMember(d2.members[who.id]) });
    }

    if (a === 'extras-claim') { // member says they paid the extras by UPI to the cafe's QR
      const b = parse(S.claim, body);
      const row = await db.update(d => {
        const r = d.meals.find(x => x.id === b.id && x.phone === who.id);
        if (!r) throw P.err(404, 'Not found.');
        if (r.extrasStatus === 'due') { r.extrasStatus = 'upi-claimed'; r.claimedAt = new Date().toISOString(); }
        return r;
      });
      return send(res, 200, { ok: true, meal: row });
    }

    send(res, 400, { error: 'Unknown action' });
  } catch (e) { if (!e.status) throw e; fail(res, e); }
}, { name: 'member', rate: [60, 60e3] });
