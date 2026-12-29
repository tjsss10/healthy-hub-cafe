// The live Excel sheet. Built fresh from the cafe's data on every download, so it is always up to date.
//   GET /api/sheet?k=<live key>               -> HealthyHub-Members.xlsx (5 sheets, sorted and styled)
//   GET /api/sheet?k=<live key>&f=csv&tab=members|meals|renewals|daily
// The owner dashboard shows the live link; Excel's Data → From Web uses it and refreshes by itself.
const { menu } = require('./_lib');
const { wrap, send, log, anon, clientIp } = require('./_guard');
const db = require('./_db');
const auth = require('./_auth');
const P = require('./_pass');

const GREEN = 'FF1D4A2D', CREAM = 'FFF3EFE6', SOFT = 'FFE7EFE4', TERRA = 'FFB4532A', RED = 'FFFBE3DE', AMBER = 'FFFFF1D6', GREY = 'FFEDEDED';
const fmtDT = iso => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(iso));
const dateOnly = ymd => { if (!ymd) return null; const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const istParts = iso => { const s = new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString(); return { day: s.slice(0, 10), time: s.slice(11, 16) }; };

// Phone numbers can be shortened in the shared Excel link (98xxxxx210), so a leaked link shows less.
const maskPhone = v => { const s = String(v || ''); return s.length >= 8 ? s.slice(0, 2) + 'xxxxx' + s.slice(-3) : s; };
function build(d, orders = [], opts = {}) {
  const ph = opts.mask ? maskPhone : (v => v);
  const H = menu();
  const planName = id => (H.plans.find(p => p.id === id) || {}).name || id;
  const order = { active: 0, 'used up': 1, expired: 2, paused: 3 };
  const members = Object.values(d.members).map(P.publicMember)
    .sort((a, b) => (order[a.state] - order[b.state]) || (a.daysLeft - b.daysLeft) || a.name.localeCompare(b.name));
  const meals = d.meals.filter(x => !x.undone).slice().sort((a, b) => b.t.localeCompare(a.t));
  const renewals = d.renewals.slice().sort((a, b) => b.t.localeCompare(a.t));
  const ords = orders.slice().sort((a, b) => b.t.localeCompare(a.t));
  const byDay = {};
  const dayRow = k => (byDay[k] = byDay[k] || { orders: 0, sales: 0, meals: 0, people: new Set(), extras: 0 });
  for (const x of meals) { const r = dayRow(x.day); r.meals++; r.people.add(x.phone); r.extras += x.extrasAmt || 0; }
  for (const o of ords) { if (o.status === 'cancelled') continue; const r = dayRow(o.day); r.orders++; r.sales += o.total || 0; }
  const daily = Object.keys(byDay).sort().reverse().slice(0, 120).map(k => ({ day: k, ...byDay[k], people: byDay[k].people.size }));
  const payTxt = { online: 'Paid online ✓', upi: 'UPI (check Paytm)', counter: 'Pay at counter' };
  return {
    planName, members, meals, renewals, daily, ords, live: ords.filter(o => o.status !== 'cancelled'),
    tables: {
      members: { head: ['Name', 'Phone', 'Plan', 'Status', 'Meals left', 'Used', 'Total', 'Start', 'Expires', 'Days left', 'Branch', 'Paid (₹)'],
        rows: members.map(m => [m.name, ph(m.phone), planName(m.plan), m.state[0].toUpperCase() + m.state.slice(1), m.left, m.mealsUsed, m.mealsTotal, dateOnly(m.start), dateOnly(m.expires), m.daysLeft, m.branch || '', m.paid || 0]) },
      meals: { head: ['Date', 'Time', 'Name', 'Phone', 'Plan', 'Meal', 'Dish No.', 'Dish', 'Protein (g)', 'Extras', 'Extras (₹)', 'Extras paid', 'Branch', 'Logged by'],
        rows: meals.map(x => { const t = istParts(x.t); return [dateOnly(t.day), t.time, x.name, ph(x.phone), planName(x.plan), `${x.no} of ${x.of}`, x.n, x.dish, x.pg || '', (x.extras || []).map(e => e.name).join(', '), x.extrasAmt || 0,
          ({ none: '—', due: 'DUE', 'upi-claimed': 'UPI (check Paytm)', 'paid-online': 'Paid online', 'paid-counter': 'Received' })[x.extrasStatus] || x.extrasStatus, x.branch || '', x.by === 'counter' ? 'Counter' : 'Member app']; }) },
      renewals: { head: ['Date', 'Name', 'Phone', 'Plan', 'Type', 'Meals', 'Carried over', 'Paid (₹)', 'Start', 'Expires'],
        rows: renewals.map(r => [dateOnly(istParts(r.t).day), r.name, ph(r.phone), planName(r.plan), r.kind === 'new' ? 'New' : 'Renewal', r.meals, r.carried || 0, r.paid || 0, dateOnly(r.start), dateOnly(r.expires)]) },
      orders: { head: ['Date', 'Time', 'Ref', 'Name', 'Items', 'Qty', 'Total (₹)', 'Payment', 'Money received', 'Branch', 'Type'],
        rows: ords.map(o => { const t = istParts(o.t); return [dateOnly(t.day), t.time, o.ref, o.name,
          o.items.map(i => `${i.n === 'C' ? '' : '#' + i.n + ' '}${i.name} ×${i.qty}${i.addons ? ' + ' + i.addons : ''}`).join('; '), o.qty, o.total,
          payTxt[o.pay] || o.pay, o.status === 'cancelled' ? 'CANCELLED' : o.status === 'paid' ? 'Yes' : 'Not yet', o.branch || '', ({ pickup: 'Pick up', dine: 'Dine in', delivery: 'Delivery' })[o.mode] || o.mode]; }) },
      daily: { head: ['Date', 'Orders', 'Order sales (₹)', 'Pass meals', 'Members served', 'Extras (₹)'], rows: daily.map(x => [dateOnly(x.day), x.orders, x.sales, x.meals, x.people, x.extras]) },
    },
  };
}

async function xlsx(d, orders = [], opts = {}) {
  const ExcelJS = require('exceljs');
  const B = build(d, orders, opts);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'The Healthy Hub Cafe app'; wb.created = new Date();
  const font = { name: 'Calibri', size: 11, color: { argb: 'FF1F2A22' } };
  const now = fmtDT(new Date().toISOString());

  // ---------- Overview ----------
  const o = wb.addWorksheet('Overview', { views: [{ showGridLines: false }], properties: { tabColor: { argb: GREEN } },
    pageSetup: { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1, paperSize: 9 } });
  o.columns = [{ width: 3 }, { width: 30 }, { width: 18 }, { width: 4 }, { width: 30 }, { width: 18 }];
  o.mergeCells('B2:F2'); o.getCell('B2').value = 'The Healthy Hub Cafe';
  o.getCell('B2').font = { name: 'Georgia', size: 22, bold: true, color: { argb: GREEN } };
  o.mergeCells('B3:F3'); o.getCell('B3').value = `Members & monthly pass meals  ·  updated ${now}`;
  o.getCell('B3').font = { ...font, italic: true, color: { argb: 'FF6B746C' } };
  const month = P.today().slice(0, 7);
  const act = B.members.filter(m => m.state === 'active');
  const today = P.today();
  const kpis = [
    ['Orders today', B.live.filter(o => o.day === today).length], ['Order sales today (₹)', B.live.filter(o => o.day === today).reduce((s, o) => s + o.total, 0)],
    ['Orders this month', B.live.filter(o => o.day.startsWith(month)).length], ['Order sales this month (₹)', B.live.filter(o => o.day.startsWith(month)).reduce((s, o) => s + o.total, 0)],
    ['Active members', act.length], ['Pass meals this month', B.meals.filter(x => x.day.startsWith(month)).length],
    ['Pass meals today', B.meals.filter(x => x.day === P.today()).length], ['Meals left (all active passes)', act.reduce((s, m) => s + m.left, 0)],
    ['Passes ending in 7 days', act.filter(m => m.daysLeft <= 7 || m.left <= 3).length], ['Unpaid extras (₹)', B.meals.filter(x => x.extrasStatus === 'due').reduce((s, x) => s + x.extrasAmt, 0)],
    ['Pass sales this month (₹)', B.renewals.filter(r => istParts(r.t).day.startsWith(month)).reduce((s, r) => s + (r.paid || 0), 0)], ['Total members', B.members.length],
  ];
  kpis.forEach(([k, v], i) => {
    const r = 5 + Math.floor(i / 2) * 3, c = i % 2 ? 5 : 2;
    const kc = o.getCell(r, c), vc = o.getCell(r + 1, c);
    kc.value = k.toUpperCase(); kc.font = { ...font, size: 9, bold: true, color: { argb: 'FF6B746C' } };
    vc.value = v; vc.font = { name: 'Georgia', size: 20, bold: true, color: { argb: /Unpaid/.test(k) && v ? TERRA : GREEN } };
    vc.numFmt = /₹/.test(k) ? '"₹"#,##0' : '#,##0'; vc.alignment = { horizontal: 'left' };
    [kc, vc].forEach(x => { x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: CREAM } }; });
    o.getCell(r, c + 1).fill = o.getCell(r + 1, c + 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: CREAM } };
  });
  // Dish popularity + branches
  const top = {}, br = {};
  B.meals.forEach(x => { top[x.dish] = (top[x.dish] || 0) + 1; const b = x.branch || '—'; br[b] = (br[b] || 0) + 1; });
  const mini = (r0, c, title, obj) => {
    o.getCell(r0, c).value = title; o.getCell(r0, c).font = { ...font, bold: true, color: { argb: 'FFFFFFFF' } };
    o.getCell(r0, c).fill = o.getCell(r0, c + 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } };
    o.getCell(r0, c + 1).value = 'Meals'; o.getCell(r0, c + 1).font = { ...font, bold: true, color: { argb: 'FFFFFFFF' } };
    Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, 8).forEach(([k, v], i) => {
      o.getCell(r0 + 1 + i, c).value = k; o.getCell(r0 + 1 + i, c + 1).value = v;
      if (i % 2) o.getCell(r0 + 1 + i, c).fill = o.getCell(r0 + 1 + i, c + 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SOFT } };
    });
  };
  mini(24, 2, 'Most ordered pass meals', top); mini(24, 5, 'Pass meals by branch', br);
  o.getCell('B34').value = 'Sheets: Orders · Members · Pass meals · Renewals · Daily. Each one is a sortable, filterable table. Data → Refresh All pulls the latest.';
  o.getCell('B34').font = { ...font, size: 9, italic: true, color: { argb: 'FF6B746C' } };

  // ---------- Data sheets as Excel tables ----------
  const sheet = (name, key, widths, fmt, colour, tableName) => {
    const t = B.tables[key];
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }], properties: { tabColor: { argb: colour } },
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
    ws.columns = widths.map(w => ({ width: w }));
    ws.addTable({ name: tableName || name.replace(/\W/g, ''), ref: 'A1', headerRow: true, style: { theme: 'TableStyleMedium7', showRowStripes: true },
      columns: t.head.map(h => ({ name: h, filterButton: true })), rows: t.rows.length ? t.rows : [t.head.map(() => null)] });
    ws.getRow(1).height = 22;
    ws.getRow(1).eachCell(c => { c.font = { ...font, bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } }; c.alignment = { vertical: 'middle' }; });
    for (let r = 2; r <= t.rows.length + 1; r++) {
      const row = ws.getRow(r);
      row.eachCell({ includeEmpty: true }, (c, ci) => { c.font = font; if (fmt[ci]) c.numFmt = fmt[ci]; });
      if (fmt.paint) fmt.paint(row, t.rows[r - 2]);
    }
    return ws;
  };
  const fill = argb => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
  sheet('Members', 'members', [24, 14, 22, 11, 11, 8, 8, 13, 13, 10, 30, 11],
    { 8: 'dd mmm yyyy', 9: 'dd mmm yyyy', 12: '"₹"#,##0', paint: (row, v) => {
      const st = String(v[3]).toLowerCase(), left = v[4], dl = v[9];
      const c = st === 'expired' ? RED : st !== 'active' ? GREY : (dl <= 7 || left <= 3) ? AMBER : null;
      if (c) row.eachCell({ includeEmpty: true }, x => { x.fill = fill(c); });
      row.getCell(4).font = { ...font, bold: true, color: { argb: st === 'active' ? GREEN : st === 'expired' ? 'FFB42318' : 'FF6B746C' } };
      row.getCell(5).font = { ...font, bold: true };
    } }, GREEN);
  sheet('Pass meals', 'meals', [13, 8, 22, 13, 20, 10, 9, 28, 11, 28, 10, 15, 30, 13],
    { 1: 'dd mmm yyyy', 11: '"₹"#,##0', paint: (row, v) => { if (v[11] === 'DUE') { row.getCell(12).fill = fill(RED); row.getCell(12).font = { ...font, bold: true, color: { argb: 'FFB42318' } }; } } }, TERRA);
  sheet('Orders', 'orders', [13, 8, 10, 20, 60, 6, 11, 18, 14, 30, 10],
    { 1: 'dd mmm yyyy', 7: '"₹"#,##0', paint: (row, v) => { if (v[8] !== 'Yes') { row.getCell(9).fill = fill(AMBER); } } }, 'FF2E6B3F', 'OrdersList');
  // Table names must stay stable: the owner's connected Excel file looks tables up by name.
  sheet('Renewals', 'renewals', [13, 22, 13, 22, 10, 8, 12, 11, 13, 13], { 1: 'dd mmm yyyy', 8: '"₹"#,##0', 9: 'dd mmm yyyy', 10: 'dd mmm yyyy' }, 'FFC79A3B');
  sheet('Daily', 'daily', [16, 10, 16, 12, 16, 12], { 1: 'dd mmm yyyy (ddd)', 3: '"₹"#,##0', 6: '"₹"#,##0' }, 'FF5C8A4E');
  return wb.xlsx.writeBuffer();
}

function csv(d, tab, orders, opts = {}) {
  const B = build(d, orders, opts), t = B.tables[tab] || B.tables.members;
  const cell = v => { if (typeof v === 'string' && /^[=+\-@\t\r]/.test(v)) v = "'" + v; // no spreadsheet formulas from data
    if (v instanceof Date) v = v.toISOString().slice(0, 10); v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return '\ufeff' + [t.head, ...t.rows].map(r => r.map(cell).join(',')).join('\r\n');
}

// GET only. Owner session cookie, or the private live key (?k=) that Excel uses. The key can be changed in the dashboard.
// The live key can also be switched off, and can hide full phone numbers. Every use of the key is remembered
// (time, app, hashed address) so the owner can see if the link is being opened from somewhere unexpected.
const appOf = ua => /Microsoft\.Data\.Mashup|PowerQuery|Excel|Microsoft Office/i.test(ua) ? 'Excel'
  : /Google|Apps ?Script|docs\.google/i.test(ua) ? 'Google Sheets' : /Mozilla/i.test(ua) ? 'Web browser' : 'Other';
module.exports = wrap(async (req, res) => {
  const q = req.query || {};
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (!db.configured()) return send(res, 503, { error: 'Storage is not connected.' });
  try {
    let d = await db.load();
    const who = auth.sessionOf(req, d, 'o'), owner = !!(who && who.mfa);
    const byKey = !owner && auth.feedOk(String(q.k || ''), d.feedV || 1);
    if (!owner && !byKey) { log('warn', 'sheet_denied', { ip: anon(clientIp(req)) }); return send(res, 401, { error: 'Owner only' }); }
    if (byKey && d.feedOff) return send(res, 403, { error: 'The live Excel link is switched off. Turn it on in the owner dashboard.' });
    if (byKey) { // remember this use (at most once every 6 hours per address and app, to save storage writes)
      const e = { t: new Date().toISOString(), ip: anon(clientIp(req)), app: appOf(String(req.headers['user-agent'] || '')) };
      const seen = (d.feedLog || []).find(x => x.ip === e.ip && x.app === e.app);
      if (!seen || Date.now() - Date.parse(seen.t) > 6 * 3600e3) {
        d = await db.update(dd => { dd.feedLog = [e, ...(dd.feedLog || []).filter(x => !(x.ip === e.ip && x.app === e.app))].slice(0, 40); return dd; }).catch(() => d) || d;
      }
    }
    const opts = { mask: byKey && !!d.feedMask };
    const ym = P.today().slice(0, 7), prev = P.addDays(ym + '-01', -1).slice(0, 7);
    const [oNow, oPrev] = await Promise.all([db.load({ path: db.ordersPath(ym) }), db.load({ path: db.ordersPath(prev) })]);
    const orders = [...oPrev.orders, ...oNow.orders];
    if (q.f === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      return res.status(200).send(csv(d, String(q.tab || 'members'), orders, opts));
    }
    const buf = await xlsx(d, orders, opts);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="HealthyHub-Members-${P.today()}.xlsx"`);
    res.status(200).send(Buffer.from(buf));
  } catch (e) { send(res, 500, { error: 'Could not build the sheet.' }); }
}, { name: 'sheet', methods: ['GET'], rate: [30, 60e3] });
module.exports.build = build; module.exports.xlsx = xlsx;
