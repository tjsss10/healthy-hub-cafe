// Monthly-pass rules, enforced on the server. The numbers live in js/data.js (passRules).
const crypto = require('crypto');
const { menu } = require('./_lib');

const IST = 'Asia/Kolkata';
const today = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: IST }).format(d); // YYYY-MM-DD
const addDays = (ymd, n) => { const d = new Date(ymd + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const daysLeft = ymd => Math.round((new Date(ymd + 'T00:00:00Z') - new Date(today() + 'T00:00:00Z')) / 864e5);
const cleanPhone = p => String(p || '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '').slice(-10);
const err = (status, message) => Object.assign(new Error(message), { status });

function status(m) {
  const left = Math.max(0, (m.mealsTotal || 0) - (m.mealsUsed || 0));
  const dl = daysLeft(m.expires);
  let state = 'active';
  if (!m.active) state = 'paused';
  else if (dl < 0) state = 'expired';
  else if (left <= 0) state = 'used up';
  return { left, daysLeft: dl, state };
}

// What the member wants: one pass dish (n) plus extras (add-on ids and/or drink numbers)
function quote(member, n, extras) {
  const H = menu();
  const m = H.meals.find(x => x.n === Number(n));
  if (!m) throw err(400, 'Pick a dish from the menu.');
  if (!H.passEligible(member.plan, m)) {
    if (m.cat === 'fish') throw err(400, 'Fish dishes are not part of the monthly pass.');
    if (m.cat === 'drinks') throw err(400, 'Drinks are not a pass meal. Add them as extras.');
    if (!m.veg && member.plan === 'veg') throw err(400, 'Your Veg pass covers vegetarian dishes only.');
    throw err(400, `A pass meal covers up to ${H.passRules.proteinCap} g of protein.`);
  }
  // extras: add-on ids or drink numbers, each optionally with a quantity ({ id, qty })
  const want = new Map();
  for (const x of (Array.isArray(extras) ? extras : []).slice(0, 12)) {
    const id = String(typeof x === 'object' && x ? x.id : x), q = Math.max(1, Math.min(6, parseInt(typeof x === 'object' && x ? x.qty : 1, 10) || 1));
    want.set(id, Math.min(6, (want.get(id) || 0) + q));
  }
  const items = [];
  for (const [id, qty] of want) {
    const a = H.addons.find(y => y.id === id);
    if (a) {
      const m2 = String(a.qty).match(/^(\d+)\s*(g|ml)$/); // "50 g" x2 -> "Chicken +100 g"; "1 egg" x2 -> "Egg ×2"
      const base = a.name.replace(/^Single\s+/, '');
      const label = m2 ? `${base} +${+m2[1] * qty} ${m2[2]}` : `${base} ×${qty}`;
      items.push({ id: a.id, name: label, qty, price: a.price * qty }); continue;
    }
    const d = H.meals.find(y => String(y.n) === id.replace(/^D/, '') && y.cat === 'drinks');
    if (d) items.push({ id: 'D' + d.n, name: d.dish + (qty > 1 ? ` ×${qty}` : ''), qty, price: d.price * qty });
  }
  const amt = items.reduce((s, i) => s + i.price, 0);
  return { meal: m, extras: items, extrasAmt: amt };
}

// Every check a pass meal must pass. Throws a clear message if not allowed.
function check(db, member, q) {
  const H = menu();
  const st = status(member);
  if (st.state === 'paused') throw err(403, 'This pass is paused. Please speak to the cafe.');
  if (st.state === 'expired') throw err(403, `This pass expired on ${member.expires}. Renew it at the counter.`);
  if (st.state === 'used up') throw err(403, 'All meals on this pass are used. Renew it at the counter.');
  const due = db.meals.filter(x => x.phone === member.phone && x.extrasStatus === 'due' && !x.undone);
  if (due.length) throw err(402, `Please clear ₹${due.reduce((s, x) => s + x.extrasAmt, 0)} of unpaid extras at the counter before your next pass meal.`);
  const day = today();
  const todayCount = db.meals.filter(x => x.phone === member.phone && x.day === day && !x.undone).length;
  if (todayCount >= H.passRules.perDay) throw err(429, `You've used ${todayCount} pass meals today (limit ${H.passRules.perDay}). See you tomorrow!`);
  return st;
}

function record(db, member, q, { branch, by, extrasStatus, payId, ref }) {
  member.mealsUsed = (member.mealsUsed || 0) + 1;
  const row = {
    id: crypto.randomBytes(5).toString('hex'), t: new Date().toISOString(), day: today(),
    phone: member.phone, name: member.name, plan: member.plan,
    no: member.mealsUsed, of: member.mealsTotal,
    n: q.meal.n, dish: q.meal.dish, pg: q.meal.pg,
    extras: q.extras, extrasAmt: q.extrasAmt,
    extrasStatus: q.extrasAmt ? extrasStatus : 'none', payId: payId || '',
    branch: String(branch || '').slice(0, 60), by, ref: String(ref || '').slice(0, 20),
  };
  db.meals.push(row);
  return row;
}

const publicMember = m => {
  const s = status(m);
  return { phone: m.phone, name: m.name, plan: m.plan, mealsTotal: m.mealsTotal, mealsUsed: m.mealsUsed, start: m.start, expires: m.expires,
    active: m.active, branch: m.branch, paid: m.paid, created: m.created, left: s.left, daysLeft: s.daysLeft, state: s.state };
};

module.exports = { today, addDays, daysLeft, cleanPhone, err, status, quote, check, record, publicMember };
