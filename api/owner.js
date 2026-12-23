// Owner account: one login for the cafe owner (password = OWNER_PASSWORD env variable in Vercel).
//   POST ?a=login        { password }
//   GET  ?a=data                                   everything for the dashboard
//   POST ?a=member-add   { name, phone, plan, start, paid, branch, pin? }   -> returns the PIN once
//   POST ?a=member-edit  { phone, name?, plan?, branch?, active? }
//   POST ?a=renew        { phone, plan, paid }      new pass; unused meals of a live pass carry over
//   POST ?a=adjust       { phone, delta, note }     correct the meal count
//   POST ?a=reset-pin    { phone }                  -> returns the new PIN once
//   POST ?a=serve        { phone, n, extras, branch, extrasPaid }   log a pass meal at the counter
//   POST ?a=extras-paid  { id }                     extras collected at the counter
//   POST ?a=undo         { id }                     reverse a pass meal logged by mistake
const { send, menu } = require('./_lib');
const db = require('./_db');
const auth = require('./_auth');
const P = require('./_pass');

const fail = (res, e) => send(res, e.status || 500, { error: e.status ? e.message : 'Something went wrong. Please try again.' });
const clean = (s, n = 60) => String(s || '').replace(/[<>]/g, '').trim().slice(0, n);
const audit = (d, action, phone, note) => { d.audit.push({ t: new Date().toISOString(), action, phone: phone || '', note: clean(note, 140) }); if (d.audit.length > 2000) d.audit.splice(0, d.audit.length - 2000); };

module.exports = async (req, res) => {
  const a = String((req.query && req.query.a) || '');
  const body = req.body || {};
  if (!auth.ownerConfigured()) return send(res, 503, { error: 'setup', message: 'Owner login is not set up yet. Add OWNER_PASSWORD in Vercel → Settings → Environment Variables, then redeploy.' });
  if (!db.configured()) return send(res, 503, { error: 'Storage is not connected.' });
  try {
    if (a === 'login') {
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      // 5 wrong passwords lock owner login for 15 minutes (stops password guessing)
      const d0 = await db.load({ fresh: true });
      const lock = d0.ownerLock || {};
      if (lock.until && lock.until > Date.now()) return send(res, 429, { error: `Too many wrong passwords. Try again in ${Math.ceil((lock.until - Date.now()) / 60000)} minutes.` });
      if (!auth.ownerPasswordOk(body.password)) {
        await db.update(d => { const l = d.ownerLock || { fails: 0 }; l.fails = (l.fails || 0) + 1; if (l.fails >= 5) { l.until = Date.now() + 15 * 60e3; l.fails = 0; } d.ownerLock = l; audit(d, 'owner login failed'); });
        await new Promise(r => setTimeout(r, 700));
        return send(res, 401, { error: 'Wrong password.' });
      }
      if (lock.fails || lock.until) await db.update(d => { d.ownerLock = { fails: 0, until: 0 }; });
      return send(res, 200, { token: auth.sign({ r: 'o', id: 'owner' }, 30) });
    }
    const who = auth.bearer(req);
    if (!who || who.r !== 'o') return send(res, 401, { error: 'Please log in again.' });

    if (a === 'data') {
      const d = await db.load({ fresh: true });
      const members = Object.values(d.members).map(P.publicMember);
      const day = P.today();
      const meals = d.meals.slice(-1500);
      const ym = day.slice(0, 7), prev = P.addDays(ym + '-01', -1).slice(0, 7);
      const [oNow, oPrev] = await Promise.all([db.load({ fresh: true, path: db.ordersPath(ym) }), db.load({ path: db.ordersPath(prev) })]);
      return send(res, 200, {
        today: day, members, meals, renewals: d.renewals.slice(-500), audit: d.audit.slice(-100).reverse(),
        orders: [...oPrev.orders, ...oNow.orders].slice(-3000),
        feedKey: auth.feedKey(),
      });
    }

    if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
    const H = menu();
    const planOf = id => H.plans.find(p => p.id === id);
    const phone = P.cleanPhone(body.phone);

    if (a === 'member-add') {
      const plan = planOf(body.plan), name = clean(body.name, 50);
      if (!name || phone.length !== 10 || !plan) return send(res, 400, { error: 'Name, a 10-digit phone number and a plan are needed.' });
      const pin = /^\d{4}$/.test(String(body.pin || '')) ? String(body.pin) : auth.newPin();
      const start = /^\d{4}-\d{2}-\d{2}$/.test(body.start || '') ? body.start : P.today();
      const m = await db.update(d => {
        if (d.members[phone]) throw P.err(409, 'This phone number already has an account. Use Renew instead.');
        const h = auth.hashPin(pin);
        const paid = Math.max(0, Math.round(Number(body.paid) || plan.price));
        d.members[phone] = { phone, name, plan: plan.id, mealsTotal: plan.meals, mealsUsed: 0, start, expires: P.addDays(start, plan.days),
          active: true, branch: clean(body.branch), paid, created: new Date().toISOString(), pinSalt: h.salt, pinHash: h.hash, fails: 0 };
        d.renewals.push({ t: new Date().toISOString(), phone, name, plan: plan.id, meals: plan.meals, paid, start, expires: P.addDays(start, plan.days), kind: 'new' });
        audit(d, 'member added', phone, `${name} · ${plan.name}`);
        return P.publicMember(d.members[phone]);
      });
      return send(res, 200, { member: m, pin });
    }

    if (a === 'member-edit') {
      const m = await db.update(d => {
        const m = d.members[phone]; if (!m) throw P.err(404, 'Member not found.');
        if (body.name) m.name = clean(body.name, 50);
        if (body.plan && planOf(body.plan)) m.plan = body.plan;
        if (body.branch != null) m.branch = clean(body.branch);
        if (typeof body.active === 'boolean') m.active = body.active;
        audit(d, 'member edited', phone, JSON.stringify({ name: body.name, plan: body.plan, active: body.active }));
        return P.publicMember(m);
      });
      return send(res, 200, { member: m });
    }

    if (a === 'renew') {
      const plan = planOf(body.plan);
      if (!plan) return send(res, 400, { error: 'Pick a plan.' });
      const m = await db.update(d => {
        const m = d.members[phone]; if (!m) throw P.err(404, 'Member not found.');
        const st = P.status(m);
        const carry = st.state === 'active' ? st.left : 0;
        const start = P.today(), paid = Math.max(0, Math.round(Number(body.paid) || plan.price));
        Object.assign(m, { plan: plan.id, mealsTotal: plan.meals + carry, mealsUsed: 0, start, expires: P.addDays(start, plan.days), active: true, paid });
        d.renewals.push({ t: new Date().toISOString(), phone, name: m.name, plan: plan.id, meals: plan.meals, carried: carry, paid, start, expires: m.expires, kind: 'renewal' });
        audit(d, 'renewed', phone, `${plan.name}, carried ${carry}`);
        return P.publicMember(m);
      });
      return send(res, 200, { member: m });
    }

    if (a === 'adjust') {
      const delta = Math.max(-26, Math.min(26, parseInt(body.delta, 10) || 0));
      if (!delta) return send(res, 400, { error: 'Nothing to change.' });
      const m = await db.update(d => {
        const m = d.members[phone]; if (!m) throw P.err(404, 'Member not found.');
        m.mealsTotal = Math.max(m.mealsUsed, (m.mealsTotal || 0) + delta);
        audit(d, delta > 0 ? 'meals added' : 'meals removed', phone, `${delta > 0 ? '+' : ''}${delta} · ${body.note || ''}`);
        return P.publicMember(m);
      });
      return send(res, 200, { member: m });
    }

    if (a === 'reset-pin') {
      const pin = auth.newPin();
      await db.update(d => {
        const m = d.members[phone]; if (!m) throw P.err(404, 'Member not found.');
        const h = auth.hashPin(pin); m.pinSalt = h.salt; m.pinHash = h.hash; m.fails = 0; m.lockUntil = 0;
        audit(d, 'PIN reset', phone);
      });
      return send(res, 200, { pin });
    }

    if (a === 'serve') {
      const row = await db.update(d => {
        const m = d.members[phone]; if (!m) throw P.err(404, 'Member not found.');
        const q = P.quote(m, body.n, body.extras);
        P.check(d, m, q);
        return P.record(d, m, q, { branch: body.branch, by: 'counter', extrasStatus: body.extrasPaid ? 'paid-counter' : 'due' });
      });
      return send(res, 200, { meal: row });
    }

    if (a === 'order-paid') { // owner confirms money for an app order was received (or undoes that)
      const ym = /^\d{4}-\d{2}$/.test(body.ym || '') ? body.ym : P.today().slice(0, 7);
      const row = await db.update(d => {
        const o = d.orders.find(x => x.id === body.id); if (!o) throw P.err(404, 'Not found.');
        o.status = body.paid === false ? 'open' : 'paid'; return o;
      }, { path: db.ordersPath(ym) });
      return send(res, 200, { order: row });
    }

    if (a === 'extras-paid' || a === 'extras-unpaid' || a === 'undo') {
      const row = await db.update(d => {
        const r = d.meals.find(x => x.id === body.id); if (!r) throw P.err(404, 'Not found.');
        if (a === 'extras-paid') { if (['due', 'upi-claimed'].includes(r.extrasStatus)) r.extrasStatus = 'paid-counter'; audit(d, 'extras received', r.phone, `₹${r.extrasAmt} · ${r.dish}`); }
        else if (a === 'extras-unpaid') { if (r.extrasStatus === 'upi-claimed') r.extrasStatus = 'due'; audit(d, 'extras not received', r.phone, `₹${r.extrasAmt} · ${r.dish}`); }
        else if (!r.undone) {
          r.undone = true; const m = d.members[r.phone]; if (m) m.mealsUsed = Math.max(0, m.mealsUsed - 1);
          audit(d, 'meal undone', r.phone, `${r.dish} (${r.no}/${r.of})`);
        }
        return r;
      });
      return send(res, 200, { meal: row });
    }

    send(res, 400, { error: 'Unknown action' });
  } catch (e) { fail(res, e); }
};
