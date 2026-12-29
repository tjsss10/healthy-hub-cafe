/* Owner dashboard: members, pass meals, renewals, live Excel. Talks to /api/owner and /api/sheet. */
(() => {
  const H = window.HH;
  const $ = (s, r = document) => r.querySelector(s);
  const app = $('#app');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = n => '₹' + Number(n || 0).toLocaleString('en-IN');
  const pad = n => String(n).padStart(2, '0');
  const planName = id => (H.plans.find(p => p.id === id) || {}).name || id;
  const dShort = ymd => ymd ? new Date(ymd + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' }) : '';
  const tShort = iso => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const phoneFmt = p => String(p).replace(/(\d{5})(\d{5})/, '$1 $2');
  try { localStorage.removeItem('hh-otoken'); } catch (e) {} // old sign-in tokens: no longer used (the session lives in an HttpOnly cookie)
  const S = { data: null, tab: 'orders', q: '', filter: 'all', mealsDay: 'today', ordDay: 'today', ordBranch: 'all' };

  let tT;
  const toast = (m, bad) => { const t = $('#toast'); t.textContent = m; t.className = 'toast on' + (bad ? ' bad' : ''); clearTimeout(tT); tT = setTimeout(() => t.className = 'toast', 2600); };
  async function api(a, body) {
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 20000);
    let r;
    try { r = await fetch('/api/owner?a=' + a, { method: body ? 'POST' : 'GET', cache: 'no-store', credentials: 'same-origin', signal: ctl.signal,
      headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }); }
    catch (e) { throw Object.assign(new Error('The internet is slow or offline. Check the connection and try again.'), { net: true }); }
    finally { clearTimeout(tm); }
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && !['login', 'login-code'].includes(a)) { S.data = null; login(); throw new Error('Please log in again.'); }
    if (!r.ok) throw Object.assign(new Error(j.message || j.error || 'Could not reach the server.'), { code: j.error });
    return j;
  }

  /* ---------- login: password, then the 6-digit code from the authenticator app ---------- */
  function login(msg) {
    $('#refresh').hidden = $('#logout').hidden = true;
    app.innerHTML = `<div class="login">
      <img src="assets/brand/logo.png" alt="">
      <h2 class="serif">Owner login</h2><p>Members, pass meals and the live Excel sheet. Cafe owner only.</p>
      <input class="in" id="pw" type="password" placeholder="Owner password" autocomplete="current-password" maxlength="200">
      ${msg ? `<div class="err">${esc(msg)}</div>` : ''}
      <button class="btn p w" id="go" style="margin-top:12px">Continue</button></div>`;
    const go = async () => {
      const b = $('#go'); b.disabled = true; b.textContent = 'Checking…';
      try { const r = await api('login', { password: $('#pw').value }); r.step === 'setup' ? setupMfa(r) : askCode(r.ticket); }
      catch (e) { login(e.message); }
    };
    $('#go').onclick = go; $('#pw').onkeydown = e => { if (e.key === 'Enter') go(); }; $('#pw').focus();
  }
  function codeBox(ticket, msg) {
    const go = async () => {
      const b = $('#cgo'); b.disabled = true; b.textContent = 'Checking…';
      try {
        const r = await api('login-code', { ticket, code: $('#code').value.trim() });
        if (r.recovery) return showRecovery(r.recovery);
        if (r.recoveryLeft != null) toast(`Recovery code used · ${r.recoveryLeft} left`, r.recoveryLeft < 2);
        load();
      } catch (e) { const er = $('#cerr'); er.textContent = e.message; er.hidden = false; b.disabled = false; b.textContent = 'Log in'; if (/password again/.test(e.message)) setTimeout(() => login(e.message), 900); }
    };
    $('#cgo').onclick = go; $('#code').onkeydown = e => { if (e.key === 'Enter') go(); }; $('#code').focus();
  }
  function askCode(ticket) {
    app.innerHTML = `<div class="login"><img src="assets/brand/logo.png" alt="">
      <h2 class="serif">Enter your code</h2><p>Open your authenticator app and type the 6-digit code for <b>Healthy Hub Cafe</b>. Lost your phone? Type one of your recovery codes.</p>
      <input class="in" id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="11" placeholder="123456" style="font-size:22px;letter-spacing:.3em;text-align:center">
      <div class="err" id="cerr" hidden></div>
      <button class="btn p w" id="cgo" style="margin-top:12px">Log in</button></div>`;
    codeBox(ticket);
  }
  function setupMfa(r) {
    let svg = '';
    try { const q = qrcode(0, 'M'); q.addData(r.otpauth); q.make(); svg = q.createSvgTag({ cellSize: 5, margin: 2, scalable: true }); } catch (e) {}
    app.innerHTML = `<div class="login" style="max-width:420px"><img src="assets/brand/logo.png" alt="">
      <h2 class="serif">Protect the owner login</h2>
      <p>One-time setup. Install <b>Google Authenticator</b> or <b>Microsoft Authenticator</b> on the owner's phone, tap <b>+</b>, and scan this code.</p>
      <div style="background:#fff;border-radius:14px;padding:10px;width:220px;margin:12px auto">${svg}</div>
      <p style="font-size:13px">Can't scan? Enter this key in the app:<br><code style="font-size:14px;word-break:break-all;user-select:all">${esc(r.secret.replace(/(.{4})/g, '$1 ').trim())}</code></p>
      <label class="l" style="margin-top:10px">Then type the 6-digit code it shows</label>
      <input class="in" id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456" style="font-size:22px;letter-spacing:.3em;text-align:center">
      <div class="err" id="cerr" hidden></div>
      <button class="btn p w" id="cgo" style="margin-top:12px">Turn on &amp; log in</button></div>`;
    codeBox(r.ticket);
  }
  function showRecovery(codes) {
    app.innerHTML = `<div class="login" style="max-width:420px"><img src="assets/brand/logo.png" alt="">
      <h2 class="serif">Save your recovery codes</h2>
      <p>If the phone with the authenticator is lost, each of these codes works <b>once</b> instead of the 6-digit code. Write them down or keep a photo somewhere safe. They are shown only now.</p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:14px 0;font:700 17px ui-monospace,monospace;user-select:all">${codes.map(c => `<span style="background:#fff;border-radius:10px;padding:10px;text-align:center">${esc(c)}</span>`).join('')}</div>
      <button class="btn p w" id="rgo">I've saved them · open the dashboard</button></div>`;
    $('#rgo').onclick = () => load();
  }

  /* ---------- data ---------- */
  async function load() {
    if (!S.data) app.innerHTML = '<div class="empty" style="margin-top:30px">Loading…</div>';
    try {
      const before = S.data ? new Set((S.data.orders || []).map(o => o.id)) : null;
      S.data = await api('data'); S.at = new Date(); render();
      if (before && (S.data.orders || []).some(o => !before.has(o.id))) chime();
      if (!P.checked) checkPush();
    }
    catch (e) {
      if (e.net && !S.data) { app.innerHTML = `<div class="login"><h2 class="serif">Can't connect</h2><p>${esc(e.message)}</p><button class="btn p" id="retry" style="width:100%;margin-top:14px">Try again</button></div>`; $('#retry').onclick = () => { app.innerHTML = '<div class="empty" style="margin-top:30px">Loading…</div>'; load(); }; return; }
      if (e.net) { toast(e.message, true); return; }
      if (S.data !== null || !/log in/i.test(e.message)) app.innerHTML = `<div class="err" style="margin-top:30px">${esc(e.message)}</div>`;
    }
  }

  function kpis() {
    const d = S.data, act = d.members.filter(m => m.state === 'active'), month = d.today.slice(0, 7);
    const live = d.meals.filter(x => !x.undone);
    const due = live.filter(x => x.extrasStatus === 'due').reduce((s, x) => s + x.extrasAmt, 0);
    const soon = act.filter(m => m.daysLeft <= 7 || m.left <= 3).length;
    const sales = d.renewals.filter(r => r.t.slice(0, 7) === month).reduce((s, r) => s + (r.paid || 0), 0);
    const ords = (d.orders || []).filter(o => o.status !== 'cancelled'), tod = ords.filter(o => o.day === d.today);
    return `<div class="kpis">
      <div class="kpi"><small>Orders today</small><b>${tod.length}</b></div>
      <div class="kpi"><small>Order sales today</small><b>${inr(tod.reduce((s, o) => s + o.total, 0))}</b></div>
      <div class="kpi"><small>Order sales this month</small><b>${inr(ords.filter(o => o.day.startsWith(month)).reduce((s, o) => s + o.total, 0))}</b></div>
      <div class="kpi"><small>Active members</small><b>${act.length}</b></div>
      <div class="kpi"><small>Pass meals today</small><b>${live.filter(x => x.day === d.today).length}</b></div>
      <div class="kpi"><small>Pass meals this month</small><b>${live.filter(x => x.day.startsWith(month)).length}</b></div>
      <div class="kpi ${soon ? 'warn' : ''}"><small>Ending soon</small><b>${soon}</b></div>
      <div class="kpi ${due ? 'warn' : ''}"><small>Unpaid extras</small><b>${inr(due)}</b></div>
      <div class="kpi"><small>Pass sales this month</small><b>${inr(sales)}</b></div>
    </div>`;
  }

  function render() {
    $('#refresh').hidden = $('#logout').hidden = false;
    app.innerHTML = kpis() + `
      ${S.data.pwChanged ? '' : `<p class="s" style="margin:0 0 10px;padding:10px 14px;border-radius:12px;background:#FDECEA;color:#B42318;font-weight:700">Change the owner password before you start: <button class="act t" data-tab="excel">Change it</button></p>`}
      <div class="tabs">${[['orders', 'Orders'], ['members', 'Members'], ['meals', 'Pass meals'], ['add', '+ Add member'], ['excel', 'Excel & backups']].map(([k, v]) => `<button class="tab ${S.tab === k ? 'on' : ''}" data-tab="${k}">${v}</button>`).join('')}</div>
      <div id="pane"></div><p class="updated">Updated ${S.at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</p>`;
    ({ orders: paneOrders, members: paneMembers, meals: paneMeals, add: paneAdd, excel: paneExcel })[S.tab]();
  }

  const stateOf = m => m.state === 'active' && (m.daysLeft <= 7 || m.left <= 3) ? 'soon' : m.state === 'used up' ? 'used' : m.state;
  const stateTxt = { active: 'Active', soon: 'Ending soon', expired: 'Expired', used: 'Used up', paused: 'Paused' };

  function paneMembers() {
    const order = { soon: 0, active: 1, used: 2, expired: 3, paused: 4 };
    let ms = S.data.members.slice().sort((a, b) => (order[stateOf(a)] - order[stateOf(b)]) || (a.daysLeft - b.daysLeft) || a.name.localeCompare(b.name));
    if (S.filter !== 'all') ms = ms.filter(m => stateOf(m) === S.filter || (S.filter === 'active' && stateOf(m) === 'soon'));
    if (S.q) { const q = S.q.toLowerCase(); ms = ms.filter(m => m.name.toLowerCase().includes(q) || m.phone.includes(q.replace(/\D/g, '') || '¤')); }
    $('#pane').innerHTML = `
      <div class="bar"><input class="in" id="q" placeholder="Search name or phone" value="${esc(S.q)}">
        ${['all', 'active', 'soon', 'expired', 'used'].map(f => `<button class="chip ${S.filter === f ? 'on' : ''}" data-f="${f}">${f === 'all' ? 'All' : stateTxt[f]}</button>`).join('')}</div>
      ${ms.length ? `<div class="scroll"><table class="tbl"><thead><tr><th>Member</th><th class="hide-m">Plan</th><th>Meals left</th><th class="hide-m">Expires</th><th>Status</th><th></th></tr></thead><tbody>
      ${ms.map(m => `<tr>
        <td class="who"><b>${esc(m.name)}</b><small>${phoneFmt(m.phone)} · ${m.plan === 'veg' ? 'Veg' : 'Non-veg'}${m.branch ? ' · ' + esc(m.branch.split(' (')[0]) : ''}</small></td>
        <td class="hide-m">${m.plan === 'veg' ? 'Veg' : 'Non-veg'}</td>
        <td><div class="meter"><b>${m.left}</b><i><s style="width:${Math.round(m.left / Math.max(1, m.mealsTotal) * 100)}%"></s></i><small>/${m.mealsTotal}</small></div></td>
        <td class="hide-m">${dShort(m.expires)}<br><small style="color:var(--muted)">${m.daysLeft >= 0 ? m.daysLeft + ' days left' : 'ended'}</small></td>
        <td><span class="pill ${stateOf(m)}">${stateTxt[stateOf(m)]}</span></td>
        <td><div class="acts"><button class="act t" data-serve="${m.phone}" ${m.state === 'active' ? '' : 'disabled'}>Serve meal</button><button class="act" data-more="${m.phone}">More</button></div></td></tr>`).join('')}
      </tbody></table></div>` : `<div class="empty">${S.data.members.length ? 'No members match.' : 'No members yet. Add the first one in “+ Add member”.'}</div>`}`;
    const q = $('#q'); q.oninput = () => { S.q = q.value; const p = q.selectionStart; paneMembers(); const n = $('#q'); n.focus(); n.setSelectionRange(p, p); };
  }

  const payTxt = { online: 'Paid online', upi: 'UPI', counter: 'At counter' };
  /* ---------- order alerts on this phone (Web Push) ---------- */
  const PUSH_OK = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const IOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const STANDALONE = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const P = { sub: null, checked: false, busy: false, install: null };
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); P.install = e; if ($('#alerts')) $('#alerts').outerHTML = alertsBar(); });
  window.addEventListener('appinstalled', () => { P.install = null; toast('HH Owner added to your home screen'); if ($('#alerts')) $('#alerts').outerHTML = alertsBar(); });
  const swReady = () => navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready);
  const u8 = b64 => { const s = atob((b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, c => c.charCodeAt(0)); };
  const subId = async ep => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ep)))].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
  const deviceName = () => (IOS ? 'iPhone' : /Android/i.test(navigator.userAgent) ? 'Android phone' : 'Computer') + ' · ' + new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  async function checkPush() { // is this phone already getting alerts? Re-register quietly if the server forgot it.
    if (!PUSH_OK || !S.data) return;
    try {
      const reg = await swReady(); P.sub = await reg.pushManager.getSubscription(); P.checked = true;
      if (P.sub && Notification.permission === 'granted') {
        const id = await subId(P.sub.endpoint);
        if (!(S.data.pushDevices || []).some(x => x.id === id)) { await api('push-subscribe', { sub: P.sub.toJSON(), label: deviceName() }); S.data.pushDevices = [...(S.data.pushDevices || []), { id, label: deviceName(), t: new Date().toISOString() }]; }
      }
    } catch (e) { P.checked = true; }
    if (S.tab === 'orders' && $('#alerts')) $('#alerts').outerHTML = alertsBar();
  }
  function alertsBar() {
    const on = P.sub && PUSH_OK && Notification.permission === 'granted', n = (S.data.pushDevices || []).length;
    let body;
    if (!PUSH_OK && IOS && !STANDALONE) body = `<b>🔔 Order alerts on iPhone:</b> tap <b>Share</b> → <b>Add to Home Screen</b>, open <b>HH Owner</b> from the home screen and log in, then turn alerts on here. (iPhone allows alerts only from the home-screen app.)`;
    else if (!PUSH_OK) body = `<b>🔔 Order alerts</b> don't work in this browser. Use <b>Chrome</b> on Android, or Safari on iPhone from the home-screen icon.`;
    else if (Notification.permission === 'denied') body = `<b>🔔 Alerts are blocked</b> for this site. Open the browser's site settings → <b>Notifications</b> → <b>Allow</b>, then reload.`;
    else if (on) body = `<b>🔔 Order alerts are ON on this phone.</b> Every new order rings here, even when the app is closed.${n > 1 ? ` (${n} phones get alerts)` : ''}
        <span style="display:inline-flex;gap:6px;margin-left:6px"><button class="act t" id="pTest">Send test</button><button class="act" id="pOff">Turn off</button></span>`;
    else body = `<b>🔔 Get a ring for every new order</b> on this phone, even when the app is closed.${n ? ` (${n} other phone${n > 1 ? 's' : ''} already get alerts)` : ''}
        <button class="act t" id="pOn" style="margin-left:6px">Turn on alerts</button>`;
    const inst = P.install && !STANDALONE ? `<br><button class="act" id="pInstall" style="margin-top:6px">📲 Add HH Owner app to home screen</button>` : '';
    return `<p id="alerts" class="s" style="margin:0 0 12px;padding:10px 14px;border-radius:12px;background:${on ? '#E7F2E4' : '#FFF4E0'};line-height:1.6">${body}${inst}</p>`;
  }
  async function pushOn() {
    if (P.busy) return; P.busy = true;
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('Alerts were not allowed. Allow notifications for this site and try again.');
      const reg = await swReady();
      P.sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: u8(S.data.pushKey) });
      const r = await api('push-subscribe', { sub: P.sub.toJSON(), label: deviceName() });
      S.data.pushDevices = [...(S.data.pushDevices || []).filter(x => x.id !== r.id), { id: r.id, label: deviceName(), t: new Date().toISOString() }];
      toast('Order alerts are on. Sending a test…');
      await api('push-test', {}).catch(() => {});
    } catch (e) { toast(e.message || 'Could not turn alerts on', true); }
    P.busy = false; if ($('#alerts')) $('#alerts').outerHTML = alertsBar();
  }
  async function pushOff() {
    try { if (P.sub) { const ep = P.sub.endpoint; await P.sub.unsubscribe().catch(() => {}); await api('push-unsubscribe', { endpoint: ep }); const id = await subId(ep); S.data.pushDevices = (S.data.pushDevices || []).filter(x => x.id !== id); } P.sub = null; toast('Alerts are off on this phone'); }
    catch (e) { toast(e.message, true); }
    if ($('#alerts')) $('#alerts').outerHTML = alertsBar();
  }
  // a short two-note chime when a new order arrives while the dashboard is open
  let AC = null;
  function chime() {
    try {
      AC = AC || new (window.AudioContext || window.webkitAudioContext)();
      [[880, 0], [1320, .18]].forEach(([f, at]) => { const o = AC.createOscillator(), g = AC.createGain(); o.frequency.value = f; o.type = 'sine';
        g.gain.setValueAtTime(0.0001, AC.currentTime + at); g.gain.exponentialRampToValueAtTime(0.35, AC.currentTime + at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, AC.currentTime + at + 0.5);
        o.connect(g).connect(AC.destination); o.start(AC.currentTime + at); o.stop(AC.currentTime + at + 0.55); });
    } catch (e) {}
    try { navigator.vibrate && navigator.vibrate([200, 80, 200]); } catch (e) {}
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => {
    const m = e.data || {};
    if (m.hh === 'order' && S.data) { if (m.tag !== 'test') { chime(); toast('New order!'); } load(); }
    if (m.hh === 'open-orders' && S.data) { S.tab = 'orders'; load(); }
  });

  function paneOrders() {
    const d = S.data;
    let rows = (d.orders || []).slice().reverse();
    if (S.ordDay === 'today') rows = rows.filter(o => o.day === d.today);
    if (S.ordDay === 'open') rows = rows.filter(o => o.status !== 'paid' && o.status !== 'cancelled');
    if (S.ordBranch !== 'all') rows = rows.filter(o => (o.branch || '').startsWith(S.ordBranch));
    const sum = rows.filter(o => o.status !== 'cancelled').reduce((s, o) => s + o.total, 0);
    $('#pane').innerHTML = `${alertsBar()}
      <div class="bar">${[['today', 'Today'], ['open', 'Money not confirmed'], ['all', 'Last 2 months']].map(([k, v]) => `<button class="chip ${S.ordDay === k ? 'on' : ''}" data-od="${k}">${v}</button>`).join('')}
        <select class="in" id="oBr" style="flex:0 1 230px;height:38px">${[['all', 'All branches'], ...H.branches.map(b => [b.name, b.label])].map(([k, v]) => `<option value="${k}" ${S.ordBranch === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <p style="margin:-4px 0 12px;font-weight:800;color:var(--green)">${rows.length} order${rows.length === 1 ? '' : 's'} · ${inr(sum)}</p>
      ${rows.length ? `<div class="scroll"><table class="tbl"><thead><tr><th>Time</th><th>Customer</th><th>Items</th><th class="r">Total</th><th>Payment</th><th class="hide-m">Branch</th><th></th></tr></thead><tbody>
      ${rows.slice(0, 400).map(o => `<tr${o.status === 'cancelled' ? ' style="opacity:.45;text-decoration:line-through"' : ''}>
        <td>${tShort(o.t)}<br><small style="color:var(--muted)">${esc(o.ref)}</small></td>
        <td class="who"><b>${esc(o.name)}</b><small>${({ pickup: 'Pick up', dine: 'Dine in', delivery: 'Delivery' })[o.mode] || ''}${o.verified === false ? ' · <span title="This device did not pass the bot check. Confirm the order before cooking.">unverified</span>' : ''}</small></td>
        <td style="min-width:200px">${o.items.map(i => `${i.n === 'C' ? '' : `<b>#${i.n}</b> `}${esc(i.name)} ×${i.qty}${i.addons ? `<br><small style="color:var(--muted)">+ ${esc(i.addons)}</small>` : ''}`).join('<br>')}</td>
        <td class="r"><b>${inr(o.total)}</b></td>
        <td><span class="pill ${o.status === 'paid' ? 'ok' : o.pay === 'counter' ? 'soon' : 'due'}">${o.status === 'cancelled' ? 'Cancelled' : o.status === 'paid' ? (o.pay === 'online' ? 'Paid online' : 'Received') : o.pay === 'upi' ? 'UPI — check Paytm' : 'Pay at counter'}</span></td>
        <td class="hide-m">${esc((o.branch || '').split(' (')[0])}</td>
        <td><div class="acts">${o.status === 'cancelled' ? `<button class="act" data-ocancel="${o.id}" data-ym="${o.day.slice(0, 7)}" data-v="0">Restore</button>` : `${o.pay !== 'online' ? `<button class="act ${o.status === 'paid' ? '' : 't'}" data-opaid="${o.id}" data-ym="${o.day.slice(0, 7)}" data-v="${o.status === 'paid' ? 0 : 1}">${o.status === 'paid' ? 'Undo' : 'Money received'}</button>` : ''}${o.status !== 'paid' ? `<button class="act" data-ocancel="${o.id}" data-ym="${o.day.slice(0, 7)}" data-v="1" title="Fake, test or never collected">Cancel</button>` : ''}`}</div></td></tr>`).join('')}
      </tbody></table></div>` : `<div class="empty">${S.ordDay === 'today' ? 'No app orders yet today. They appear here by themselves.' : 'Nothing here.'}</div>`}`;
    $('#oBr').onchange = e => { S.ordBranch = e.target.value; paneOrders(); };
  }

  function paneMeals() {
    const d = S.data;
    let rows = d.meals.slice().reverse();
    if (S.mealsDay === 'today') rows = rows.filter(x => x.day === d.today);
    if (S.mealsDay === 'due') rows = rows.filter(x => ['due', 'upi-claimed'].includes(x.extrasStatus) && !x.undone);
    $('#pane').innerHTML = `
      <div class="bar">${[['today', 'Today'], ['due', 'Extras to check'], ['all', 'All']].map(([k, v]) => `<button class="chip ${S.mealsDay === k ? 'on' : ''}" data-md="${k}">${v}</button>`).join('')}</div>
      ${rows.length ? `<div class="scroll"><table class="tbl"><thead><tr><th>Time</th><th>Member</th><th>Dish</th><th>Meal</th><th>Extras</th><th class="hide-m">Branch</th><th></th></tr></thead><tbody>
      ${rows.slice(0, 300).map(x => `<tr style="${x.undone ? 'opacity:.45;text-decoration:line-through' : ''}">
        <td>${tShort(x.t)}<br><small style="color:var(--muted)">${x.by === 'counter' ? 'Counter' : 'App'}</small></td>
        <td class="who"><b>${esc(x.name)}</b><small>${phoneFmt(x.phone)}</small></td>
        <td>No. ${pad(x.n)} · ${esc(x.dish)}</td><td>${x.no}/${x.of}</td>
        <td>${x.extrasAmt ? `${inr(x.extrasAmt)} <span class="pill ${x.extrasStatus === 'due' ? 'due' : x.extrasStatus === 'upi-claimed' ? 'soon' : 'ok'}">${x.extrasStatus === 'due' ? 'DUE' : x.extrasStatus === 'upi-claimed' ? 'UPI — check' : x.extrasStatus === 'paid-online' ? 'Paid online' : 'Received'}</span><br><small style="color:var(--muted)">${esc((x.extras || []).map(e => e.name).join(', '))}</small>` : '—'}</td>
        <td class="hide-m">${esc(x.branch)}</td>
        <td><div class="acts">${['due', 'upi-claimed'].includes(x.extrasStatus) && !x.undone ? `<button class="act t" data-paid="${x.id}">Received</button>` : ''}${x.extrasStatus === 'upi-claimed' && !x.undone ? `<button class="act" data-unpaid="${x.id}">Not received</button>` : ''}${!x.undone ? `<button class="act" data-undo="${x.id}">Undo</button>` : ''}</div></td></tr>`).join('')}
      </tbody></table></div>` : `<div class="empty">${S.mealsDay === 'today' ? 'No pass meals yet today.' : 'Nothing here.'}</div>`}`;
  }

  function paneAdd() {
    const today = S.data.today;
    $('#pane').innerHTML = `<div class="card" style="max-width:620px">
      <h3>Add a member</h3><p class="s">After they pay for a pass at the counter. They get a 4-digit PIN to log in to the app.</p>
      <div class="grid2">
        <div><label class="l">Name</label><input class="in" id="aName" placeholder="Full name" maxlength="50"></div>
        <div><label class="l">Phone</label><input class="in" id="aPhone" inputmode="numeric" placeholder="10-digit mobile" maxlength="14"></div>
        <div><label class="l">Plan</label><select class="in" id="aPlan">${H.plans.map(p => `<option value="${p.id}">${p.name} · ${inr(p.price)}</option>`).join('')}</select></div>
        <div><label class="l">Amount paid (₹)</label><input class="in" id="aPaid" inputmode="numeric" value="${H.plans[0].price}"></div>
        <div><label class="l">Start date</label><input class="in" id="aStart" type="date" value="${today}"></div>
        <div><label class="l">Home branch</label><select class="in" id="aBranch">${H.branches.map(b => `<option>${b.label}</option>`).join('')}</select></div>
      </div>
      <button class="btn p w" id="aGo" style="margin-top:18px">Create member account</button>
      <div id="aOut"></div></div>`;
    $('#aPlan').onchange = e => { $('#aPaid').value = (H.plans.find(p => p.id === e.target.value) || {}).price; };
    $('#aGo').onclick = async () => {
      const b = $('#aGo'); b.disabled = true;
      try {
        const r = await api('member-add', { name: $('#aName').value, phone: $('#aPhone').value, plan: $('#aPlan').value, paid: $('#aPaid').value, start: $('#aStart').value, branch: $('#aBranch').value });
        $('#aOut').innerHTML = pinCard(r.member, r.pin, true);
        toast('Member added'); S.data = await api('data'); S.at = new Date();
      } catch (e) { toast(e.message, true); }
      b.disabled = false;
    };
  }
  function pinCard(m, pin, isNew) {
    const msg = `Hi ${m.name.split(' ')[0]}! ${isNew ? 'Welcome to The Healthy Hub Cafe monthly pass' : 'Your new Healthy Hub Cafe PIN'} 🥗\n\nLog in on the app: ${location.origin}/#pass\nPhone: ${m.phone}\nPIN: ${pin}\n\n${planName(m.plan)} · ${m.mealsTotal} meals · valid till ${dShort(m.expires)}.\nPlease keep your PIN private.`;
    return `<div class="pinbox"><small>${isNew ? `${esc(m.name)}'s` : 'New'} PIN — shown only once</small><b>${pin}</b>
      <a class="btn wa w" target="_blank" rel="noopener" href="https://wa.me/91${m.phone}?text=${encodeURIComponent(msg)}">Send PIN to ${esc(m.name.split(' ')[0])} on WhatsApp</a></div>`;
  }

  // Who has used the live Excel link lately. Each different address is a different device or network.
  function feedCard() {
    const log = S.data.feedLog || [], week = Date.now() - 7 * 864e5;
    const places = new Set(log.filter(x => Date.parse(x.t) > week && x.app !== 'Google Sheets').map(x => x.ip)).size;
    const browser = log.some(x => Date.parse(x.t) > week && x.app === 'Web browser');
    const warn = places > 3 || browser;
    const when = t => new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    return `<div class="card"><h3>Excel link safety</h3>
      ${warn ? `<p class="s" style="color:#B42318;font-weight:700">⚠ The link was opened ${browser ? 'in a web browser' : `from ${places} different places`} this week. If that wasn't you, press “New Excel link” below.</p>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin:6px 0 10px">
        <button class="btn ${S.data.feedOff ? 'p' : 'g'}" data-feedset="off" data-v="${S.data.feedOff ? 0 : 1}">${S.data.feedOff ? 'Switch live link ON' : 'Switch live link OFF'}</button>
        <button class="btn g" data-feedset="mask" data-v="${S.data.feedMask ? 0 : 1}">${S.data.feedMask ? 'Show full phone numbers' : 'Hide phone numbers in the link'}</button></div>
      <p class="s">Live link: <b>${S.data.feedOff ? 'OFF — only the download button works' : 'ON'}</b> · Phone numbers in the link: <b>${S.data.feedMask ? 'hidden (98xxxxx210)' : 'shown in full'}</b></p>
      ${log.length ? `<p class="s" style="margin-top:8px"><b>Last used</b></p><div class="scroll"><table class="tbl"><thead><tr><th>When</th><th>App</th><th>Place (coded)</th></tr></thead><tbody>
        ${log.slice(0, 8).map(x => `<tr><td>${esc(when(x.t))}</td><td>${esc(x.app)}</td><td><code>${esc(x.ip.slice(0, 6))}</code></td></tr>`).join('')}</tbody></table></div>` : '<p class="s">Not used yet.</p>'}
    </div>`;
  }
  function paneExcel() {
    const k = S.data.feedKey, base = location.origin + '/api/sheet?k=' + k;
    $('#pane').innerHTML = `
      <div class="card"><h3>Download the Excel sheet</h3><p class="s">Overview, Orders, Members, Pass meals, Renewals and Daily — sorted, coloured and ready to filter. Built from the latest data every time.</p>
        <button class="btn p" id="xDl">⬇ Download Excel (.xlsx)</button></div>
      ${feedCard()}
      <div class="card"><h3>Live Excel — updates by itself</h3><p class="s">Connect Excel once and it refreshes on its own. Keep this link private: anyone with it can read the member list.</p>
        <div class="link"><input readonly value="${base}" id="xLive"><button class="btn g" data-copy="xLive">Copy</button></div>
        <ol class="steps">
          <li>Open Excel → <b>Data</b> → <b>Get Data</b> → <b>From Web</b> (or <b>From Web</b> on the Data tab).</li>
          <li>Paste the link → <b>OK</b>. Tick <b>OrdersList</b>, <b>Members</b>, <b>Pass meals</b>, <b>Renewals</b> and <b>Daily</b> → <b>Load</b>.</li>
          <li>Right-click any table → <b>Refresh</b>. For automatic updates: <b>Data</b> → <b>Queries &amp; Connections</b> → right-click a query → <b>Properties</b> → tick <b>Refresh every 5 minutes</b> and <b>Refresh data when opening the file</b>.</li>
        </ol></div>
      <div class="card"><h3>Google Sheets (optional)</h3><p class="s">Paste one formula per tab in a new Google Sheet. It refreshes by itself about every hour.</p>
        ${['orders', 'members', 'meals', 'renewals', 'daily'].map(t => `<div class="link"><input readonly id="g${t}" value='=IMPORTDATA("${base}&f=csv&tab=${t}")'><button class="btn g" data-copy="g${t}">Copy ${t}</button></div>`).join('')}
      </div>
      <div class="card"><h3>Security &amp; backups</h3><p class="s">Everything is backed up automatically every night and kept for 35 days. Take your own copy any time.
        Recovery codes left: <b>${S.data.mfaRecoveryLeft}</b>${S.data.mfaRecoveryLeft < 2 ? ' — ask your developer to reset the authenticator to get new codes.' : '.'}</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn g" id="bkGo">⬇ Download full backup</button>
          <button class="btn g" id="rotGo">New Excel link</button>
          <button class="btn g" id="allOut">Log out on every device</button></div>
        <p class="s" style="margin-top:8px">“New Excel link” stops the old link at once (use it if the link was shared by mistake), then reconnect Excel with the new one.</p></div>
      <div class="card"><h3>Change owner password</h3><p class="s">${S.data.pwChanged ? 'Last changed ' + new Date(S.data.pwChanged).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) + '.' : '<b style="color:#B42318">You are still using the first password. Change it now.</b>'} At least 10 characters. Every other device is logged out.</p>
        <form id="pwF" style="display:grid;gap:8px;max-width:360px" autocomplete="on">
          <input type="text" name="username" value="owner" autocomplete="username" hidden>
          <input class="in" id="pwCur" type="password" autocomplete="current-password" placeholder="Current password" required>
          <input class="in" id="pwNew" type="password" autocomplete="new-password" minlength="10" placeholder="New password (10+ characters)" required>
          <input class="in" id="pwNew2" type="password" autocomplete="new-password" minlength="10" placeholder="New password again" required>
          <button class="btn p" id="pwGo">Change password</button></form></div>`;
    $('#pwF').onsubmit = async e => {
      e.preventDefault();
      const cur = $('#pwCur').value, nx = $('#pwNew').value;
      if (nx.length < 10) return toast('Use at least 10 characters', true);
      if (nx !== $('#pwNew2').value) return toast('The two new passwords are different', true);
      try { await api('change-password', { current: cur, next: nx }); S.data.pwChanged = Date.now(); toast('Password changed. Other devices are logged out.'); paneExcel(); }
      catch (er) { toast(er.message, true); }
    };
    document.querySelectorAll('[data-feedset]').forEach(b => b.onclick = async () => {
      const k = b.dataset.feedset, v = b.dataset.v === '1';
      if (k === 'off' && v && !confirm('Switch the live Excel link off? Connected Excel files stop updating until you switch it back on.')) return;
      try { const r = await api('feed-settings', { [k]: v }); S.data.feedOff = r.feedOff; S.data.feedMask = r.feedMask; paneExcel(); toast('Saved'); } catch (er) { toast(er.message, true); }
    });
    $('#bkGo').onclick = async () => {
      try { const r = await fetch('/api/owner?a=backup', { credentials: 'same-origin', cache: 'no-store' }); if (!r.ok) throw new Error('Could not make the backup.');
        const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = `healthy-hub-backup-${S.data.today}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
      catch (e) { toast(e.message, true); }
    };
    $('#rotGo').onclick = async () => { if (!confirm('Make a new private Excel link? The old link stops working and Excel must be connected again.')) return; try { const r = await api('feed-rotate', {}); S.data.feedKey = r.feedKey; paneExcel(); toast('New link ready — reconnect Excel'); } catch (e) { toast(e.message, true); } };
    $('#allOut').onclick = async () => { if (!confirm('Log out the owner account on every phone and computer, including this one?')) return; try { await api('logout-all', {}); } catch (e) {} S.data = null; login('Logged out everywhere.'); };
    $('#xDl').onclick = async () => {
      const b = $('#xDl'); b.disabled = true; b.textContent = 'Building…';
      try {
        const r = await fetch('/api/sheet', { credentials: 'same-origin', cache: 'no-store' });
        if (!r.ok) throw new Error('Could not build the sheet.');
        const blob = await r.blob(), a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = `HealthyHub-Members-${S.data.today}.xlsx`; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      } catch (e) { toast(e.message, true); }
      b.disabled = false; b.textContent = '⬇ Download Excel (.xlsx)';
    };
  }

  /* ---------- modals ---------- */
  const modal = html => { $('#modBody').innerHTML = html; $('#mod').hidden = false; };
  const closeModal = () => { $('#mod').hidden = true; };
  $('#mod').addEventListener('click', e => { if (e.target.id === 'mod' || e.target.closest('[data-x]')) closeModal(); });
  const member = phone => S.data.members.find(m => m.phone === phone);

  function serveModal(m) {
    const ok = H.meals.filter(x => H.passEligible(m.plan, x));
    const ex = [...H.addons.filter(a => m.plan === 'nonveg' || a.veg).map(a => ({ id: a.id, t: `${a.id} · ${a.name} ${a.qty}`, p: a.price })),
      ...H.meals.filter(x => x.cat === 'drinks').map(x => ({ id: String(x.n), t: `${pad(x.n)} · ${x.dish}`, p: x.price }))];
    modal(`<h3>Serve a pass meal</h3><p style="color:var(--muted);font-size:14px;margin:4px 0 10px">${esc(m.name)} · ${planName(m.plan)} · <b>${m.left} left</b></p>
      <label class="l">Dish (up to ${H.passRules.proteinCap} g protein)</label><select class="in" id="sDish">${ok.map(x => `<option value="${x.n}">No. ${pad(x.n)} · ${esc(x.dish)}</option>`).join('')}</select>
      <label class="l">Extras (charged)</label><div style="display:grid;gap:6px;max-height:180px;overflow:auto">${ex.map(o => `<label style="display:flex;gap:8px;align-items:center;font-size:14px"><input type="checkbox" value="${o.id}" data-p="${o.p}" class="sx"> ${esc(o.t)} <b style="margin-left:auto">${inr(o.p)}</b></label>`).join('')}</div>
      <label class="l">Branch</label><select class="in" id="sBr">${H.branches.map(b => `<option ${b.label === m.branch ? 'selected' : ''}>${b.label}</option>`).join('')}</select>
      <label style="display:flex;gap:8px;align-items:center;margin-top:12px;font-weight:700"><input type="checkbox" id="sPaid" checked> Extras paid now</label>
      <div class="row"><button class="btn g" data-x style="flex:1">Cancel</button><button class="btn t" id="sGo" style="flex:2">Serve pass meal<span id="sAmt"></span></button></div>`);
    const amt = () => [...document.querySelectorAll('.sx:checked')].reduce((s, c) => s + +c.dataset.p, 0);
    $('#modBody').onchange = () => { $('#sAmt').textContent = amt() ? ' + ' + inr(amt()) + ' extras' : ''; };
    $('#sGo').onclick = async () => {
      try {
        const r = await api('serve', { phone: m.phone, n: +$('#sDish').value, extras: [...document.querySelectorAll('.sx:checked')].map(c => c.value), branch: $('#sBr').value, extrasPaid: $('#sPaid').checked });
        closeModal(); toast(`Served · meal ${r.meal.no} of ${r.meal.of}`); load();
      } catch (e) { toast(e.message, true); }
    };
  }
  function moreModal(m) {
    modal(`<h3>${esc(m.name)}</h3><p style="color:var(--muted);font-size:14px;margin:4px 0 6px">${phoneFmt(m.phone)} · ${planName(m.plan)}<br>${m.mealsUsed} of ${m.mealsTotal} used · ${dShort(m.start)} → ${dShort(m.expires)}${m.paid ? ' · paid ' + inr(m.paid) : ''}</p>
      <label class="l">Renew pass</label>
      <div style="display:flex;gap:8px"><select class="in" id="rPlan">${H.plans.map(p => `<option value="${p.id}" ${p.id === m.plan ? 'selected' : ''}>${p.name} · ${inr(p.price)}</option>`).join('')}</select><button class="btn p" id="rGo">Renew</button></div>
      <p style="font-size:12.5px;color:var(--muted);margin-top:6px">Starts today, valid ${H.plans[0].days} days. Unused meals of a live pass carry over.</p>
      <label class="l">Correct meal count</label>
      <div style="display:flex;gap:8px"><button class="btn g" data-adj="-1" style="flex:1">− 1 meal</button><button class="btn g" data-adj="1" style="flex:1">+ 1 meal</button></div>
      <label class="l">Account</label>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn g" id="pinGo" style="flex:1">Reset PIN</button><button class="btn g" id="pauseGo" style="flex:1">${m.active ? 'Pause pass' : 'Resume pass'}</button></div>
      <div id="mOut"></div>
      <button class="btn g w" id="delGo" style="margin-top:10px;color:#a3321b">Remove member &amp; erase their data</button>
      <div class="row"><button class="btn g w" data-x>Close</button></div>`);
    const after = async (msg) => { toast(msg); S.data = await api('data'); S.at = new Date(); render(); };
    $('#rGo').onclick = async () => { try { await api('renew', { phone: m.phone, plan: $('#rPlan').value }); closeModal(); after('Pass renewed'); } catch (e) { toast(e.message, true); } };
    document.querySelectorAll('[data-adj]').forEach(b => b.onclick = async () => { try { const r = await api('adjust', { phone: m.phone, delta: +b.dataset.adj, note: 'owner correction' }); closeModal(); after(`Now ${r.member.left} meals left`); } catch (e) { toast(e.message, true); } });
    $('#pinGo').onclick = async () => { try { const r = await api('reset-pin', { phone: m.phone }); $('#mOut').innerHTML = pinCard(m, r.pin, false); } catch (e) { toast(e.message, true); } };
    $('#delGo').onclick = async () => { if (!confirm(`Erase ${m.name}'s account? Their name, phone and PIN are deleted for good; past meals stay as "Removed member" for your accounts.`)) return; try { await api('member-delete', { phone: m.phone }); closeModal(); after('Member removed'); } catch (e) { toast(e.message, true); } };
    $('#pauseGo').onclick = async () => { try { await api('member-edit', { phone: m.phone, active: !m.active }); closeModal(); after(m.active ? 'Pass paused' : 'Pass resumed'); } catch (e) { toast(e.message, true); } };
  }

  /* ---------- events ---------- */
  app.addEventListener('click', async e => {
    const t = e.target.closest('[data-tab]'); if (t) { S.tab = t.dataset.tab; render(); return; }
    const f = e.target.closest('[data-f]'); if (f) { S.filter = f.dataset.f; paneMembers(); return; }
    const md = e.target.closest('[data-md]'); if (md) { S.mealsDay = md.dataset.md; paneMeals(); return; }
    const od = e.target.closest('[data-od]'); if (od) { S.ordDay = od.dataset.od; paneOrders(); return; }
    const oc = e.target.closest('[data-ocancel]'); if (oc) { const c = oc.dataset.v === '1'; if (c && !confirm('Cancel this order? It stays in the list, crossed out, and is left out of all totals.')) return; try { await api('order-cancel', { id: oc.dataset.ocancel, ym: oc.dataset.ym, cancel: c }); toast(c ? 'Order cancelled' : 'Order restored'); load(); } catch (er) { toast(er.message, true); } return; }
    const op = e.target.closest('[data-opaid]'); if (op) { try { await api('order-paid', { id: op.dataset.opaid, ym: op.dataset.ym, paid: op.dataset.v === '1' }); toast(op.dataset.v === '1' ? 'Marked as received' : 'Undone'); load(); } catch (er) { toast(er.message, true); } return; }
    const up = e.target.closest('[data-unpaid]'); if (up) { try { await api('extras-unpaid', { id: up.dataset.unpaid }); toast('Marked as not received — next pass meal is locked'); load(); } catch (er) { toast(er.message, true); } return; }
    const sv = e.target.closest('[data-serve]'); if (sv) return serveModal(member(sv.dataset.serve));
    const mo = e.target.closest('[data-more]'); if (mo) return moreModal(member(mo.dataset.more));
    const cp = e.target.closest('[data-copy]'); if (cp) { const i = $('#' + cp.dataset.copy); i.select(); try { await navigator.clipboard.writeText(i.value); } catch (er) { document.execCommand('copy'); } toast('Copied'); return; }
    const pd = e.target.closest('[data-paid]'); if (pd) { try { await api('extras-paid', { id: pd.dataset.paid }); toast('Marked as paid'); load(); } catch (er) { toast(er.message, true); } return; }
    const ud = e.target.closest('[data-undo]');
    if (ud) {
      if (!ud.dataset.armed) { ud.dataset.armed = 1; ud.textContent = 'Sure?'; setTimeout(() => { if (ud.isConnected) { delete ud.dataset.armed; ud.textContent = 'Undo'; } }, 2500); return; }
      try { await api('undo', { id: ud.dataset.undo }); toast('Meal returned to the pass'); load(); } catch (er) { toast(er.message, true); }
    }
  });
  document.addEventListener('click', e => {
    if (e.target.closest('#pOn')) pushOn();
    else if (e.target.closest('#pOff')) pushOff();
    else if (e.target.closest('#pInstall') && P.install) { P.install.prompt(); P.install.userChoice.finally(() => { P.install = null; if ($('#alerts')) $('#alerts').outerHTML = alertsBar(); }); }
    else if (e.target.closest('#pTest')) api('push-test', {}).then(r => toast(`Test sent to ${r.sent} phone${r.sent === 1 ? '' : 's'}`)).catch(er => toast(er.message, true));
  });
  if (/orders/.test(location.hash)) S.tab = 'orders';
  if ('serviceWorker' in navigator && location.protocol === 'https:') swReady().catch(() => {});
  $('#refresh').onclick = () => load();
  $('#logout').onclick = async () => { try { await api('logout', {}); } catch (e) {} S.data = null; login(); };
  setInterval(() => { if (S.data && document.visibilityState === 'visible' && $('#mod').hidden && (S.tab === 'members' || S.tab === 'meals' || S.tab === 'orders')) load(); }, 180000);
  load();
})();
