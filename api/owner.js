// Owner account: one login for the cafe owner.
//   Step 1  POST ?a=login       { password }            password = OWNER_PASSWORD env variable in Vercel
//   Step 2  POST ?a=login-code  { ticket, code }        6-digit code from the authenticator app (or a recovery code)
//           The first time, step 1 returns a QR code to add the cafe to the authenticator app.
//   POST ?a=logout | ?a=logout-all
//   GET  ?a=data                                   everything for the dashboard
//   GET  ?a=backup                                 full JSON backup (download)
//   POST ?a=member-add   { name, phone, plan, start, paid, branch, pin? }   -> returns the PIN once
//   POST ?a=member-edit  { phone, name?, plan?, branch?, active? }
//   POST ?a=member-delete { phone }                erase a member's personal data (on request)
//   POST ?a=renew        { phone, plan, paid }      new pass; unused meals of a live pass carry over
//   POST ?a=adjust       { phone, delta, note }     correct the meal count
//   POST ?a=reset-pin    { phone }                  -> returns the new PIN once, logs the member out
//   POST ?a=serve        { phone, n, extras, branch, extrasPaid }   log a pass meal at the counter
//   POST ?a=extras-paid | extras-unpaid | undo  { id }
//   POST ?a=order-paid   { id, ym, paid }
//   POST ?a=feed-rotate                            new private Excel link (old one stops working)
const { z } = require('zod');
const { menu } = require('./_lib');
const { wrap, send, log } = require('./_guard');
const db = require('./_db');
const auth = require('./_auth');
const P = require('./_pass');
const push = require('./_push');

const fail = (res, e) => send(res, e.status || 500, { error: e.status ? e.message : 'Something went wrong. Please try again.' });
const clean = (s, n = 60) => String(s == null ? '' : s).replace(/[<>"'`\u0000-\u001f]/g, '').trim().slice(0, n);
const audit = (d, action, phone, note) => { d.audit.push({ t: new Date().toISOString(), action, phone: phone || '', note: clean(note, 140) }); if (d.audit.length > 2000) d.audit.splice(0, d.audit.length - 2000); };
const Phone = z.string().max(16);
const Id = z.string().regex(/^[a-f0-9]{10}$/);
const S = {
  login: z.object({ password: z.string().min(1).max(200) }),
  newPw: z.object({ current: z.string().min(1).max(200), next: z.string().min(10).max(200) }),
  pushSub: z.object({ sub: z.object({ endpoint: z.string().max(800), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(60) }) }).passthrough(), label: z.string().max(60).optional() }),
  pushOff: z.object({ endpoint: z.string().max(800) }),
  feedSet: z.object({ off: z.boolean().optional(), mask: z.boolean().optional() }),
  code: z.object({ ticket: z.string().max(400), code: z.string().max(20) }),
  add: z.object({ name: z.string().min(1).max(60), phone: Phone, plan: z.string().max(20), start: z.string().max(10).optional(), paid: z.coerce.number().min(0).max(100000).optional(), branch: z.string().max(80).optional(), pin: z.string().max(4).optional() }),
  edit: z.object({ phone: Phone, name: z.string().max(60).optional(), plan: z.string().max(20).optional(), branch: z.string().max(80).optional(), active: z.boolean().optional() }),
  phone: z.object({ phone: Phone }),
  renew: z.object({ phone: Phone, plan: z.string().max(20), paid: z.coerce.number().min(0).max(100000).optional() }),
  adjust: z.object({ phone: Phone, delta: z.coerce.number().int().min(-26).max(26), note: z.string().max(140).optional() }),
  serve: z.object({ phone: Phone, n: z.coerce.number().int().min(1).max(999), extras: z.array(z.any()).max(12).optional(), branch: z.string().max(80).optional(), extrasPaid: z.boolean().optional() }),
  id: z.object({ id: Id }),
  orderCancel: z.object({ id: Id, ym: z.string().regex(/^\d{4}-\d{2}$/).optional(), cancel: z.boolean().optional() }),
  orderPaid: z.object({ id: Id, ym: z.string().regex(/^\d{4}-\d{2}$/).optional(), paid: z.boolean().optional() }),
};
const parse = (schema, body) => { const r = schema.safeParse(body); if (!r.success) throw P.err(400, 'Please check the details and try again.'); return r.data; };
// Wrong tries lock the device that made them (5 tries → 15 minutes), so a stranger can't lock the owner out.
// Only a flood from many places (30 wrong tries within an hour) locks the login for everyone, for 15 minutes.
const lockedFor = (d, ip) => {
  const l = d.ownerLock || {}, mine = (l.ips || {})[ip] || {}, now = Date.now();
  const until = Math.max(l.until || 0, mine.until || 0);
  return until > now ? Math.ceil((until - now) / 60000) : 0;
};
const failOwner = async (what, ip) => {
  await db.update(d => {
    const now = Date.now(), l = d.ownerLock || {}; l.ips = l.ips || {};
    for (const [k, v] of Object.entries(l.ips)) if ((v.at || 0) < now - 3600e3 && (v.until || 0) < now) delete l.ips[k];
    const m = l.ips[ip] || { fails: 0 }; m.fails = (m.fails || 0) + 1; m.at = now;
    if (m.fails >= 5) { m.until = now + 15 * 60e3; m.fails = 0; }
    l.ips[ip] = m;
    l.recent = [...(l.recent || []).filter(t => t > now - 3600e3), now];
    if (l.recent.length >= 30) { l.until = now + 15 * 60e3; l.recent = []; }
    d.ownerLock = l; audit(d, what);
  });
  await new Promise(r => setTimeout(r, 700));
};
// Owner lost the phone with the authenticator: set OWNER_MFA_RESET to today's date (YYYY-MM-DD) in Vercel and redeploy.
// The next login sets up a new authenticator; after that the old date has no effect.
const mustSetUp = d => { const m = d.ownerMfa; if (!m || !m.secret) return true; const r = process.env.OWNER_MFA_RESET || ''; return /^\d{4}-\d{2}-\d{2}$/.test(r) && r === P.today() && m.enrolledAt < Date.parse(r + 'T00:00:00+05:30'); };

module.exports = wrap(async (req, res) => {
  const a = String((req.query && req.query.a) || '');
  const body = req.body || {};
  if (!auth.ownerConfigured()) return send(res, 503, { error: 'setup', message: 'Owner login is not set up yet. Add OWNER_PASSWORD in Vercel → Settings → Environment Variables, then redeploy.' });
  if (!db.configured()) return send(res, 503, { error: 'Storage is not connected.' });
  try {
    if (a === 'login') {
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      if (req.limit('login', 10, 15 * 60e3)) return send(res, 429, { error: 'Too many tries from this device. Please wait 15 minutes.' });
      const b = parse(S.login, body);
      const d0 = await db.load({ fresh: true });
      const mins = lockedFor(d0, req.ipTag);
      if (mins) return send(res, 429, { error: `Too many wrong tries. Try again in ${mins} minutes.` });
      if (!auth.ownerPasswordOk(b.password, d0)) { await failOwner('owner login failed', req.ipTag); log('warn', 'owner_login_failed', { ip: req.ipTag }); return send(res, 401, { error: 'Wrong password.' }); }
      if (!mustSetUp(d0)) return send(res, 200, { step: 'code', ticket: auth.ticket({ s: 'mfa' }) });
      // First login (or reset): make a new authenticator secret, kept sealed until a code proves it works
      const secret = auth.newTotpSecret();
      await db.update(d => { d.ownerMfaPending = { box: auth.seal(secret), t: Date.now() }; });
      return send(res, 200, { step: 'setup', ticket: auth.ticket({ s: 'setup' }), secret, otpauth: `otpauth://totp/Healthy%20Hub%20Cafe:Owner?secret=${secret}&issuer=Healthy%20Hub%20Cafe&algorithm=SHA1&digits=6&period=30` });
    }
    if (a === 'login-code') {
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      if (req.limit('code', 10, 15 * 60e3)) return send(res, 429, { error: 'Too many tries from this device. Please wait 15 minutes.' });
      const b = parse(S.code, body);
      const t = auth.readTicket(b.ticket);
      if (!t || !['mfa', 'setup'].includes(t.s)) return send(res, 401, { error: 'That took too long. Enter the password again.' });
      const d0 = await db.load({ fresh: true });
      const mins = lockedFor(d0, req.ipTag);
      if (mins) return send(res, 429, { error: `Too many wrong tries. Try again in ${mins} minutes.` });
      let out = {};
      const token = await db.update(d => {
        if (t.s === 'setup') {
          const pend = d.ownerMfaPending, secret = pend && Date.now() - pend.t < 15 * 60e3 ? auth.open(pend.box) : null;
          const step = secret ? auth.totpCheck(secret, b.code) : -1;
          if (step < 0) return null;
          const codes = auth.recoveryCodes();
          d.ownerMfa = { secret: auth.seal(secret), lastStep: step, enrolledAt: Date.now(), recovery: codes.map(auth.codeHash) };
          delete d.ownerMfaPending;
          auth.endSessions(d, 'o', 'owner'); // a new authenticator logs out every other device
          audit(d, 'authenticator set up');
          out.recovery = codes;
        } else {
          const m = d.ownerMfa, secret = m && auth.open(m.secret);
          const step = secret ? auth.totpCheck(secret, b.code, m.lastStep || 0) : -1;
          if (step >= 0) m.lastStep = step;
          else {
            const h = auth.codeHash(b.code), i = (m && m.recovery || []).indexOf(h);
            if (i < 0) return null;
            m.recovery.splice(i, 1); audit(d, 'recovery code used', '', `${m.recovery.length} left`); out.recoveryLeft = m.recovery.length;
          }
        }
        { const l = d.ownerLock || {}; if (l.ips) delete l.ips[req.ipTag]; d.ownerLock = l; }
        audit(d, 'owner logged in');
        return auth.newSession(d, 'o', 'owner', { mfa: true });
      });
      if (!token) { await failOwner('owner code wrong', req.ipTag); return send(res, 401, { error: 'That code is not right. Use the newest 6-digit code from the authenticator app.' }); }
      auth.setCookie(res, 'o', token);
      return send(res, 200, { ok: true, ...out });
    }
    if (a === 'logout') {
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      const h = auth.logoutHash(req, 'o');
      if (h) await db.update(d => { if (d.sessions) delete d.sessions[h]; });
      auth.clearCookie(res, 'o');
      return send(res, 200, { ok: true });
    }

    if (!auth.tokenOf(req, 'o')) { auth.clearCookie(res, 'o'); return send(res, 401, { error: 'Please log in again.' }); } // no cookie: answer at once, no storage read
    const d0 = await db.load({ fresh: true });
    const who = auth.sessionOf(req, d0, 'o');
    if (!who || !who.mfa) { auth.clearCookie(res, 'o'); return send(res, 401, { error: 'Please log in again.' }); }

    if (a === 'logout-all') {
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      await db.update(d => { auth.endSessions(d, 'o', 'owner'); audit(d, 'logged out everywhere'); });
      auth.clearCookie(res, 'o');
      return send(res, 200, { ok: true });
    }

    if (a === 'backup') {
      const ym = P.today().slice(0, 7), prev = P.addDays(ym + '-01', -1).slice(0, 7);
      const [oNow, oPrev] = await Promise.all([db.load({ fresh: true, path: db.ordersPath(ym) }), db.load({ path: db.ordersPath(prev) })]);
      const { sessions, ownerMfa, ownerMfaPending, ownerLock, ownerPw, pushSubs, ...main } = d0;
      res.setHeader('Content-Disposition', `attachment; filename="healthy-hub-backup-${P.today()}.json"`);
      return send(res, 200, { kind: 'healthy-hub-backup', v: 1, at: new Date().toISOString(), main, orders: { [prev]: oPrev, [ym]: oNow } });
    }

    if (a === 'data') {
      const d = d0;
      const members = Object.values(d.members).map(P.publicMember);
      const day = P.today();
      const meals = d.meals.slice(-1500);
      const ym = day.slice(0, 7), prev = P.addDays(ym + '-01', -1).slice(0, 7);
      const [oNow, oPrev] = await Promise.all([db.load({ fresh: true, path: db.ordersPath(ym) }), db.load({ path: db.ordersPath(prev) })]);
      return send(res, 200, {
        today: day, members, meals, renewals: d.renewals.slice(-500), audit: d.audit.slice(-100).reverse(),
        orders: [...oPrev.orders, ...oNow.orders].slice(-3000),
        pushKey: push.publicKey(), pushDevices: Object.entries(d.pushSubs || {}).map(([id, x]) => ({ id, label: x.label, t: x.t })), feedKey: auth.feedKey(d.feedV || 1), feedOff: !!d.feedOff, feedMask: !!d.feedMask, feedLog: (d.feedLog || []).slice(0, 15), pwChanged: (d.ownerPw || {}).t || 0, mfaRecoveryLeft: ((d.ownerMfa || {}).recovery || []).length,
      });
    }

    if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
    const H = menu();
    const planOf = id => H.plans.find(p => p.id === id);
    const phone = P.cleanPhone(body.phone);
    if ('phone' in body) parse(S.phone.passthrough(), body);

    if (a === 'member-add') {
      parse(S.add, body);
      const plan = planOf(body.plan), name = clean(body.name, 50);
      if (!name || phone.length !== 10 || !plan) return send(res, 400, { error: 'Name, a 10-digit phone number and a plan are needed.' });
      const pin = /^\d{4}$/.test(String(body.pin || '')) ? String(body.pin) : auth.newPin();
      const start = /^\d{4}-\d{2}-\d{2}$/.test(body.start || '') ? body.start : P.today();
      const m = await db.update(d => {
        if (d.members[phone] && !d.members[phone].deleted) throw P.err(409, 'This phone number already has an account. Use Renew instead.');
        const h = auth.hashPin(pin);
        const paid = Math.max(0, Math.round(Number(body.paid) || plan.price));
        d.members[phone] = { phone, name, plan: plan.id, mealsTotal: plan.meals, mealsUsed: 0, start, expires: P.addDays(start, plan.days),
          active: true, branch: clean(body.branch, 80), paid, created: new Date().toISOString(), pinSalt: h.salt, pinHash: h.hash, pinV: 2, fails: 0 };
        d.renewals.push({ t: new Date().toISOString(), phone, name, plan: plan.id, meals: plan.meals, paid, start, expires: P.addDays(start, plan.days), kind: 'new' });
        audit(d, 'member added', phone, `${name} · ${plan.name}`);
        return P.publicMember(d.members[phone]);
      });
      return send(res, 200, { member: m, pin });
    }

    if (a === 'member-edit') {
      parse(S.edit, body);
      const m = await db.update(d => {
        const m = d.members[phone]; if (!m) throw P.err(404, 'Member not found.');
        if (body.name) m.name = clean(body.name, 50);
        if (body.plan && planOf(body.plan)) m.plan = body.plan;
        if (body.branch != null) m.branch = clean(body.branch, 80);
        if (typeof body.active === 'boolean') { m.active = body.active; if (!m.active) auth.endSessions(d, 'm', phone); }
        audit(d, 'member edited', phone, JSON.stringify({ name: body.name, plan: body.plan, active: body.active }));
        return P.publicMember(m);
      });
      return send(res, 200, { member: m });
    }

    if (a === 'renew') {
      parse(S.renew, body);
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
      parse(S.adjust, body);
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
        const h = auth.hashPin(pin); m.pinSalt = h.salt; m.pinHash = h.hash; m.pinV = 2; m.fails = 0; m.lockUntil = 0;
        auth.endSessions(d, 'm', phone);
        audit(d, 'PIN reset', phone);
      });
      return send(res, 200, { pin });
    }

    if (a === 'serve') {
      parse(S.serve, body);
      const row = await db.update(d => {
        const m = d.members[phone]; if (!m) throw P.err(404, 'Member not found.');
        const q = P.quote(m, body.n, body.extras);
        P.check(d, m, q);
        return P.record(d, m, q, { branch: body.branch, by: 'counter', extrasStatus: body.extrasPaid ? 'paid-counter' : 'due' });
      });
      return send(res, 200, { meal: row });
    }

    if (a === 'order-paid') { // owner confirms money for an app order was received (or undoes that)
      parse(S.orderPaid, body);
      const ym = /^\d{4}-\d{2}$/.test(body.ym || '') ? body.ym : P.today().slice(0, 7);
      const row = await db.update(d => {
        const o = d.orders.find(x => x.id === body.id); if (!o) throw P.err(404, 'Not found.');
        if (o.status === 'cancelled') throw P.err(409, 'This order is cancelled. Restore it first.');
        o.status = body.paid === false ? 'open' : 'paid'; return o;
      }, { path: db.ordersPath(ym) });
      return send(res, 200, { order: row });
    }

    if (a === 'order-cancel') { // fake, test or abandoned order: kept for the record, left out of every total
      parse(S.orderCancel, body);
      const ym = /^\d{4}-\d{2}$/.test(body.ym || '') ? body.ym : P.today().slice(0, 7);
      const row = await db.update(d => {
        const o = d.orders.find(x => x.id === body.id); if (!o) throw P.err(404, 'Not found.');
        if (body.cancel === false) { if (o.status === 'cancelled') o.status = o.pay === 'online' && o.payId ? 'paid' : 'open'; }
        else { if (o.pay === 'online' && o.status === 'paid') throw P.err(409, 'Paid online: refund it in Razorpay first.'); o.status = 'cancelled'; }
        return o;
      }, { path: db.ordersPath(ym) });
      await db.update(d => audit(d, body.cancel === false ? 'order restored' : 'order cancelled', '', `${row.ref} · ${row.name} · ₹${row.total}`));
      return send(res, 200, { order: row });
    }

    if (a === 'member-delete') { // the member asked to be removed: erase name, phone and PIN; keep anonymous meal counts for the books
      const tag = 'removed-' + auth.sha(phone + Date.now()).slice(0, 6);
      await db.update(d => {
        const m = d.members[phone]; if (!m) throw P.err(404, 'Member not found.');
        auth.endSessions(d, 'm', phone);
        for (const x of d.meals) if (x.phone === phone) { x.phone = tag; x.name = 'Removed member'; }
        for (const r of d.renewals) if (r.phone === phone) { r.phone = tag; r.name = 'Removed member'; }
        for (const r of d.audit) if (r.phone === phone) { r.phone = tag; r.note = r.note.split(m.name).join('Removed member'); }
        delete d.members[phone];
        audit(d, 'member removed on request', tag);
      });
      return send(res, 200, { ok: true });
    }

    if (a === 'change-password') { // needs the current password too; every other device is logged out
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      if (req.limit('pw', 5, 15 * 60e3)) return send(res, 429, { error: 'Too many tries. Please wait 15 minutes.' });
      const b = parse(S.newPw, body);
      if (!auth.ownerPasswordOk(b.current, d0)) { await failOwner('password change: wrong current password', req.ipTag); return send(res, 401, { error: 'The current password is wrong.' }); }
      if (b.next === b.current) return send(res, 400, { error: 'Pick a password you have not used here before.' });
      const h = auth.ownerPassHash(b.next);
      const token = await db.update(d => { d.ownerPw = h; auth.endSessions(d, 'o', 'owner'); audit(d, 'owner password changed'); return auth.newSession(d, 'o', 'owner', { mfa: true }); });
      auth.setCookie(res, 'o', token);
      return send(res, 200, { ok: true });
    }

    if (a === 'push-subscribe') { // this phone wants an alert for every new order
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      const b = parse(S.pushSub, body), sub = push.validSub(b.sub);
      if (!sub) return send(res, 400, { error: 'This browser cannot get alerts. Use Chrome on Android, or Safari on iPhone from the home-screen icon.' });
      const id = push.idOf(sub.endpoint);
      const n = await db.update(d => {
        d.pushSubs = d.pushSubs || {};
        d.pushSubs[id] = { sub, label: clean(b.label || 'Phone', 60), t: new Date().toISOString() };
        const ids = Object.keys(d.pushSubs).sort((x, y) => d.pushSubs[y].t.localeCompare(d.pushSubs[x].t));
        for (const old of ids.slice(10)) delete d.pushSubs[old];
        audit(d, 'order alerts on', '', d.pushSubs[id].label);
        return Object.keys(d.pushSubs).length;
      });
      return send(res, 200, { ok: true, id, devices: n });
    }
    if (a === 'push-unsubscribe') {
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      const b = parse(S.pushOff, body), id = push.idOf(b.endpoint);
      await db.update(d => { if (d.pushSubs && d.pushSubs[id]) { delete d.pushSubs[id]; audit(d, 'order alerts off'); } });
      return send(res, 200, { ok: true });
    }
    if (a === 'push-test') {
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      if (req.limit('pushtest', 5, 10 * 60e3)) return send(res, 429, { error: 'Wait a few minutes before the next test.' });
      const subs = d0.pushSubs || {};
      if (!Object.keys(subs).length) return send(res, 400, { error: 'No phone has alerts on yet.' });
      const gone = await push.send(subs, { title: 'Test alert · Healthy Hub', body: 'Order alerts work on this phone. New orders will ring like this.', tag: 'test', url: '/owner.html#orders' });
      if (gone.length) await db.update(d => { for (const id of gone) delete d.pushSubs[id]; });
      return send(res, 200, { ok: true, sent: Object.keys(subs).length - gone.length });
    }

    if (a === 'feed-settings') { // switch the live Excel link off/on, or hide full phone numbers in it
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      const b = parse(S.feedSet, body);
      const r = await db.update(d => {
        if (typeof b.off === 'boolean') { d.feedOff = b.off; audit(d, b.off ? 'Excel link switched off' : 'Excel link switched on'); }
        if (typeof b.mask === 'boolean') { d.feedMask = b.mask; audit(d, b.mask ? 'Excel link hides phone numbers' : 'Excel link shows phone numbers'); }
        return { feedOff: !!d.feedOff, feedMask: !!d.feedMask };
      });
      return send(res, 200, r);
    }

    if (a === 'feed-rotate') {
      const v = await db.update(d => { d.feedV = (d.feedV || 1) + 1; d.feedLog = []; audit(d, 'Excel link changed'); return d.feedV; });
      return send(res, 200, { feedKey: auth.feedKey(v) });
    }

    if (a === 'extras-paid' || a === 'extras-unpaid' || a === 'undo') {
      parse(S.id, body);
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
  } catch (e) { if (!e.status) throw e; fail(res, e); }
}, { name: 'owner', rate: [90, 60e3] });
