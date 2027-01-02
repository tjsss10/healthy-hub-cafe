/* The Healthy Hub Cafe — app logic */
(() => {
  const { categories, meals, addons, plans, planRules, branches, promise, contact, RICE, custom, notes } = window.HH;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const pad = n => String(n).padStart(2, '0');
  const inr = n => '₹' + Number(n).toLocaleString('en-IN');
  const byN = n => meals.find(m => m.n === +n);
  const byA = id => addons.find(a => a.id === id);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  };
  /* online payment gateway (Razorpay) — switched on only when the cafe's keys are set in Vercel */
  let GW = { enabled: false };
  let TS_KEY = null; // Cloudflare Turnstile site key (bot check), only when switched on in Vercel
  fetch('/api/pay-config', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(c => { if (c && c.enabled) GW = c; if (c && c.turnstile) TS_KEY = c.turnstile; }).catch(() => {});
  // Gets a one-time "this is a person" token. Invisible for almost everyone; shows a tick box only if Cloudflare is unsure.
  function humanToken(action) {
    if (!TS_KEY) return Promise.resolve(undefined);
    const ready = window.turnstile ? Promise.resolve() : new Promise((ok, no) => {
      const s = document.createElement('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.onload = ok; s.onerror = no; document.head.appendChild(s);
    });
    return ready.then(() => new Promise(ok => {
      let box = document.getElementById('tsBox');
      if (!box) { box = document.createElement('div'); box.id = 'tsBox'; box.className = 'ts-box'; document.body.appendChild(box); }
      box.innerHTML = '';
      const done = t => { clearTimeout(tm); ok(t); };
      const tm = setTimeout(() => ok(undefined), 15000);
      window.turnstile.render(box, { sitekey: TS_KEY, action, appearance: 'interaction-only', callback: done, 'error-callback': () => done(undefined) });
    })).catch(() => undefined);
  }
  const waUrl = text => `https://wa.me/${contact.whatsapp}?text=${encodeURIComponent(text)}`;

  /* ---------- progressive liquid refraction (Chromium supports SVG backdrop filters) ---------- */
  const ua = navigator.userAgent;
  if (/Chrome|Chromium|Edg\//.test(ua) && !/Firefox|FxiOS|CriOS.*iPhone/.test(ua) && !/iPhone|iPad/.test(ua)) document.documentElement.classList.add('lg');

  /* ---------- splash ---------- */
  window.addEventListener('load', () => setTimeout(() => $('#splash').classList.add('out'), reduce ? 0 : 1500));
  setTimeout(() => $('#splash').classList.add('out'), 3500);

  /* ---------- greeting / year ---------- */
  const h = new Date().getHours();
  $('#greeting').textContent = h < 5 ? 'Late-night fuel' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  $('#yr').textContent = new Date().getFullYear();

  /* ---------- sound + haptics ---------- */
  const sBtn = $('#soundToggle');
  sBtn.setAttribute('aria-pressed', SFX.enabled);
  sBtn.addEventListener('click', () => {
    SFX.set(!SFX.enabled); sBtn.setAttribute('aria-pressed', SFX.enabled);
    if (SFX.enabled) SFX.play('toggle');
    toast(SFX.enabled ? 'Sounds on' : 'Sounds off');
  });
  document.addEventListener('pointerdown', e => {
    SFX.unlock();
    const el = e.target.closest('button,a,.meal,[data-sfx]');
    if (!el) return;
    const s = el.dataset.sfx || (el.matches('.tab') ? 'select' : el.matches('.chip,.filter,.opt,.seg button') ? 'tick' : 'tap');
    if (s !== 'none' && el !== sBtn) SFX.play(s);
    SFX.buzz(6);
    // ripple
    if (!reduce && el.matches('button,.meal,.contact,.branch,.delivery')) {
      const r = el.getBoundingClientRect(), d = Math.max(r.width, r.height) * 1.6;
      const rip = document.createElement('span');
      rip.className = 'rip';
      rip.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
      if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
      el.style.overflow = el.style.overflow || 'hidden';
      el.appendChild(rip); setTimeout(() => rip.remove(), 700);
    }
  }, { capture: true, passive: true });

  /* specular highlight follows pointer */
  document.addEventListener('pointermove', e => {
    const g = e.target.closest('.glass,.glass-strong'); if (!g) return;
    const r = g.getBoundingClientRect();
    g.style.setProperty('--mx', (e.clientX - r.left) + 'px');
    g.style.setProperty('--my', (e.clientY - r.top) + 'px');
  }, { passive: true });

  /* ---------- theme ---------- */
  const root = document.documentElement, metaTheme = $('meta[name=theme-color]');
  const setTheme = (th, anim) => {
    if (anim) { root.classList.add('theme-anim'); setTimeout(() => root.classList.remove('theme-anim'), 600); }
    root.dataset.theme = th; metaTheme.content = th === 'dark' ? '#0D1611' : '#F3EFE6';
    try { localStorage.setItem('hh-theme-v5', th); } catch (e) {}
  };
  setTheme(root.dataset.theme || 'light');
  $('#themeToggle').addEventListener('click', () => { setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark', true); SFX.play('toggle'); });
  $('#themeToggle').dataset.sfx = 'none';

  /* ---------- toast ---------- */
  let tT;
  function toast(msg, ok = true) {
    const t = $('#toast');
    t.innerHTML = (ok ? '<svg><use href="#i-check"/></svg>' : '') + msg;
    t.classList.add('on'); clearTimeout(tT); tT = setTimeout(() => t.classList.remove('on'), 2200);
  }

  /* ---------- reveal on scroll ---------- */
  const io = new IntersectionObserver(es => es.forEach(en => {
    if (!en.isIntersecting) return;
    en.target.classList.add('in');
    $$('.mac i', en.target).forEach(i => i.style.setProperty('--w', i.dataset.w));
    $$('.lb-bar i', en.target).forEach(i => i.style.setProperty('--w', i.dataset.w));
    io.unobserve(en.target);
  }), { rootMargin: '0px 0px -8% 0px', threshold: .08 });
  const observe = root => $$('.reveal:not(.in)', root).forEach((el, i) => { el.style.transitionDelay = Math.min(i, 6) * 45 + 'ms'; io.observe(el); });

  /* ---------- navigation ---------- */
  let current = 'menu';
  function moveTabPill(animate = true) {
    const on = $(`.tab[data-go="${current}"]`), pill = $('#tabPill');
    $$('.tab').forEach(t => t.classList.toggle('on', t === on));
    pill.style.width = on.offsetWidth + 'px';
    pill.style.transform = `translateX(${on.offsetLeft - 6}px)`;
    if (animate) { pill.classList.remove('squish'); void pill.offsetWidth; pill.classList.add('squish'); }
  }
  function go(view, push = true) {
    if (!view || view === current) { if (view === current) window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    const from = $(`#view-${current}`), to = $(`#view-${view}`);
    if (!to) return;
    from.classList.remove('active'); from.classList.add('leaving');
    setTimeout(() => from.classList.remove('leaving'), 300);
    to.classList.add('active');
    current = view; moveTabPill();
    window.scrollTo(0, 0);
    if (push) history.replaceState(null, '', '#' + view);
    observe(to);
    if (view === 'goals') renderPlanner();
    if (view === 'pass') { renderTracker(); requestAnimationFrame(() => positionSeg()); }
  }
  document.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g) { if (g.closest('.sheet')) closeSheet(true); go(g.dataset.go); } });
  window.addEventListener('resize', () => { moveTabPill(false); positionChipPill(); positionSeg(); });

  /* hide top bar on scroll down */
  let lastY = 0;
  addEventListener('scroll', () => {
    const y = scrollY, down = y > lastY && y > 120;
    $('#topbar').classList.toggle('hide', down);
    $('#chipsBar').classList.toggle('up', down);
    lastY = y;
  }, { passive: true });

  /* ---------- hero ticker ---------- */
  const tickList = meals.filter(m => m.p >= 36).sort((a, b) => b.p - a.p);
  let ti = tickList.findIndex(m => m.n === 6);
  function tick() {
    const m = tickList[ti % tickList.length]; ti++;
    const num = $('#tickNum'), nm = $('#tickName'), meta = $('#tickMeta');
    [num, nm, meta].forEach(el => { el.classList.remove('flip'); void el.offsetWidth; el.classList.add('flip'); });
    num.textContent = pad(m.n); nm.textContent = m.code; meta.textContent = `${m.p} g protein · ${inr(m.price)}`;
    const tk = $('.ticker'); tk.classList.remove('run'); void tk.offsetWidth; tk.classList.add('run');
    tk.onclick = () => openMeal(m.n);
  }
  tick(); setInterval(() => { if (!document.hidden && current === 'menu') tick(); }, 3200);
  $('.ticker').style.cursor = 'pointer';

  /* ---------- menu ---------- */
  const state = { cat: 'all', filters: new Set(), q: '' };
  const chips = $('#chips');
  categories.forEach(c => {
    const b = document.createElement('button');
    b.className = 'chip' + (c.id === 'all' ? ' on' : ''); b.dataset.cat = c.id; b.textContent = c.label;
    chips.appendChild(b);
  });
  function positionChipPill() {
    const on = $('.chip.on', chips), pill = $('#chipPill'); if (!on) return;
    pill.style.width = on.offsetWidth + 'px';
    pill.style.transform = `translateX(${on.offsetLeft}px)`;
  }
  chips.addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    $$('.chip', chips).forEach(c => c.classList.toggle('on', c === b));
    state.cat = b.dataset.cat; positionChipPill();
    b.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    renderMenu(true);
  });
  $('#filters').addEventListener('click', e => {
    const b = e.target.closest('.filter'); if (!b) return;
    const f = b.dataset.filter;
    if (state.filters.has(f)) state.filters.delete(f); else {
      state.filters.add(f);
      if (f === 'veg') state.filters.delete('nonveg');
      if (f === 'nonveg') state.filters.delete('veg');
    }
    $$('.filter').forEach(x => x.classList.toggle('on', state.filters.has(x.dataset.filter)));
    renderMenu(true);
  });
  $('#resetFilters').addEventListener('click', () => {
    state.filters.clear(); state.q = ''; $('#search').value = ''; $('.search').classList.remove('has');
    $$('.filter').forEach(x => x.classList.remove('on')); renderMenu(true);
  });
  $('#searchToggle').addEventListener('click', () => {
    if (current !== 'menu') go('menu');
    const s = $('.search');
    window.scrollTo({ top: Math.max(0, $('#searchWrap').offsetTop - 90), behavior: 'smooth' });
    setTimeout(() => { $('#search').focus({ preventScroll: true }); s.classList.remove('flash'); void s.offsetWidth; s.classList.add('flash'); }, 350);
  });
  $('#search').addEventListener('input', e => {
    state.q = e.target.value.trim().toLowerCase();
    $('.search').classList.toggle('has', !!state.q); renderMenu();
  });
  $('#searchClear').addEventListener('click', () => { $('#search').value = ''; state.q = ''; $('.search').classList.remove('has'); renderMenu(); $('#search').focus(); });

  function match(m) {
    const f = state.filters;
    if (state.cat !== 'all' && m.cat !== state.cat) return false;
    if (f.has('veg') && !m.veg) return false;
    if (f.has('nonveg') && m.veg) return false;
    if (f.has('protein') && !(m.p >= 40)) return false;
    if (f.has('budget') && !(m.price < 150)) return false;
    if (state.q) {
      const q = state.q.replace(/^no\.?\s*|^#/, '');
      if (/^\d+$/.test(q)) return String(m.n) === String(+q) || pad(m.n).startsWith(q);
      const hay = [m.code, m.dish, m.desc, ...(m.tags || []), ...(m.build || []), m.veg ? 'veg' : 'non-veg chicken'].join(' ').toLowerCase();
      return q.split(/\s+/).every(w => hay.includes(w));
    }
    return true;
  }

  const vegDot = m => `<i class="dot ${m.veg ? 'veg' : 'nonveg'}" title="${m.veg ? 'Vegetarian' : 'Non-vegetarian'}"></i>`;
  function macroBars(m) {
    const w = (v, max) => Math.min(100, Math.round(v / max * 100)) + '%';
    return `<div class="macros">
      <div class="mac k"><b>${m.kcal}</b><span>kcal</span><i data-w="${w(m.kcal, 700)}" style="--c:var(--terra)"></i></div>
      <div class="mac"><b>${m.p}g</b><span>Protein</span><i data-w="${w(m.p, 50)}" style="--c:var(--green)"></i></div>
      <div class="mac"><b>${m.c}g</b><span>Carbs</span><i data-w="${w(m.c, 80)}" style="--c:var(--gold)"></i></div>
      <div class="mac"><b>${m.f}g</b><span>Fats</span><i data-w="${w(m.f, 35)}" style="--c:var(--leaf)"></i></div>
    </div>`;
  }
  function mealCard(m, extra = '', why = '') {
    const tag = m.n === 6 ? 'Chef\u2019s pick' : (m.tags || [])[0];
    const mac = m.kcal != null
      ? `<div class="m-mac"><b>${m.kcal}<small>kcal</small></b><span><i>${m.p}g</i>P</span><span><i>${m.c}g</i>C</span><span><i>${m.f}g</i>F</span></div>`
      : `<div class="m-mac drink"><span>${m.desc}</span></div>`;
    return `
      <button class="meal mc2 reveal ${extra ? 'wide' : ''}" data-n="${m.n}" data-sfx="open" aria-label="No. ${m.n}, ${m.dish}, ${inr(m.price)}">
        <div class="m-tile">
          <span class="m-no">No. <b>${pad(m.n)}</b></span><span class="m-price">${inr(m.price)}</span>
          <div class="m-plate"><img src="${m.img}" alt="${m.dish}" loading="lazy"></div>
          ${tag ? `<span class="m-tag ${tag === 'Best value' || m.n === 6 ? 'hot' : ''}">${tag}</span>` : ''}
          ${extra}
        </div>
        <div class="m-info">
          <div class="m-name"><h3>${m.code}</h3>${vegDot(m)}</div>
          ${m.kcal != null ? `<p class="m-sub">${m.sub}</p>` : ''}
          ${why ? `<p class="why"><svg><use href="#i-bolt"/></svg>${why}</p>` : ''}
          <div class="m-foot">${mac}<span class="m-add" data-quick="${m.n}" data-sfx="none" role="button" aria-label="Add ${m.dish} to tray"><svg><use href="#i-plus"/></svg></span></div>
        </div>
      </button>`;
  }

  function renderMenu(animate) {
    const list = $('#menuList');
    const shown = meals.filter(match);
    let html = '';
    const cats = state.cat === 'all' ? categories.slice(1) : categories.filter(c => c.id === state.cat);
    cats.forEach(c => {
      const ms = shown.filter(m => m.cat === c.id);
      if (!ms.length) return;
      html += `<div class="cat-head reveal"><h2>${c.id === 'drinks' ? 'Beverages &amp; Light Bites' : c.label + (c.id === 'salads' ? '' : ' Specials')}</h2><span>No. ${pad(ms[0].n)}–${pad(ms[ms.length - 1].n)}</span></div>`;
      html += '<div class="m-grid">' + ms.map(m => mealCard(m)).join('') + '</div>';
    });
    list.innerHTML = html;
    $('#emptyState').hidden = !!shown.length;
    if (animate && !reduce) list.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 450, easing: 'cubic-bezier(.22,.8,.24,1)' });
    observe(list);
  }
  document.addEventListener('click', e => {
    const q = e.target.closest('[data-quick]');
    if (q) { e.stopPropagation(); addToTray({ n: +q.dataset.quick, qty: 1, addons: [] }, q); return; }
    const card = e.target.closest('.meal[data-n]');
    if (card) openMeal(+card.dataset.n);
  });

  /* add-on rail */
  $('#addonRail').innerHTML = addons.map(a => `
    <button class="addon glass reveal" data-addon="${a.id}">
      <span class="code">${a.id}</span>
      <img src="${a.img}" alt="${a.name}" loading="lazy">
      <p>${a.name}</p><small>${a.qty}<b>${inr(a.price)}</b></small>
    </button>`).join('');
  $('#addonRail').addEventListener('click', e => {
    const a = e.target.closest('[data-addon]'); if (!a) return;
    toast(`Open any dish to add ${a.dataset.addon}`, false);
  });

  /* ---------- sheets ---------- */
  const scrim = $('#scrim');
  let openSheetEl = null;
  function openSheet(el) {
    if (openSheetEl && openSheetEl !== el) closeSheet(true);
    openSheetEl = el; el.classList.add('on'); scrim.classList.add('on'); document.body.classList.add('locked');
    $('.sheet-scroll', el).scrollTop = 0;
  }
  function closeSheet(silent) {
    if (!openSheetEl) return;
    openSheetEl.classList.remove('on'); openSheetEl.style.transform = '';
    scrim.classList.remove('on'); document.body.classList.remove('locked');
    openSheetEl = null; if (!silent) SFX.play('close');
  }
  scrim.addEventListener('click', () => closeSheet());
  addEventListener('keydown', e => { if (e.key === 'Escape') { if ($('#pay').classList.contains('on')) closePay(); else if ($('#counter').classList.contains('on')) closeCounter(); else closeSheet(); } });
  // drag to dismiss
  $$('.sheet').forEach(sh => {
    let y0 = null, dy = 0;
    sh.addEventListener('pointerdown', e => {
      if (!e.target.closest('.grab,.d-hero,.tray-head')) return;
      if (e.target.closest('button,input,a')) return;
      y0 = e.clientY; dy = 0; sh.classList.add('drag');
    });
    addEventListener('pointercancel', () => { if (y0 !== null) { y0 = null; sh.classList.remove('drag'); sh.style.transform = ''; } });
    addEventListener('pointermove', e => {
      if (y0 === null) return;
      dy = Math.max(0, e.clientY - y0);
      sh.style.transform = `translate(-50%, ${dy}px)`;
    });
    addEventListener('pointerup', () => {
      if (y0 === null) return;
      sh.classList.remove('drag'); y0 = null;
      if (dy > 110) closeSheet(); else sh.style.transform = '';
    });
  });

  /* ---------- custom plate maths ---------- */
  const r1 = v => Math.round(v);
  const calcCustom = window.HH.calcCustom;
  // one shape for menu dishes and custom plates
  function metaOf(l) {
    if (l.custom) { const c = calcCustom(l.custom); return { num: 'C', code: c.title, dish: 'Custom plate', img: c.img, price: c.price, kcal: c.kcal, p: c.p, c: c.c, f: c.f, parts: c.parts, custom: true }; }
    const m = byN(l.n); return { ...m, num: pad(m.n) };
  }

  /* ---------- meal detail ---------- */
  let cfg = null;
  function openMeal(n) {
    const m = byN(n); if (!m) return;
    cfg = { n, qty: 1, choice: m.choose ? m.choose.options[0] : null, rice: m.rice ? RICE[0] : null, addons: [], notes: [] };
    renderMeal();
    openSheet($('#mealSheet'));
    requestAnimationFrame(() => setTimeout(() => $$('#mealBody .ring .fg').forEach(c => c.style.strokeDashoffset = c.dataset.off), 60));
  }
  function ring(v, max, label, color, unit = 'g') {
    const off = 151 - Math.min(1, v / max) * 151;
    return `<div class="ring glass-sm"><div class="ring-wrap"><svg viewBox="0 0 58 58"><circle class="bg" cx="29" cy="29" r="24"/><circle class="fg" cx="29" cy="29" r="24" stroke="${color}" data-off="${off}"/></svg><b>${v}${unit}</b></div><span>${label}</span></div>`;
  }
  function cfgPrice(c) { const m = metaOf(c); return (m.price + (c.addons || []).reduce((s, id) => s + byA(id).price, 0)) * c.qty; }
  function renderMeal() {
    const m = byN(cfg.n), hasMac = m.kcal != null;
    $('#mealBody').innerHTML = `
      <div class="d-hero">
        <img src="${m.img}" alt="${m.dish}">
        <span class="num-badge glass"><small>Say number</small><b>${pad(m.n)}</b></span>
        <button class="d-close glass-sm" data-close aria-label="Close" data-sfx="none"><svg><use href="#i-close"/></svg></button>
      </div>
      <div class="say"><span class="wave"><i></i><i></i><i></i><i></i></span><span>At the counter, just say <b>“Number ${m.n}”</b></span></div>
      <div class="d-title">
        <div><h2 id="mealTitle">${m.dish}</h2><p>${vegDot(m)}&nbsp; ${m.veg ? 'Vegetarian' : 'Non-vegetarian'}${m.spicy ? ' · <svg><use href="#i-chili"/></svg> Spicy' : ''}</p></div>
        <div class="d-price">${inr(m.price)}</div>
      </div>
      <p class="d-desc">${m.desc}</p>
      ${hasMac ? `<div class="rings">${ring(m.kcal, 700, 'kcal', 'var(--terra)', '')}${ring(m.p, 50, 'Protein', 'var(--green)')}${ring(m.c, 80, 'Carbs', 'var(--gold)')}${ring(m.f, 35, 'Fats', 'var(--leaf)')}</div>` : ''}
      <div class="block"><h4>On your plate</h4><ul class="plate">${m.build.map((b, i) => `<li style="animation-delay:${120 + i * 70}ms"><svg><use href="#i-check"/></svg>${b}</li>`).join('')}</ul></div>
      ${m.choose ? `<div class="block"><h4>${m.choose.label}</h4><div class="opts" data-key="choice">${m.choose.options.map(o => `<button class="opt ${o === cfg.choice ? 'on' : ''}" data-val="${o}">${o}</button>`).join('')}</div></div>` : ''}
      ${m.rice ? `<div class="block"><h4>Rice</h4><div class="opts" data-key="rice">${RICE.map(o => `<button class="opt ${o === cfg.rice ? 'on' : ''}" data-val="${o}">${o}</button>`).join('')}</div></div>` : ''}
      <div class="block"><h4>Boost it · add-ons</h4><div class="addon-picks">${addons.map(a => `
        <button class="ap ${cfg.addons.includes(a.id) ? 'on' : ''}" data-ap="${a.id}" data-sfx="toggle"><img src="${a.img}" alt=""><div><b>${a.id} · ${a.name}</b><small>${a.qty} · +${inr(a.price)}</small></div><span class="tick"><svg><use href="#i-check"/></svg></span></button>`).join('')}</div></div>
      ${m.cat !== 'drinks' ? `<div class="block"><h4>Special requests</h4><div class="opts multi" data-key="notes">${notes.map(o => `<button class="opt" data-val="${o}">${o}</button>`).join('')}</div></div>` : ''}
      <button class="build-link" data-build-from="${m.n}" data-sfx="open"><svg><use href="#i-sliders"/></svg><span><b>Want it your way?</b>Change protein, portion, carbs &amp; sides</span><svg><use href="#i-arrow"/></svg></button>
      ${hasMac ? `<div class="block">${shareStrip({ ...m }, 'This plate')}</div>` : ''}
      <p class="cooked-note"><svg><use href="#i-leaf"/></svg>Freshly cooked to order. Nutrition values are the cafe's own, for the plate as listed.</p>
      <button class="counter-link" data-log-one data-sfx="none"><svg><use href="#i-check"/></svg>I ate this — add to today</button>
      <button class="counter-link" data-counter-one data-sfx="none"><svg><use href="#i-bolt"/></svg>Show this to the counter</button>
      <div class="d-actions">
        <div class="stepper glass-sm"><button data-q="-1" aria-label="Less"><svg><use href="#i-minus"/></svg></button><b id="qty">${cfg.qty}</b><button data-q="1" aria-label="More"><svg><use href="#i-plus"/></svg></button></div>
        <button class="btn primary" id="addBtn" data-sfx="none">Add to tray · <span id="addPrice">${inr(cfgPrice(cfg))}</span></button>
      </div>`;
  }
  $('#mealBody').addEventListener('click', e => {
    const t = e.target;
    if (t.closest('[data-close]')) return closeSheet();
    const opt = t.closest('.opt');
    if (opt && opt.parentElement.classList.contains('multi')) { toggleIn(cfg.notes, opt.dataset.val); opt.classList.toggle('on'); return; }
    if (t.closest('[data-build-from]')) { openBuilder(presetFrom(cfg.n)); return; }
    if (opt) { const k = opt.parentElement.dataset.key; cfg[k] = opt.dataset.val; $$('.opt', opt.parentElement).forEach(o => o.classList.toggle('on', o === opt)); return; }
    const ap = t.closest('[data-ap]');
    if (ap) {
      const id = ap.dataset.ap, i = cfg.addons.indexOf(id);
      i < 0 ? cfg.addons.push(id) : cfg.addons.splice(i, 1);
      ap.classList.toggle('on', i < 0); $('#addPrice').textContent = inr(cfgPrice(cfg)); return;
    }
    const q = t.closest('[data-q]');
    if (q) { cfg.qty = Math.max(1, Math.min(20, cfg.qty + +q.dataset.q)); $('#qty').textContent = cfg.qty; $('#addPrice').textContent = inr(cfgPrice(cfg)); bounce($('#qty')); return; }
    if (t.closest('#addBtn')) { addToTray({ ...cfg, addons: [...cfg.addons], notes: [...cfg.notes] }, $('#mealBody .d-hero img')); setTimeout(() => closeSheet(true), 380); return; }
    if (t.closest('[data-counter-one]')) { showCounter([{ ...cfg }]); }
    if (t.closest('[data-log-one]')) { const mm = byN(cfg.n); logToday([{ ...mm, num: pad(mm.n), qty: cfg.qty, linePrice: cfgPrice(cfg) }]); SFX.play('add'); toast(`Added to today · ${mm.kcal ? mm.kcal * cfg.qty + ' kcal' : inr(cfgPrice(cfg))}`); }
  });
  const toggleIn = (arr, v) => { const i = arr.indexOf(v); i < 0 ? arr.push(v) : arr.splice(i, 1); };
  const bounce = el => el.animate([{ transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: 380, easing: 'cubic-bezier(.2,.9,.25,1.3)' });

  /* ---------- tray ---------- */
  let tray = store.get('hh-tray', []).filter(l => l.custom || byN(l.n)).map(l => ({ addons: [], notes: [], ...l }));
  const keyOf = l => [l.n, l.choice || '', l.rice || '', [...(l.addons || [])].sort().join('+'), [...(l.notes || [])].sort().join('+'), l.custom ? JSON.stringify(l.custom) : ''].join('|');
  function saveTray() { store.set('hh-tray', tray); updateFab(); }
  function addToTray(line, fromEl) {
    const k = keyOf(line), ex = tray.find(l => keyOf(l) === k);
    if (ex) ex.qty += line.qty; else tray.push(line);
    saveTray(); SFX.play('add'); SFX.buzz([10, 30, 14]);
    const m = metaOf(line);
    toast(m.custom ? 'Custom plate added' : `No. ${m.num} ${m.code} added`);
    if (fromEl && !reduce) flyTo(fromEl, m.img);
    const fab = $('#trayFab'); fab.classList.remove('bump'); void fab.offsetWidth; fab.classList.add('bump');
  }
  function flyTo(el, img) {
    const fab = $('#trayFab'); if (fab.hidden) return;
    const a = el.getBoundingClientRect(), b = fab.getBoundingClientRect();
    const d = document.createElement('div'); d.className = 'fly'; d.style.backgroundImage = `url(${img})`;
    d.style.left = (a.left + a.width / 2 - 22) + 'px'; d.style.top = (a.top + a.height / 2 - 22) + 'px';
    document.body.appendChild(d);
    const dx = b.left + 30 - (a.left + a.width / 2), dy = b.top + 27 - (a.top + a.height / 2);
    d.animate([
      { transform: 'translate(0,0) scale(1.4)', opacity: 1 },
      { transform: `translate(${dx * .5}px,${dy * .5 - 120}px) scale(1)`, opacity: 1, offset: .5 },
      { transform: `translate(${dx}px,${dy}px) scale(.3)`, opacity: .2 }
    ], { duration: 750, easing: 'cubic-bezier(.4,0,.2,1)' }).onfinish = () => d.remove();
  }
  function trayTotals() {
    return tray.reduce((t, l) => {
      const m = metaOf(l); t.items += l.qty; t.price += cfgPrice(l);
      if (m.kcal != null) { t.kcal += m.kcal * l.qty; t.p += m.p * l.qty; t.c += m.c * l.qty; t.f += m.f * l.qty; }
      return t;
    }, { items: 0, price: 0, kcal: 0, p: 0, c: 0, f: 0 });
  }
  function updateFab() {
    const t = trayTotals(), fab = $('#trayFab');
    fab.hidden = !t.items; document.body.classList.toggle('has-tray', !!t.items);
    $('#trayCount').textContent = t.items; $('#trayTotal').textContent = inr(t.price);
  }
  const lineDetail = l => [...(l.custom ? metaOf(l).parts : []), l.choice, l.rice, ...(l.addons || []).map(id => `${id} ${byA(id).name}`), ...(l.notes || [])].filter(Boolean).join(' · ');
  function renderTray() {
    const t = trayTotals(), body = $('#trayBody');
    if (!tray.length) {
      body.innerHTML = `<div class="tray-head"><h2 id="trayTitle">Your tray</h2></div>
        <div class="tray-empty"><div class="bowl">🥗</div><p>Your tray is empty.<br>Pick a plate to get started.</p><button class="btn primary block-w" data-close-tray>Browse the menu</button></div>`;
      return;
    }
    body.innerHTML = `
      <div class="tray-head"><h2 id="trayTitle">Your tray</h2><button data-clear data-sfx="remove">Clear all</button></div>
      ${tray.map((l, i) => { const m = metaOf(l); return `
        <div class="line glass-sm" style="animation-delay:${i * 50}ms" data-i="${i}">
          <img src="${m.img}" alt="">
          <div class="line-main"><b><span>${m.num}</span>${m.code}</b><p>${lineDetail(l) || (m.custom ? 'Custom plate' : m.sub)}</p></div>
          <div class="line-side"><strong>${inr(cfgPrice(l))}</strong>
            <div class="mini-step"><button data-lq="-1" data-sfx="tick" aria-label="Less">${l.qty === 1 ? '<svg><use href="#i-close"/></svg>' : '<svg><use href="#i-minus"/></svg>'}</button><b>${l.qty}</b><button data-lq="1" data-sfx="tick" aria-label="More"><svg><use href="#i-plus"/></svg></button></div>
          </div>
        </div>`; }).join('')}
      <div class="totals glass">
        <div class="totals-row"><span>${t.items} item${t.items > 1 ? 's' : ''}</span><strong>${inr(t.price)}</strong></div>
        ${t.kcal ? `<div class="tmac">
          <div class="mac k"><b>${t.kcal}</b><span>kcal</span></div><div class="mac"><b>${t.p}g</b><span>Protein</span></div>
          <div class="mac"><b>${t.c}g</b><span>Carbs</span></div><div class="mac"><b>${t.f}g</b><span>Fats</span></div></div>` : ''}
      </div>
      ${budgetStrip(t)}
      <div class="order-box glass" id="orderBox">
        <h3>Order ahead <span>The chef gets it instantly on WhatsApp</span></h3>
        <label class="o-label" for="oName">Your name</label>
        <input class="o-input" id="oName" autocomplete="given-name" placeholder="So the chef can call your order" value="${esc(ord.name)}">
        <p class="o-label">How</p>
        <div class="opts" data-okey="mode">${[['pickup', 'Pick up at counter'], ['dine', 'Eat at the cafe'], ['delivery', 'Home delivery']].map(([v, l]) => `<button class="opt ${v === ord.mode ? 'on' : ''}" data-val="${v}">${l}</button>`).join('')}</div>
        <label class="o-label" for="oBranch" id="oBranchLbl">${ord.mode === 'delivery' ? 'Nearest branch' : 'Branch'}</label>
        <select class="o-input" id="oBranch">${branches.map(b => `<option ${b.label === ord.branch ? 'selected' : ''}>${b.label}</option>`).join('')}</select>
        <div id="oAddrWrap" ${ord.mode === 'delivery' ? '' : 'hidden'}>
          <div class="o-deliv"><svg><use href="#i-scooter"/></svg><span><b>Free delivery within 1 km</b> of the branch. Further away? The cafe confirms the charge on WhatsApp.</span></div>
          <label class="o-label" for="oAddr">Delivery address</label>
          <textarea class="o-input" id="oAddr" rows="2" autocomplete="street-address" placeholder="Flat / house no., building, street">${esc(ord.addr)}</textarea>
          <label class="o-label" for="oLand">Landmark</label>
          <input class="o-input" id="oLand" placeholder="Near…" value="${esc(ord.land)}">
          <button class="btn ghost block-w o-loc ${ord.loc ? 'got' : ''}" id="oLoc" type="button"><svg><use href="#i-pin"/></svg><span>${ord.loc ? 'Location added ✓ — tap to update' : 'Add my exact location (Google Maps pin)'}</span></button>
        </div>
        <p class="o-label" id="oWhenLbl">${ord.mode === 'delivery' ? 'Deliver in' : 'Ready in'}</p>
        <div class="opts o-when" data-okey="when">${WHEN.map(w => `<button class="opt ${w === ord.when ? 'on' : ''}" data-val="${w}">${w ? w + ' min' : 'ASAP'}</button>`).join('')}</div>
        <p class="o-ready" id="oReady"></p>
        <p class="o-label">Payment</p>
        <div class="o-upi"><i class="o-upi-ic"><svg><use href="#i-qr"/></svg></i><div><b>Pay first with UPI</b><span>GPay, PhonePe, Paytm or any UPI app. Your order goes to the kitchen once it's paid.</span></div></div>
      </div>
      <div class="tray-actions">
        <button class="btn terra block-w" id="payOrder" data-sfx="none"><svg><use href="#i-qr"/></svg>Pay ${inr(t.price)} &amp; place order</button>
        <button class="btn ghost block-w" data-counter-all data-sfx="none"><svg><use href="#i-bolt"/></svg>Already here? Show it at the counter</button>
      </div>
      <p class="note">After paying, WhatsApp opens with your order typed out — just tap Send. All meals are freshly cooked to order. Macros are calculated from raw ingredient weights; add-ons not included. Custom plate prices are estimates the cafe confirms.</p>`;
    updateReady();
  }
  /* ---------- order ahead via WhatsApp: delivery + payment ---------- */
  // Every dish is cooked fresh: the earliest pickup / delivery slot is 20 minutes (more than 18 min cooking)
  const WHEN = [20, 25, 30, 45, 60];
  const ord = Object.assign({ name: '', when: 20, mode: 'pickup', branch: branches[0].label, addr: '', land: '', loc: '', pay: 'counter' }, store.get('hh-order', {}));
  if (!WHEN.includes(ord.when)) ord.when = WHEN.find(w => w >= ord.when) || WHEN[0];
  if (!branches.some(b => b.label === ord.branch)) ord.branch = (branches.find(b => b.gym === ord.branch) || branches[0]).label;
  const esc = v => String(v || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const payRef = () => { if (!ord.ref || ord.refAt < Date.now() - 3600e3) { ord.ref = 'HH-' + String(Math.floor(1000 + Math.random() * 9000)); ord.refAt = Date.now(); } return ord.ref; };
  const readyAt = () => new Date(Date.now() + ord.when * 60000).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  function updateReady() {
    const el = $('#oReady'); if (!el) return;
    const dl = ord.mode === 'delivery';
    el.innerHTML = ord.when ? `<svg><use href="#i-bolt"/></svg>${dl ? 'Arrives around' : 'Ready by'} <b>${readyAt()}</b>${dl ? '' : ' \u2014 perfect for straight after your workout'}` : `<svg><use href="#i-bolt"/></svg>${dl ? 'Out for delivery as soon as it\u2019s cooked' : 'The kitchen starts as soon as they see it'}`;
  }
  function refreshOrderUI() {
    const dl = ord.mode === 'delivery';
    $('#oAddrWrap').hidden = !dl;
    $('#oBranchLbl').textContent = dl ? 'Nearest branch' : 'Branch';
    $('#oWhenLbl').textContent = dl ? 'Deliver in' : 'Ready in';
    updateReady();
  }
  // Kept short on purpose: meal, customer name, branch and price (plus the address for home delivery)
  function orderMessage() {
    const t = trayTotals();
    const meals = tray.map(l => { const m = metaOf(l), opt = [l.choice, l.rice].filter(x => x && !String(m.code).toLowerCase().includes(String(x).toLowerCase())).join(', ');
      return `${m.custom ? 'Custom plate' : m.code}${opt ? ` (${opt})` : ''} \u00d7${l.qty}`; }).join(', ');
    const paid = ord.payLater ? 'pay at counter' : 'paid by UPI';
    return [
      `*New order*`,
      `Meal: ${meals}`,
      `Name: ${ord.name.trim()}`,
      `Branch: ${ord.branch}`,
      `Price: *${inr(t.price)}* (${paid})`,
      ...(ord.mode === 'delivery' ? [`Deliver to: ${ord.addr.trim()}${ord.land.trim() ? ', ' + ord.land.trim() : ''}`] : []),
    ].join('\n');
  }
  const upiLink = amount => `upi://pay?pa=${contact.upiId}&pn=${encodeURIComponent(contact.upiName)}&am=${amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent((payRef() + ' ' + (ord.name || '').trim()).trim().slice(0, 40))}`;
  const saveOrd = () => store.set('hh-order', ord);
  $('#trayBody').addEventListener('input', e => {
    const id = e.target.id;
    if (id === 'oName') ord.name = e.target.value;
    if (id === 'oAddr') ord.addr = e.target.value;
    if (id === 'oLand') ord.land = e.target.value;
    if (id === 'oBranch') ord.branch = e.target.value;
    e.target.classList.remove('bad'); saveOrd();
  });
  $('#trayBody').addEventListener('change', e => { if (e.target.id === 'oBranch') { ord.branch = e.target.value; saveOrd(); } });
  $('#trayBody').addEventListener('click', e => {
    const opt = e.target.closest('[data-okey] .opt');
    if (opt) {
      const k = opt.parentElement.dataset.okey; ord[k] = k === 'when' ? +opt.dataset.val : opt.dataset.val;
      $$('.opt', opt.parentElement).forEach(o => o.classList.toggle('on', o === opt));
      if (k === 'mode') refreshOrderUI(); else updateReady();
      saveOrd(); return;
    }
    const loc = e.target.closest('#oLoc');
    if (loc) {
      const lbl = $('span', loc);
      if (!navigator.geolocation) { toast('Location isn\u2019t available here \u2014 add a landmark instead', false); return; }
      lbl.textContent = 'Finding you\u2026';
      try {
        navigator.geolocation.getCurrentPosition(p => {
          ord.loc = `https://maps.google.com/?q=${p.coords.latitude.toFixed(6)},${p.coords.longitude.toFixed(6)}`; saveOrd();
          loc.classList.add('got'); lbl.textContent = 'Location added \u2713 \u2014 tap to update'; SFX.play('select'); toast('Map pin added to your order');
        }, () => { lbl.textContent = 'Add my exact location (Google Maps pin)'; toast('Couldn\u2019t get your location \u2014 add a landmark instead', false); }, { enableHighAccuracy: true, timeout: 12000 });
      } catch (err) { lbl.textContent = 'Add my exact location (Google Maps pin)'; toast('Location isn\u2019t available here', false); }
      return;
    }
    if (e.target.closest('#payOrder')) {
      const dl = ord.mode === 'delivery';
      const bad = !ord.name.trim() ? $('#oName') : (dl && !ord.addr.trim()) ? $('#oAddr') : null;
      if (bad) {
        bad.classList.add('bad'); bad.focus({ preventScroll: true });
        bad.scrollIntoView({ behavior: 'smooth', block: 'center' }); SFX.play('remove'); SFX.buzz([20, 40, 20]);
        toast(bad.id === 'oName' ? 'Add your name first' : 'Add your delivery address', false); return;
      }
      saveOrd(); showPay();
    }
  });
  /* ---------- pay-first UPI screen ---------- */
  function qrSvg(text) {
    const q = qrcode(0, 'H'); q.addData(text); q.make();
    const n = q.getModuleCount(), hole = Math.ceil(n * 0.22) | 1, h0 = (n - hole) / 2;
    const finder = (r, c) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
    let dots = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if (!q.isDark(r, c) || finder(r, c)) continue;
      if (r >= h0 - .5 && r < h0 + hole && c >= h0 - .5 && c < h0 + hole) continue;
      dots += `<rect x="${c + .04}" y="${r + .04}" width=".92" height=".92" rx=".3"/>`;
    }
    const eye = (x, y) => `<rect x="${x + .5}" y="${y + .5}" width="6" height="6" rx="2" fill="none" stroke="#1D4A2D" stroke-width="1"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3" rx="1" fill="#B4532A"/>`;
    const cx = n / 2, lr = hole / 2;
    return `<svg class="qr-svg" viewBox="-2 -2 ${n + 4} ${n + 4}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="UPI payment QR">
      <defs><linearGradient id="qrg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2E6B3B"/><stop offset="1" stop-color="#14361F"/></linearGradient></defs>
      <rect x="-2" y="-2" width="${n + 4}" height="${n + 4}" rx="3" fill="#FBF8F1"/>
      <g fill="url(#qrg)">${dots}</g>${eye(0, 0)}${eye(n - 7, 0)}${eye(0, n - 7)}
      <circle cx="${cx}" cy="${cx}" r="${lr}" fill="#FBF8F1"/><circle cx="${cx}" cy="${cx}" r="${lr - .6}" fill="#F4EEE2" stroke="#1D4A2D" stroke-width=".25"/>
      <image href="assets/brand/logo.png" x="${cx - lr + .9}" y="${cx - lr + .9}" width="${(lr - .9) * 2}" height="${(lr - .9) * 2}"/></svg>`;
  }
  /* Payment without a gateway: Google Pay and other apps refuse payment links from websites to a business UPI ID
     (only signed links from a payment gateway are allowed; the PIN is taken, then the bank rejects it).
     Scanning the cafe's QR is a normal shop payment and always works, so: save the QR, open the UPI app,
     Scan → gallery → pick the QR → type the amount → PIN. These buttons only open the app. */
  const UA = navigator.userAgent, isAndroid = /Android/i.test(UA), isIOS = /iPhone|iPad|iPod/i.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const QR_FILE = '/assets/brand/cafe-upi-qr.jpg';
  function upiApps() {
    const app = (name, mark, c, pkg, ios) => ({ name, mark, c, href: isAndroid ? `intent:#Intent;package=${pkg};end` : isIOS ? ios : '' });
    return [
      app('Google Pay', 'G', '#1A73E8', 'com.google.android.apps.nbu.paisa.user', 'gpay://'),
      app('PhonePe', 'Pe', '#5F259F', 'com.phonepe.app', 'phonepe://'),
      app('Paytm', 'P', '#00B9F1', 'net.one97.paytm', 'paytmmp://'),
      { ...app('WhatsApp', 'W', '#1FA855', 'com.whatsapp', 'whatsapp://'), svg: 'i-wa' },
    ].filter(a => a.href);
  }
  // A UPI QR with the amount already in it: scanning it (also from the gallery) fills in the price in the UPI app
  const amountQr = amt => `upi://pay?pa=${contact.upiId}&pn=${encodeURIComponent(contact.upiName)}&am=${Number(amt).toFixed(2)}&cu=INR&tn=${encodeURIComponent(('Order ' + payRef()).slice(0, 30))}`;
  function amountQrPng(amt) { // plain black-on-white for the most reliable scanning, with the amount written on it
    const q = qrcode(0, 'M'); q.addData(amountQr(amt)); q.make();
    const n = q.getModuleCount(), W = 1080, H = 1350, box = 840, cell = Math.floor(box / (n + 8)), size = cell * (n + 8), ox = (W - size) / 2, oy = 330;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
    g.fillStyle = '#F7F1E6'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#1D4A2D'; g.font = '700 54px Georgia, serif'; g.textAlign = 'center'; g.fillText('The Healthy Hub Cafe', W / 2, 110);
    g.fillStyle = '#B4532A'; g.font = '800 112px system-ui, sans-serif'; g.fillText('Pay \u20b9' + amt, W / 2, 240);
    g.fillStyle = '#fff'; g.fillRect(ox, oy, size, size); g.fillStyle = '#111';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect(ox + (c + 4) * cell, oy + (r + 4) * cell, cell, cell);
    g.fillStyle = '#1D4A2D'; g.font = '600 40px system-ui, sans-serif';
    g.fillText('Scan with any UPI app \u00b7 amount is filled in', W / 2, oy + size + 80);
    g.fillStyle = '#6B6B6B'; g.font = '500 30px ui-monospace, Menlo, Consolas, monospace'; g.fillText(contact.upiId + ' \u00b7 Order ' + payRef(), W / 2, oy + size + 135);
    return new Promise(res => cv.toBlob(res, 'image/png'));
  }
  let qrBlob = null;
  const loadQr = () => qrBlob ? Promise.resolve(qrBlob) : fetch(QR_FILE).then(r => r.blob()).then(b => (qrBlob = b));
  // Save the cafe's official QR to the phone: share sheet ("Save image" / "Save to Photos") where it exists, else a download
  async function saveCafeQr(amt) {
    SFX.play('select');
    try {
      const b = amt ? await amountQrPng(amt) : await loadQr();
      const fname = amt ? `HealthyHub-Pay-${amt}.png` : 'HealthyHub-UPI-QR.jpg';
      const f = new File([b], fname, { type: b.type || 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [f] })) {
        try { await navigator.share({ files: [f], title: 'Healthy Hub Cafe UPI QR' }); toast('Saved? Now open your UPI app → Scan → gallery'); return; }
        catch (e) { if (e && e.name === 'AbortError') return; }
      }
      const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = fname; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      toast(isIOS ? 'If it opened, press and hold the QR → Save to Photos' : 'QR saved to your phone — open your UPI app → Scan → gallery');
    } catch (e) { toast('Press and hold the QR below → Save image', false); }
  }
  const appButtons = () => upiApps().map(a => `<a class="upi-app" data-upi-app href="${a.href}" style="--c:${a.c}" data-sfx="none"><i>${a.svg ? `<svg><use href="#${a.svg}"/></svg>` : a.mark}</i><span>${a.name}</span></a>`).join('');
  function showPay() {
    const t = trayTotals(), p = $('#pay'); ord.payLater = false; ord.pid = ''; ord.pidOk = false;
    if (GW.enabled) {
      p.innerHTML = `
      <button class="pay-x" data-pay-close aria-label="Close"><svg><use href="#i-close"/></svg></button>
      <div class="pay-in gw">
        <p class="pay-step"><span>1</span>Pay <i></i><span class="off">2</span>Place order</p>
        <div class="pay-amt">${inr(t.price)}</div>
        <p class="pay-to">to <b>The Healthy Hub Cafe</b> · ${t.items} item${t.items > 1 ? 's' : ''}</p>
        <div class="gw-apps"><span style="--c:#1A73E8">G</span><span style="--c:#5F259F">Pe</span><span style="--c:#00B9F1">P</span><span style="--c:#B4532A">₹</span></div>
        <button class="btn terra block-w gw-pay" id="gwPay" data-sfx="none"><svg><use href="#i-bolt"/></svg>Pay ${inr(t.price)}</button>
        <p class="gw-note">Google Pay · PhonePe · Paytm · any UPI app · cards<br><b>Just enter your UPI PIN.</b> Your order is confirmed the moment you pay.</p>
        ${GW.mode === 'test' ? '<p class="gw-test">Test mode · no real money is taken</p>' : ''}
        <a class="pay-later" id="payLater" href="#" target="_blank" rel="noopener" data-sfx="none">Can’t pay now? Order and pay ${inr(t.price)} at the counter</a>
        <p class="gw-secure"><svg><use href="#i-check"/></svg>Secured by Razorpay</p>
      </div>`;
      saveOrd(); p.classList.add('on'); document.body.classList.add('locked'); SFX.play('open'); SFX.buzz(12);
      return;
    }
    loadQr().catch(() => {});
    p.innerHTML = `
      <button class="pay-x" data-pay-close aria-label="Close"><svg><use href="#i-close"/></svg></button>
      <div class="pay-in">
        <p class="pay-step"><span>1</span>Pay <i></i><span class="off">2</span>Place order</p>
        <div class="pay-amt">${inr(t.price)}</div>
        <p class="pay-to">to <b>${esc(contact.upiName)}</b> · ${t.items} item${t.items > 1 ? 's' : ''}</p>
        <div class="pay-box">
          <p class="pay-box-h"><b>Pay from this phone in 3 steps</b><span>Works with every UPI app</span></p>
          <ol class="pay-steps">
            <li><span class="ps-t"><b>Save the payment QR</b>: ${inr(t.price)} is already inside it</span>
              <button class="btn terra block-w" data-save-cafe-qr data-amt="${t.price}" data-sfx="none"><svg><use href="#i-down"/></svg>Save ${inr(t.price)} QR to phone</button></li>
            <li><span class="ps-t"><b>Open your UPI app</b> → <b>Scan</b> → tap the <b>gallery / photo</b> icon → pick the saved QR</span>
              ${upiApps().length ? `<div class="upi-apps">${appButtons()}</div>` : ''}</li>
            <li><span class="ps-t">Check <b>${inr(t.price)}</b> is filled in, then enter your UPI PIN</span>
              <button class="amt-chip" data-copy-amt data-sfx="none"><span>If it’s empty, type</span><b>${inr(t.price)}</b><em><svg><use href="#i-copy"/></svg>Copy</em></button></li>
          </ol>
        </div>
        <p class="pay-or"><span>or scan with another phone</span></p>
        <div class="qr-card"><div class="qr-wrap">${qrSvg(amountQr(t.price))}<i class="qr-scan"></i></div>
          <div class="qr-id"><span>UPI ID</span><b>${contact.upiId}</b><button data-copy-upi aria-label="Copy UPI ID"><svg><use href="#i-copy"/></svg></button></div>
          <p class="qr-apps">${inr(t.price)} fills in when you scan</p></div>
        <div class="pay-done">
          <p class="pd-h"><b>Paid?</b> Send your order to the kitchen</p>
          <a class="btn wa block-w" id="waOrder" href="#" target="_blank" rel="noopener" data-sfx="none"><svg><use href="#i-wa"/></svg>I've paid · place order</a>
          <details class="utr-opt"><summary>Add UPI transaction ID (optional)</summary>
            <input class="o-input" id="oUtr" inputmode="numeric" autocomplete="off" placeholder="12-digit UTR / UPI ref" value="${esc(ord.utr || '')}"></details>
          <p class="pay-fine">Order ref <b>${payRef()}</b>. The cafe checks the payment in Paytm, then starts cooking.</p>
          <a class="pay-later" id="payLater" href="#" target="_blank" rel="noopener" data-sfx="none">Can’t pay now? Order and pay ${inr(t.price)} at the counter</a>
        </div>
      </div>`;
    saveOrd(); updateUtr();
    p.classList.add('on'); document.body.classList.add('locked'); SFX.play('open'); SFX.buzz(12);
  }
  const utrOk = () => true;
  let payTried = false;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !payTried || !$('#pay').classList.contains('on')) return;
    payTried = false;
    const d = $('#pay .pay-done'); if (!d) return;
    d.classList.add('back'); d.scrollIntoView({ behavior: 'smooth', block: 'center' });
    SFX.play('tick'); SFX.buzz(15); toast('Payment done? Tap \u201cI\u2019ve paid\u201d to send your order');
  });
  function updateUtr() { const w = $('#waOrder'); if (w) { w.classList.toggle('dim', !utrOk()); w.setAttribute('aria-disabled', String(!utrOk())); } }
  function closePay() { $('#pay').classList.remove('on'); if (!$('#traySheet').classList.contains('on')) document.body.classList.remove('locked'); SFX.play('close'); }
  $('#pay').addEventListener('input', e => { if (e.target.id === 'oUtr') { ord.utr = e.target.value; e.target.classList.remove('bad'); saveOrd(); updateUtr(); } });
  $('#pay').addEventListener('click', e => {
    if (e.target.closest('[data-pay-close]')) { closePay(); return; }
    if (e.target.closest('[data-upi-app]')) { payTried = true; try { navigator.clipboard && navigator.clipboard.writeText(String(trayTotals().price)).catch(() => {}); } catch (er) {} toast('In the app: Scan \u2192 gallery \u2192 pick the saved QR \u2192 check ' + inr(trayTotals().price) + ' \u2192 PIN', true); SFX.play('select'); return; }
    { const sq = e.target.closest('[data-save-cafe-qr]'); if (sq) { saveCafeQr(+sq.dataset.amt || 0); return; } }
    if (e.target.closest('[data-copy-upi]')) { (navigator.clipboard ? navigator.clipboard.writeText(contact.upiId) : Promise.reject()).then(() => toast('UPI ID copied'), () => toast(contact.upiId)); SFX.play('tick'); return; }
    const gwb = e.target.closest('#gwPay'); if (gwb) { SFX.play('select'); gwCheckout(gwb); return; }
    if (e.target.closest('#gwSend')) { SFX.play('add'); setTimeout(() => { ord.ref = ''; ord.pid = ''; saveOrd(); }, 400); return; }
    if (e.target.closest('[data-save-qr]')) { saveQr(); return; }
    if (e.target.closest('[data-copy-amt]')) { const v = String(trayTotals().price); (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).then(() => toast('Amount copied: \u20b9' + v), () => toast('\u20b9' + v)); SFX.play('tick'); return; }
    const later = e.target.closest('#payLater');
    if (later) {
      ord.payLater = true; later.href = waUrl(orderMessage()); SFX.play('add'); logOrder('counter');
      logToday(tray.map(l => ({ ...metaOf(l), qty: l.qty, linePrice: cfgPrice(l) })));
      setTimeout(() => { toast('WhatsApp opened \u2014 tap Send, then pay at the counter'); ord.ref = ''; ord.payLater = false; saveOrd(); }, 400);
      return;
    }
    const send = e.target.closest('#waOrder');
    if (send) {
      ord.payLater = false; send.href = waUrl(orderMessage()); SFX.play('add'); logOrder('upi');
      logToday(tray.map(l => ({ ...metaOf(l), qty: l.qty, linePrice: cfgPrice(l) })));
      setTimeout(() => { toast('WhatsApp opened \u2014 tap Send there'); ord.ref = ''; ord.utr = ''; saveOrd(); }, 400);
    }
  });
  // Save every order on the server (owner dashboard + Excel). Fire-and-forget: WhatsApp opens right after.
  async function logOrder(pay, payId) {
    try {
      const human = await humanToken('order');
      const lines = tray.map(l => l.custom
        ? { custom: true, build: l.custom, qty: l.qty, price: metaOf(l).price, title: metaOf(l).code, detail: lineDetail(l) }
        : { n: l.n, qty: l.qty, addons: l.addons || [], detail: lineDetail(l) });
      fetch('/api/order', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: payRef(), name: ord.name.trim(), branch: ord.branch, mode: ord.mode, lines, pay, payId: payId || '', human }) }).catch(() => {});
    } catch (e) {}
  }
  function loadRzp() {
    return window.Razorpay ? Promise.resolve() : new Promise((ok, no) => {
      const s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js';
      s.onload = ok; s.onerror = () => no(new Error('Could not open payment. Check your internet and try again.')); document.head.appendChild(s);
    });
  }
  async function gwCheckout(btn) {
    const html = btn.innerHTML; btn.disabled = true; btn.classList.add('busy'); btn.textContent = 'Opening payment\u2026';
    try {
      await loadRzp();
      const lines = tray.map(l => l.custom ? { custom: true, build: l.custom, qty: l.qty } : { n: l.n, qty: l.qty, addons: l.addons || [] });
      const human = await humanToken('pay');
      const r = await fetch('/api/pay-order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lines, name: ord.name, ref: payRef(), branch: ord.branch, human }) });
      const o = await r.json().catch(() => ({})); if (!r.ok) throw new Error(o.error || 'Payment could not start');
      const rz = new window.Razorpay({
        key: o.key, order_id: o.orderId, amount: o.amount, currency: 'INR',
        name: 'The Healthy Hub Cafe', description: 'Order ' + payRef(), image: location.origin + '/assets/brand/logo.png',
        prefill: { name: ord.name.trim() }, notes: { ref: payRef() }, theme: { color: '#1D4A2D' },
        handler: resp => gwVerify(resp),
        modal: { ondismiss: () => toast('Payment cancelled \u2014 nothing was charged', false) },
      });
      rz.on('payment.failed', e => toast((e && e.error && e.error.description) || 'Payment failed \u2014 try again', false));
      rz.open();
    } catch (e) { toast(e.message, false); SFX.play('remove'); }
    finally { btn.disabled = false; btn.classList.remove('busy'); btn.innerHTML = html; }
  }
  async function gwVerify(resp) {
    const p = $('#pay');
    p.innerHTML = `<div class="pay-in gw"><div class="gw-wait"><i></i><b>Confirming your payment\u2026</b></div></div>`;
    let v = {};
    try {
      const r = await fetch('/api/pay-verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orderId: resp.razorpay_order_id, paymentId: resp.razorpay_payment_id, signature: resp.razorpay_signature }) });
      v = await r.json().catch(() => ({}));
    } catch (e) {}
    ord.pid = resp.razorpay_payment_id; ord.pidOk = !!v.ok; ord.paidAmt = v.amount || trayTotals().price; saveOrd();
    const ok = !!v.ok, msg = orderMessage();
    logOrder('online', ord.pid);
    logToday(tray.map(l => ({ ...metaOf(l), qty: l.qty, linePrice: cfgPrice(l) })));
    p.innerHTML = `
      <button class="pay-x" data-pay-close aria-label="Close"><svg><use href="#i-close"/></svg></button>
      <div class="pay-in gw paid">
        <div class="gw-tick"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24"/><path d="M15 27l7 7 15-16"/></svg></div>
        <h2>${ok ? 'Payment successful' : 'Payment received'}</h2>
        <div class="pay-amt sm">${inr(ord.paidAmt)}</div>
        <p class="pay-to">Payment ID <b>${esc(ord.pid)}</b>${ok ? '' : '<br>We couldn\u2019t confirm it automatically \u2014 show this screen at the counter.'}</p>
        <a class="btn wa block-w" id="gwSend" href="${waUrl(msg)}" target="_blank" rel="noopener" data-sfx="none"><svg><use href="#i-wa"/></svg>Send order to kitchen</a>
        <p class="gw-note">WhatsApp opens with your paid order ready \u2014 just tap Send.</p>
      </div>`;
    SFX.play('add'); SFX.buzz([15, 40, 25]);
    setTimeout(() => { if ($('#gwSend')) location.href = waUrl(msg); }, 1600);
  }
  function saveQr() {
    const svg = $('#pay .qr-svg'); if (!svg) return;
    const logo = new Image(); logo.src = 'assets/brand/logo.png';
    logo.onload = () => {
      const S = 1080, cv = document.createElement('canvas'); cv.width = S; cv.height = Math.round(S * 1.3);
      const g = cv.getContext('2d'); g.fillStyle = '#F4EEE2'; g.fillRect(0, 0, cv.width, cv.height);
      const src = svg.outerHTML.replace(/<image[^>]*\/?>(<\/image>)?/, '');
      const im = new Image();
      im.onload = () => {
        g.fillStyle = '#1D4A2D'; g.textAlign = 'center'; g.font = '700 54px Georgia, serif';
        g.fillText(contact.upiName, S / 2, 120);
        g.font = '700 84px Georgia, serif'; g.fillStyle = '#B4532A'; g.fillText('Pay ' + inr(trayTotals().price), S / 2, 225);
        const q = 860, x = (S - q) / 2, y = 280; g.drawImage(im, x, y, q, q);
        const lw = q * 0.15; g.drawImage(logo, S / 2 - lw / 2, y + q / 2 - lw / 2, lw, lw);
        g.fillStyle = '#3B4A3E'; g.font = '600 34px Arial, Helvetica, sans-serif'; g.fillText('UPI ID: ' + contact.upiId, S / 2, y + q + 70);
        g.font = '500 28px system-ui, sans-serif'; g.fillText('UPI app \u2192 Scan \u2192 Gallery \u2192 enter ' + inr(trayTotals().price) + ' \u00b7 Ref ' + payRef(), S / 2, y + q + 120);
        const a = document.createElement('a'); a.download = `HealthyHub-pay-${payRef()}.png`; a.href = cv.toDataURL('image/png'); a.click();
        toast('QR saved \u2014 open your UPI app and scan from gallery');
      };
      im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(src);
    };
    SFX.play('select');
  }
  setInterval(() => { if ($('#traySheet').classList.contains('on')) updateReady(); }, 30000);
  $('#trayFab').addEventListener('click', () => { renderTray(); openSheet($('#traySheet')); SFX.play('open'); });
  $('#trayFab').dataset.sfx = 'none';
  $('#trayBody').addEventListener('click', e => {
    if (e.target.closest('[data-close-tray]')) { closeSheet(); go('menu'); return; }
    if (e.target.closest('[data-clear]')) { tray = []; saveTray(); renderTray(); return; }
    if (e.target.closest('[data-counter-all]')) { showCounter(tray); return; }
    const b = e.target.closest('[data-lq]'); if (!b) return;
    const row = b.closest('.line'), i = +row.dataset.i;
    tray[i].qty += +b.dataset.lq;
    if (tray[i].qty <= 0) {
      SFX.play('remove'); row.classList.add('out');
      setTimeout(() => { tray.splice(i, 1); saveTray(); renderTray(); if (!tray.length) setTimeout(closeSheet, 600); }, 330);
      return;
    }
    saveTray(); renderTray();
  });
  updateFab();

  /* ---------- counter mode ---------- */
  let wake = null;
  function showCounter(lines) {
    const c = $('#counter');
    if (lines.length === 1) {
      const l = lines[0], m = metaOf(l);
      c.innerHTML = `
        <img class="c-logo" src="assets/brand/logo.png" alt="">
        <p class="c-k">Please prepare</p>
        <div class="c-big ${m.custom ? 'cust' : ''}">${m.custom ? 'Custom' : m.num}</div>
        <div class="c-name">${m.code}</div>
        <p class="c-dish">${m.custom ? 'Custom plate' : m.sub}${l.qty > 1 ? ` · ×${l.qty}` : ''}</p>
        <div class="c-chips">${[...(m.parts || []), l.choice, l.rice].filter(Boolean).map(x => `<span>${x}</span>`).join('')}${(l.addons || []).map(id => `<span class="a">${id} · ${byA(id).name}</span>`).join('')}${(l.notes || []).map(x => `<span class="nt">${x}</span>`).join('')}</div>
        <button class="c-close" data-sfx="close">Done</button>`;
    } else {
      const t = trayTotals();
      c.innerHTML = `
        <img class="c-logo" src="assets/brand/logo.png" alt="">
        <p class="c-k">Order · ${t.items} item${t.items > 1 ? 's' : ''} · ${inr(t.price)}</p>
        <div class="c-list">${lines.map((l, i) => { const m = metaOf(l); return `
          <div class="c-line" style="animation-delay:${i * 80}ms"><span class="n ${m.custom ? 'cust' : ''}">${m.num}</span>
            <div><b>${m.code}</b><small>${lineDetail(l) || (m.custom ? 'Custom plate' : m.sub)}</small></div>
            <span class="q">×${l.qty}</span></div>`; }).join('')}</div>
        <button class="c-close" data-sfx="close">Done</button>`;
    }
    c.classList.add('on'); document.body.classList.add('locked'); SFX.play('reveal'); SFX.buzz([12, 40, 20]);
    if ('wakeLock' in navigator) navigator.wakeLock.request('screen').then(w => wake = w).catch(() => {});
  }
  function closeCounter() {
    $('#counter').classList.remove('on');
    if (!openSheetEl) document.body.classList.remove('locked');
    if (wake) { wake.release().catch(() => {}); wake = null; }
  }
  $('#counter').addEventListener('click', e => { if (e.target.closest('.c-close')) closeCounter(); });

  /* ---------- build your own plate ---------- */
  const defaultBuild = () => ({ protein: 'chicken', grams: 200, style: 'tikka', carb: 'masala', carbAmt: 75, sides: ['veg', 'salad'], amt: { veg: 100, salad: 100 }, notes: [] });
  const NONE_STYLES = window.HH.NONE_STYLES;
  const fixBuild = b => { b.amt = Object.assign({ veg: 100, salad: 100 }, b.amt); const pr = custom.proteins.find(x => x.id === b.protein); if (pr.id === 'none') { if (!NONE_STYLES.includes(b.style)) b.style = 'grill'; if (!b.sides.some(x => x === 'veg' || x === 'salad')) { b.sides.push('veg', 'salad'); } } if (!pr.portions.includes(b.grams)) b.grams = pr.portions[Math.min(2, pr.portions.length - 1)]; const cb = custom.carbs.find(x => x.id === b.carb); if (!cb.amounts.includes(b.carbAmt)) b.carbAmt = cb.def || 0; return b; };
  function presetFrom(n) {
    const m = byN(n), b = defaultBuild();
    if (['paneer', 'chicken', 'soya'].includes(m.cat)) b.protein = m.cat;
    if (m.cat === 'salads') { b.protein = /Chicken/.test(m.dish) ? 'chicken' : /Soya/.test(m.dish) ? 'soya' : 'paneer'; b.carb = 'none'; b.sides = ['salad']; b.style = 'grill'; }
    const d = m.dish.toLowerCase();
    b.style = /gravy/.test(d) ? 'gravy' : /bhurji/.test(d) ? 'bhurji' : /bbq/.test(d) ? 'bbq' : /cajun/.test(d) ? 'cajun' : /peri/.test(d) ? 'peri' : /grill/.test(d) ? 'grill' : b.style;
    if (/dosa/.test(d)) { b.carb = 'dosa'; b.carbAmt = 2; b.sides = ['chutney']; }
    b.grams = /bhurji/.test(d) ? 100 : 200;
    if (b.protein === 'soya') b.grams = /bhurji/.test(d) ? 30 : 50;
    return fixBuild(b);
  }
  let bp = null, bqty = 1, shownMac = null;
  function openBuilder(preset) {
    bp = preset || store.get('hh-build2', null) || defaultBuild(); fixBuild(bp); bqty = 1; shownMac = null;
    renderBuilder(); openSheet($('#buildSheet')); SFX.play('open');
  }
  const optRow = (key, list, cur, label = x => x.name, val = x => x.id) =>
    `<div class="opts" data-bkey="${key}">${list.map(x => `<button class="opt ${String(val(x)) === String(cur) ? 'on' : ''}" data-val="${val(x)}">${label(x)}</button>`).join('')}</div>`;
  function renderBuilder() {
    const c = calcCustom(bp);
    $('#buildBody').innerHTML = `
      <div class="b-head">
        <div><p class="eyebrow">Build your own</p><h2 id="buildTitle">Make it <em>yours.</em></h2></div>
        <button class="d-close glass-sm" data-bclose aria-label="Close" data-sfx="none"><svg><use href="#i-close"/></svg></button>
      </div>
      <div class="b-live glass">
        <div class="b-live-top"><b id="bName">${c.title}</b><span class="b-price"><small>est.</small> <span id="bPrice">${inr(c.price)}</span></span></div>
        <div class="b-macros">
          ${[['kcal', 'kcal', 900, 'var(--terra)'], ['p', 'Protein', 80, 'var(--green)'], ['c', 'Carbs', 120, 'var(--gold)'], ['f', 'Fats', 60, 'var(--leaf)']].map(([k, lab, max, col]) => `
            <div class="bm"><b data-m="${k}">${k === 'kcal' ? 0 : '0g'}</b><span>${lab}</span><i><u data-bar="${k}" data-max="${max}" style="background:${col}"></u></i></div>`).join('')}
        </div>
      </div>
      <p class="b-pct" id="bPct"></p>
      <div class="b-step"><h4><span>1</span>Protein</h4>
        <div class="b-prot">${custom.proteins.map(x => `
          <button class="bp ${x.id === bp.protein ? 'on' : ''}" data-prot="${x.id}"><img src="${x.img}" alt=""><b>${x.name}</b><small>${x.sub}</small><i class="dot ${x.veg ? 'veg' : 'nonveg'}"></i></button>`).join('')}</div></div>
      ${bp.protein === 'none' ? `<p class="none-note">A plate of just veggies and salad — pick how much of each below, plus a dressing.</p>` : `<div class="b-step" id="bPortion"><h4><span>2</span>Portion <em class="raw">${bp.protein === 'soya' ? 'dry weight' : 'raw weight'}</em></h4>${optRow('grams', custom.proteins.find(x => x.id === bp.protein).portions, bp.grams, x => x + ' g', x => x)}</div>`}
      <div class="b-step"><h4><span>${bp.protein === 'none' ? 2 : 3}</span>${bp.protein === 'none' ? 'Dressing' : 'Cooking style'}</h4>${bp.protein === 'none' ? optRow('style', custom.styles.filter(x => NONE_STYLES.includes(x.id)), bp.style, x => x.id === 'grill' ? 'No dressing' : x.name) : optRow('style', custom.styles, bp.style)}</div>
      <div class="b-step"><h4><span>${bp.protein === 'none' ? 3 : 4}</span>Carbs</h4>${optRow('carb', custom.carbs, bp.carb)}
        ${bp.carb !== 'none' ? `<div class="b-qty"><span>${custom.carbs.find(x => x.id === bp.carb).per === 'g' ? 'Uncooked weight' : 'How many?'}</span>${optRow('carbAmt', custom.carbs.find(x => x.id === bp.carb).amounts, bp.carbAmt, x => custom.carbs.find(c => c.id === bp.carb).per === 'g' ? x + ' g' : '×' + x, x => x)}</div>` : ''}</div>
      <div class="b-step"><h4><span>${bp.protein === 'none' ? 4 : 5}</span>${bp.protein === 'none' ? 'Veggies & salad' : 'Sides'}</h4><div class="opts multi" data-bkey="sides">${custom.sides.map(x => `<button class="opt ${bp.sides.includes(x.id) ? 'on' : ''}" data-val="${x.id}">${x.name}${!x.amounts && x.unit ? ` <small>${x.unit}</small>` : ''}</button>`).join('')}</div>
        ${custom.sides.filter(x => x.amounts && bp.sides.includes(x.id)).map(x => `<div class="b-qty"><span>${x.name}${x.unit ? ' (' + x.unit + ')' : ''}</span><div class="opts" data-bamt="${x.id}">${x.amounts.map(a => `<button class="opt ${bp.amt[x.id] === a ? 'on' : ''}" data-val="${a}">${a} g</button>`).join('')}</div></div>`).join('')}</div>
      <div class="b-step"><h4><span>${bp.protein === 'none' ? 5 : 6}</span>Special requests</h4><div class="opts multi" data-bkey="notes">${notes.map(x => `<button class="opt ${bp.notes.includes(x) ? 'on' : ''}" data-val="${x}">${x}</button>`).join('')}</div></div>
      <p class="note left"><b>Freshly cooked, weighed raw.</b> Every ingredient is weighed before cooking, and macros are calculated per gram from those raw weights (USDA / IFCT reference data) plus the 3 g of oil in every dish. That's the most accurate way to count a cooked meal. Price is an estimate from our add-on rates; the cafe confirms the final price.</p>
      <button class="counter-link" data-bcounter data-sfx="none"><svg><use href="#i-bolt"/></svg>Show this to the counter</button>
      <div class="d-actions">
        <div class="stepper glass-sm"><button data-bq="-1" aria-label="Less"><svg><use href="#i-minus"/></svg></button><b id="bqty">${bqty}</b><button data-bq="1" aria-label="More"><svg><use href="#i-plus"/></svg></button></div>
        <button class="btn primary" id="bAdd" data-sfx="none">Add to tray · <span id="bAddPrice">${inr(c.price * bqty)}</span></button>
      </div>`;
    updateLive(true);
  }
  function updateLive(first) {
    const c = calcCustom(bp), from = shownMac || { kcal: 0, p: 0, c: 0, f: 0 };
    $('#bName').textContent = c.title; $('#bPrice').textContent = inr(c.price); $('#bAddPrice').textContent = inr(c.price * bqty);
    ['kcal', 'p', 'c', 'f'].forEach(k => {
      const el = $(`[data-m="${k}"]`), bar = $(`[data-bar="${k}"]`), a = from[k], z = c[k], t0 = performance.now(), dur = reduce ? 1 : 650;
      bar.style.width = Math.min(100, z / +bar.dataset.max * 100) + '%';
      const step = now => { const q = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - q, 3), v = a + (z - a) * e; el.textContent = k === 'kcal' ? Math.round(v) : (q < 1 ? Math.round(v) : z) + 'g'; if (q < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
      if (!first && a !== z) { el.parentElement.classList.remove('pulse'); void el.offsetWidth; el.parentElement.classList.add('pulse'); }
    });
    const tg = targets(), bpct = $('#bPct'); if (bpct) bpct.innerHTML = tg ? `≈ <b>${pct(c.kcal, tg.kcal)}%</b> of your daily calories · <b>${pct(c.p, tg.p)}%</b> of your protein` : `<button class="linkish" data-go="goals">Set your daily budget</button> to see how this plate fits your day`;
    shownMac = c; store.set('hh-build2', bp);
  }
  $('#buildBody').addEventListener('click', e => {
    const t = e.target;
    if (t.closest('[data-bclose]')) return closeSheet();
    const pb = t.closest('[data-prot]');
    if (pb) { const wasNone = bp.protein === 'none'; bp.protein = pb.dataset.prot; if (bp.protein === 'none' && !wasNone) { bp.carb = 'none'; bp.carbAmt = 0; bp.style = 'grill'; bp.sides = ['veg', 'salad']; bp.amt = { veg: 200, salad: 200 }; } fixBuild(bp); const y = $('#buildBody').scrollTop; renderBuilder(); $('#buildBody').scrollTop = y; return; }
    const opt = t.closest('.opt');
    if (opt && opt.parentElement.dataset.bamt) {
      bp.amt[opt.parentElement.dataset.bamt] = +opt.dataset.val;
      $$('.opt', opt.parentElement).forEach(o => o.classList.toggle('on', o === opt)); return updateLive();
    }
    if (opt) {
      const row = opt.parentElement, k = row.dataset.bkey; if (!k) return;
      if (row.classList.contains('multi')) { toggleIn(bp[k], opt.dataset.val); opt.classList.toggle('on'); if (k === 'sides') { const y = $('#buildBody').scrollTop; renderBuilder(); $('#buildBody').scrollTop = y; } return; }
      const v = opt.dataset.val; bp[k] = (k === 'grams' || k === 'carbAmt') ? +v : v;
      if (k === 'carb') { bp.carbAmt = custom.carbs.find(x => x.id === v).def || 0; const y = $('#buildBody').scrollTop; renderBuilder(); $('#buildBody').scrollTop = y; return; }
      $$('.opt', row).forEach(o => o.classList.toggle('on', o === opt)); return updateLive();
    }
    const q = t.closest('[data-bq]');
    if (q) { bqty = Math.max(1, Math.min(20, bqty + +q.dataset.bq)); $('#bqty').textContent = bqty; bounce($('#bqty')); return updateLive(); }
    if (t.closest('#bAdd')) { addToTray({ n: 'C', custom: JSON.parse(JSON.stringify({ ...bp, notes: [] })), notes: [...bp.notes], addons: [], qty: bqty }, $('.bp.on img')); setTimeout(() => closeSheet(true), 380); return; }
    if (t.closest('[data-bcounter]')) showCounter([{ n: 'C', custom: { ...bp, notes: [] }, notes: [...bp.notes], addons: [], qty: bqty }]);
  });
  document.addEventListener('click', e => { if (e.target.closest('[data-build]')) openBuilder(); });

  /* ---------- daily budget: calories, macros and money ---------- */
  const ACT = [[1.2, 'Desk job, little exercise'], [1.375, 'Light training 1–3×/week'], [1.55, 'Gym 3–5×/week'], [1.725, 'Hard training 6–7×/week'], [1.9, 'Athlete / physical job']];
  const GOALS = { cut: ['Lose fat', -0.2, 2.2], fit: ['Stay fit', 0, 1.6], muscle: ['Build muscle', 0.1, 2.0] };
  const getBody = () => store.get('hh-body', null);
  function targets(b = getBody()) {
    if (!b) return null;
    const bmr = 10 * b.wt + 6.25 * b.ht - 5 * b.age + (b.sex === 'f' ? -161 : 5);   // Mifflin-St Jeor
    const tdee = bmr * b.act, g = GOALS[b.goal] || GOALS.fit;
    const kcal = Math.round(tdee * (1 + g[1]) / 10) * 10;
    const p = Math.round(b.wt * g[2]);
    const f = Math.round(kcal * 0.25 / 9);
    const c = Math.max(0, Math.round((kcal - p * 4 - f * 9) / 4));
    return { bmr: Math.round(bmr), tdee: Math.round(tdee), kcal, p, c, f, money: +b.money || 0 };
  }
  const todayKey = () => new Date().toLocaleDateString('en-CA');
  function getToday() { const d = store.get('hh-today', null); return d && d.date === todayKey() ? d : { date: todayKey(), items: [] }; }
  function logToday(items) {
    const d = getToday();
    items.forEach(m => d.items.push({ id: Date.now() + Math.random(), name: m.code, num: m.num, qty: m.qty || 1, kcal: (m.kcal || 0) * (m.qty || 1), p: (m.p || 0) * (m.qty || 1), c: (m.c || 0) * (m.qty || 1), f: (m.f || 0) * (m.qty || 1), price: m.linePrice != null ? m.linePrice : m.price * (m.qty || 1) }));
    store.set('hh-today', d);
  }
  const sumToday = () => getToday().items.reduce((s, i) => ({ kcal: s.kcal + i.kcal, p: s.p + i.p, c: s.c + i.c, f: s.f + i.f, price: s.price + i.price }), { kcal: 0, p: 0, c: 0, f: 0, price: 0 });
  const pct = (v, of) => of ? Math.round(v / of * 100) : 0;
  // "This plate = x% of your day" strip used on dishes, tray and builder
  function shareStrip(m, label) {
    const tg = targets();
    if (!tg) return `<button class="share-cta" data-go="goals" data-sfx="tap"><svg><use href="#i-target"/></svg><span>Set your <b>daily budget</b> to see how much of your day ${label} uses</span><svg><use href="#i-arrow"/></svg></button>`;
    const rows = [['Calories', m.kcal, tg.kcal, 'var(--terra)'], ['Protein', m.p, tg.p, 'var(--green-2)'], ['Carbs', m.c, tg.c, 'var(--gold)'], ['Fats', m.f, tg.f, 'var(--leaf)']];
    if (tg.money && m.price != null) rows.push(['Money', m.price, tg.money, '#8AA4D6']);
    return `<div class="share glass-sm"><p class="share-h">${label} uses of your daily budget</p>${rows.map(([n, v, of, col]) => `<div class="share-row"><span>${n}</span><i><u style="width:${Math.min(100, pct(v, of))}%;background:${col}"></u></i><b>${pct(v, of)}%</b></div>`).join('')}</div>`;
  }
  const budgetStrip = t => t.kcal ? shareStrip(t, 'This order') : '';

  function renderBudget() {
    const el = $('#budgetCard'); if (!el) return;
    const b = getBody(), tg = targets(b);
    if (!b || el.dataset.edit === '1') {
      const v = b || { sex: 'm', age: 22, ht: 172, wt: 70, act: 1.55, goal: 'muscle', money: 400 };
      el.innerHTML = `
        <div class="sec-head"><h2>Your daily budget</h2><p>Tell us about you once. We work out exactly how many calories, how much protein, carbs and fat, and how much money a day fits your goal.</p></div>
        <div class="bf">
          <div class="seg" id="bfSex">${[['m', 'Male'], ['f', 'Female']].map(([k, l]) => `<button type="button" data-v="${k}" class="${v.sex === k ? 'on' : ''}">${l}</button>`).join('')}<span class="seg-pill"></span></div>
          <div class="bf-grid">
            <label><span>Age</span><input class="o-input" id="bfAge" type="number" inputmode="numeric" min="14" max="80" value="${v.age}"></label>
            <label><span>Height (cm)</span><input class="o-input" id="bfHt" type="number" inputmode="numeric" min="130" max="220" value="${v.ht}"></label>
            <label><span>Weight (kg)</span><input class="o-input" id="bfWt" type="number" inputmode="decimal" min="35" max="200" value="${v.wt}"></label>
            <label><span>Food budget / day (₹)</span><input class="o-input" id="bfMoney" type="number" inputmode="numeric" min="0" step="10" value="${v.money}"></label>
          </div>
          <label class="bf-full"><span>Activity</span><select class="o-input" id="bfAct">${ACT.map(([k, l]) => `<option value="${k}" ${+v.act === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <p class="o-label">Goal</p>
          <div class="seg" id="bfGoal">${Object.entries(GOALS).map(([k, g]) => `<button type="button" data-v="${k}" class="${v.goal === k ? 'on' : ''}">${g[0]}</button>`).join('')}<span class="seg-pill"></span></div>
          <button class="btn primary block-w" id="bfSave" data-sfx="select">Calculate my daily budget</button>
          <p class="fine-note">Saved only on this phone. Uses the Mifflin-St Jeor formula, the standard used by dietitians.</p>
        </div>`;
      el._sex = v.sex; el._goal = v.goal;
      requestAnimationFrame(positionSeg);
      return;
    }
    const s = sumToday(), left = { kcal: tg.kcal - s.kcal, p: tg.p - s.p, c: tg.c - s.c, f: tg.f - s.f, money: tg.money - s.price };
    const ring = (v, of, lab, unit, col) => { const C = 2 * Math.PI * 30, o = C - Math.min(1, of ? v / of : 0) * C; return `<div class="bring"><svg viewBox="0 0 72 72"><circle class="bg" cx="36" cy="36" r="30"/><circle class="fg" cx="36" cy="36" r="30" stroke="${col}" stroke-dasharray="${C}" stroke-dashoffset="${C}" data-off="${o}"/></svg><div><b>${Math.round(v)}${unit}</b><small>of ${Math.round(of)}${unit}</small></div><span>${lab}</span></div>`; };
    // best next plate: fits what's left of calories and money, most protein toward what's left
    const pool = meals.filter(m => m.kcal != null && m.kcal <= Math.max(left.kcal, 0) + 40 && (!tg.money || m.price <= Math.max(left.money, 0)));
    const best = pool.sort((x, y) => (Math.min(y.p, Math.max(left.p, 0)) - y.f * 0.3) - (Math.min(x.p, Math.max(left.p, 0)) - x.f * 0.3))[0];
    const items = getToday().items;
    el.innerHTML = `
      <div class="bud-top">
        <div><p class="eyebrow">Your daily budget</p><h2><span id="budKcal">${tg.kcal}</span> kcal</h2>
          <p class="bud-sub">${GOALS[b.goal][0]} · ${tg.p} g protein · ${tg.c} g carbs · ${tg.f} g fat${tg.money ? ` · ${inr(tg.money)} a day` : ''}</p></div>
        <button class="icon-btn glass-sm" id="budEdit" aria-label="Edit your details"><svg><use href="#i-sliders"/></svg></button>
      </div>
      <p class="o-label">Today</p>
      <div class="brings">${ring(s.kcal, tg.kcal, 'Calories', '', 'var(--terra)')}${ring(s.p, tg.p, 'Protein', 'g', 'var(--green-2)')}${ring(s.c, tg.c, 'Carbs', 'g', 'var(--gold)')}${ring(s.f, tg.f, 'Fats', 'g', 'var(--leaf)')}${tg.money ? ring(s.price, tg.money, 'Spent', '', '#8AA4D6').replace(/(<b>)(\d+)/, '$1₹$2').replace(/of (\d+)/, 'of ₹$1') : ''}</div>
      <div class="bud-left glass-sm">
        <p><b>Still left today:</b> ${Math.max(0, Math.round(left.kcal))} kcal · ${Math.max(0, Math.round(left.p))} g protein · ${Math.max(0, Math.round(left.c))} g carbs · ${Math.max(0, Math.round(left.f))} g fat${tg.money ? ` · ${inr(Math.max(0, Math.round(left.money)))}` : ''}</p>
        ${left.kcal < -100 ? `<p class="warn">You're ${Math.round(-left.kcal)} kcal over today's budget${b.goal === 'cut' ? ' — keep the next meal light' : ''}.</p>` : ''}
        ${left.p > 15 && best ? `<button class="bud-best" data-n="${best.n}" data-sfx="open"><span class="n">${pad(best.n)}</span><span><small>Best next plate for you</small><b>${best.dish}</b><em>${best.p} g protein · ${best.kcal} kcal · ${inr(best.price)}</em></span><svg><use href="#i-arrow"/></svg></button>` : left.p <= 15 ? `<p class="good">Protein goal ${left.p <= 0 ? 'hit' : 'almost hit'} for today. 💪</p>` : ''}
      </div>
      ${items.length ? `<p class="o-label">Eaten today</p><div class="bud-items">${items.map(i => `<div class="bud-item"><span class="n">${i.num}</span><div><b>${i.name}${i.qty > 1 ? ' ×' + i.qty : ''}</b><small>${Math.round(i.kcal)} kcal · ${Math.round(i.p)} g P · ${inr(Math.round(i.price))}</small></div><button data-rm="${i.id}" aria-label="Remove ${i.name}" data-sfx="remove"><svg><use href="#i-close"/></svg></button></div>`).join('')}</div>` : `<p class="fine-note">Orders you send from the tray are added here automatically. You can also tap “I ate this” on any dish.</p>`}
      <details class="how"><summary>How is this calculated?</summary><p>Your body burns about <b>${tg.bmr} kcal</b> at rest (Mifflin-St Jeor formula) and about <b>${tg.tdee} kcal</b> with your activity. ${b.goal === 'cut' ? 'For fat loss we take 20% off that.' : b.goal === 'muscle' ? 'For muscle gain we add 10%.' : 'To stay fit we keep it level.'} Protein is ${GOALS[b.goal][2]} g per kg of body weight, fat is 25% of calories and carbs fill the rest. Cafe dishes use the cafe's own nutrition values; custom plates are calculated per gram from raw ingredient weights.</p></details>`;
    requestAnimationFrame(() => setTimeout(() => $$('.bring .fg', el).forEach(c => c.style.strokeDashoffset = c.dataset.off), 60));
  }
  $('#budgetCard').addEventListener('click', e => {
    const el = $('#budgetCard');
    const sb = e.target.closest('.seg button');
    if (sb) { const seg = sb.parentElement; $$('button', seg).forEach(x => x.classList.toggle('on', x === sb)); if (seg.id === 'bfSex') el._sex = sb.dataset.v; else el._goal = sb.dataset.v; positionSeg(); return; }
    if (e.target.closest('#bfSave')) {
      const num = (id, lo, hi) => { const v = parseFloat($('#' + id).value); return isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null; };
      const b = { sex: el._sex || 'm', age: num('bfAge', 14, 80), ht: num('bfHt', 130, 220), wt: num('bfWt', 35, 200), act: +$('#bfAct').value, goal: el._goal || 'fit', money: num('bfMoney', 0, 5000) || 0 };
      const miss = ['bfAge', 'bfHt', 'bfWt'].find((id, i) => b[['age', 'ht', 'wt'][i]] == null);
      if (miss) { $('#' + miss).classList.add('bad'); toast('Fill in age, height and weight', false); return; }
      store.set('hh-body', b); el.dataset.edit = '0'; SFX.play('add'); toast('Daily budget ready'); renderBudget();
      plan.goal = b.goal; $$('#goalSeg button').forEach(x => x.classList.toggle('on', x.dataset.goal === b.goal)); positionSeg(); renderPicks(); return;
    }
    if (e.target.closest('#budEdit')) { el.dataset.edit = '1'; renderBudget(); return; }
    const rm = e.target.closest('[data-rm]');
    if (rm) { const d = getToday(); d.items = d.items.filter(i => String(i.id) !== rm.dataset.rm); store.set('hh-today', d); renderBudget(); return; }
    const best = e.target.closest('.bud-best'); if (best) openMeal(+best.dataset.n);
  });

  /* ---------- planner ---------- */
  const plan = { goal: 'muscle', diet: 'any', budget: Infinity };
  function positionSeg() {
    $$('.seg').forEach(seg => {
      const on = $('button.on', seg), pill = $('.seg-pill', seg);
      if (!on || !on.offsetWidth) return;
      pill.style.width = on.offsetWidth + 'px'; pill.style.transform = `translateX(${on.offsetLeft - 4}px)`;
    });
  }
  $$('.seg').forEach(seg => seg.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    $$('button', seg).forEach(x => x.classList.toggle('on', x === b));
    if (b.dataset.goal) plan.goal = b.dataset.goal;
    if (b.dataset.diet) plan.diet = b.dataset.diet;
    positionSeg(); renderPicks();
  }));
  /* budget range follows the menu: cheapest plate to the dearest, then "No limit" */
  const range = $('#budget');
  const priced = meals.filter(m => m.kcal != null).map(m => m.price);
  const B_MIN = Math.floor(Math.min(...priced) / 10) * 10, B_TOP = Math.ceil(Math.max(...priced) / 50) * 50, B_STEP = 10, B_ANY = B_TOP + 50;
  range.min = B_MIN; range.max = B_ANY; range.step = B_STEP; range.value = B_ANY;
  const budgetLabel = v => v >= B_ANY ? 'No limit' : 'Up to ' + inr(v);
  function setBudgetUI() {
    const v = +range.value; plan.budget = v >= B_ANY ? Infinity : v;
    $('#budgetOut').textContent = budgetLabel(v);
    range.style.setProperty('--p', ((v - B_MIN) / (B_ANY - B_MIN) * 100) + '%');
    range.setAttribute('aria-valuetext', budgetLabel(v));
  }
  let lastStep = B_ANY;
  range.addEventListener('input', () => {
    setBudgetUI();
    if (+range.value !== lastStep) { SFX.play('tick'); SFX.buzz(3); lastStep = +range.value; }
    renderPicks();
  });
  setBudgetUI();
  function score(m) {
    if (plan.goal === 'muscle') return m.p * 3 + m.kcal * 0.06 + m.c * 0.3;
    if (plan.goal === 'cut') return (m.p / m.kcal) * 1000 - m.f * 0.6 - Math.max(0, m.kcal - 450) * 0.08;
    const tot = m.p * 4 + m.c * 4 + m.f * 9, pP = m.p * 4 / tot, cP = m.c * 4 / tot, fP = m.f * 9 / tot;
    return 100 - (Math.abs(pP - .3) + Math.abs(cP - .4) + Math.abs(fP - .3)) * 120 + m.p * .4;
  }
  function reason(m) {
    if (plan.goal === 'muscle') return `${m.p} g protein and ${m.kcal} kcal to fuel growth`;
    if (plan.goal === 'cut') return `${(m.p / m.kcal * 100).toFixed(1)} g protein per 100 kcal`;
    const tot = m.p * 4 + m.c * 4 + m.f * 9;
    return `Balanced split · ${Math.round(m.p * 400 / tot)}% P / ${Math.round(m.c * 400 / tot)}% C / ${Math.round(m.f * 900 / tot)}% F`;
  }
  function renderPicks() {
    const pool = meals.filter(m => m.kcal != null && m.price <= plan.budget && (plan.diet === 'any' || (plan.diet === 'veg') === m.veg));
    const top = pool.sort((a, b) => score(b) - score(a)).slice(0, 3);
    const label = { muscle: 'Built for gains', cut: 'Lean and filling', fit: 'Everyday balance' }[plan.goal];
    $('#picks').innerHTML = top.length ? `<div class="pick-head"><h2>${label}</h2><span>Top ${top.length} of ${pool.length}</span></div>` +
      top.map((m, i) => mealCard(m, `<span class="rank">#${i + 1} PICK</span>`, reason(m))).join('')
      : `<div class="empty"><p>No plates in that budget. Try raising it a little.</p></div>`;
    observe($('#picks'));
  }
  function renderPlanner() {
    renderBudget();
    const bb = getBody(); if (bb && plan._synced !== true) { plan.goal = bb.goal; plan._synced = true; $$('#goalSeg button').forEach(x => x.classList.toggle('on', x.dataset.goal === bb.goal)); }
    requestAnimationFrame(positionSeg);
    renderPicks();
    const lb = meals.filter(m => m.p).map(m => ({ m, v: m.p / m.price * 100 })).sort((a, b) => b.v - a.v).slice(0, 8);
    const max = lb[0].v;
    $('#leaderboard').innerHTML = lb.map(({ m, v }) => `
      <div class="lb-row" data-n="${m.n}" style="cursor:pointer"><span class="n">${pad(m.n)}</span>
        <div><b>${m.code}</b><small>${m.sub} · ${inr(m.price)}</small><div class="lb-bar"><i data-w="${(v / max * 100).toFixed(0)}%"></i></div></div>
        <strong>${v.toFixed(1)} g</strong></div>`).join('');
  }
  $('#leaderboard').addEventListener('click', e => { const r = e.target.closest('[data-n]'); if (r) { SFX.play('open'); openMeal(+r.dataset.n); } });

  /* ---------- pass ---------- */
  $('#plans').innerHTML = plans.map(p => `
    <div class="plan glass reveal ${p.tone}" data-plan="${p.id}">
      <div class="plan-img"><img src="${p.img}" alt="" loading="lazy"><span class="badge">${p.id === 'veg' ? 'Veg' : 'Non-veg'}</span></div>
      <div class="plan-body">
        <h3>${p.name}</h3>
        <div class="plan-price"><strong>${inr(p.price)}</strong><span>/ pass</span></div>
        <div class="plan-stats">
          <div><b>${p.meals}</b><small>Meals</small></div>
          <div><b>${p.days}</b><small>Days valid</small></div>
          <div><b>${inr(Math.round(p.price / p.meals))}</b><small>Per meal</small></div>
        </div>
        ${p.note ? `<p class="plan-note">${p.note}</p>` : ''}
        <a class="btn ${p.tone === 'green' ? 'primary' : 'terra'} block-w" target="_blank" rel="noopener"
           href="${waUrl(`Hi Healthy Hub Cafe! I'd like to subscribe to the ${p.name} (${inr(p.price)}, ${p.meals} meals, ${p.days} days).`)}">
           <svg><use href="#i-wa"/></svg>Get this pass</a>
      </div>
    </div>`).join('');
  // 3D tilt
  $$('.plan').forEach(card => {
    card.addEventListener('pointermove', e => {
      if (reduce || e.pointerType === 'touch') return;
      const r = card.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
      card.style.transform = `rotateY(${x * 8}deg) rotateX(${-y * 8}deg)`;
    });
    card.addEventListener('pointerleave', () => card.style.transform = '');
  });
  $('#rules').innerHTML = planRules.map(r => `<li><svg><use href="#i-check"/></svg>${r}</li>`).join('');

  /* ---------- member account (monthly pass holders only) ---------- */
  const { passRules, passEligible } = window.HH;
  try { localStorage.removeItem('hh-mtoken'); } catch (e) {} // old tokens: the session now lives in an HttpOnly cookie
  const mem = { token: store.get('hh-min', false), data: null, pick: null, extras: [], busy: false, branch: store.get('hh-order', {}).branch || branches[0].label };
  const api = async (a, body) => {
    const r = await fetch('/api/member?a=' + a, { method: body ? 'POST' : 'GET', cache: 'no-store', credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && a !== 'login') { mem.token = false; store.set('hh-min', false); mem.data = null; }
    if (!r.ok) throw Object.assign(new Error(j.error || 'Could not reach the cafe. Check your internet.'), { status: r.status });
    return j;
  };
  const planLabel = id => (plans.find(p => p.id === id) || {}).name || id;
  const dShort = ymd => new Date(ymd + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  const tShort = iso => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

  async function renderTracker() {
    const el = $('#tracker');
    if (!mem.token) {
      el.innerHTML = `
        <div class="mem-head"><span class="mem-ic"><svg><use href="#i-pass"/></svg></span><div><h3>Member login</h3><p class="sub">For monthly pass members only. The cafe gives you your PIN when you buy a pass.</p></div></div>
        <label class="o-label" for="mPhone">Phone number</label>
        <input class="o-input" id="mPhone" inputmode="numeric" autocomplete="tel" maxlength="14" placeholder="10-digit mobile number" value="${esc(store.get('hh-mphone', ''))}">
        <label class="o-label" for="mPin">4-digit PIN</label>
        <input class="o-input pin" id="mPin" inputmode="numeric" type="password" maxlength="4" autocomplete="current-password" placeholder="••••">
        <p class="mem-err" id="mErr" hidden></p>
        <button class="btn primary block-w" id="mLogin" data-sfx="none" style="margin-top:14px"><svg><use href="#i-arrow"/></svg>Log in</button>
        <p class="fine-note">No pass yet? Pick one above and the cafe will set up your account.</p>`;
      const go = async () => {
        const b = $('#mLogin'), e = $('#mErr'); e.hidden = true;
        const phone = $('#mPhone').value.replace(/\D/g, '').slice(-10), pin = $('#mPin').value;
        if (phone.length !== 10 || !/^\d{4}$/.test(pin)) { e.textContent = 'Enter your 10-digit number and 4-digit PIN.'; e.hidden = false; return; }
        b.disabled = true; b.textContent = 'Checking…';
        try {
          const r = await api('login', { phone, pin });
          mem.token = true; store.set('hh-min', true); store.set('hh-mphone', phone);
          SFX.play('reveal'); toast('Welcome, ' + r.member.name.split(' ')[0]); renderTracker();
        } catch (er) { e.textContent = er.status === 503 ? 'Member login works on the live app (healthy-hub-cafe.vercel.app).' : er.message; e.hidden = false; b.disabled = false; b.innerHTML = '<svg><use href="#i-arrow"/></svg>Log in'; SFX.play('remove'); }
      };
      $('#mLogin').onclick = go; $('#mPin').onkeydown = ev => { if (ev.key === 'Enter') go(); };
      return;
    }
    if (!mem.data) el.innerHTML = '<div class="mem-load"><span class="spin"></span>Loading your pass…</div>';
    try { mem.data = await api('me'); } catch (er) { if (!mem.token) return renderTracker(); el.innerHTML = `<p class="mem-err">${esc(er.message)}</p><button class="btn ghost block-w" id="mRetry">Try again</button>`; $('#mRetry').onclick = renderTracker; return; }
    const { member: m, meals: hist, due, usedToday } = mem.data;
    const C = 2 * Math.PI * 50, off = C - (m.left / Math.max(1, m.mealsTotal)) * C;
    const can = m.state === 'active' && !due && usedToday < passRules.perDay;
    const why = m.state === 'expired' ? `Your pass ended on ${dShort(m.expires)}. Renew it at the counter.`
      : m.state === 'used up' ? 'All meals on this pass are used. Renew it at the counter.'
      : m.state === 'paused' ? 'This pass is paused. Please speak to the cafe.'
      : due ? `Clear ₹${due} of unpaid extras at the counter to use your next pass meal.`
      : usedToday >= passRules.perDay ? `You've had ${usedToday} pass meals today. See you tomorrow!` : '';
    el.innerHTML = `
      <div class="mem-head"><span class="mem-ic"><svg><use href="#i-pass"/></svg></span>
        <div><h3>Hi, ${esc(m.name.split(' ')[0])}</h3><p class="sub">${planLabel(m.plan)} · ${m.phone.replace(/(\d{5})(\d{5})/, '$1 $2')}</p></div>
        <button class="mem-out" id="mOut">Log out</button></div>
      <div class="trk">
        <div class="trk-ring"><svg viewBox="0 0 118 118"><defs><linearGradient id="trkGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6E9C3D"/><stop offset="1" stop-color="#1D4A2D"/></linearGradient></defs>
          <circle class="bg" cx="59" cy="59" r="50"/><circle class="fg" cx="59" cy="59" r="50" stroke-dasharray="${C}" stroke-dashoffset="${C}"/></svg>
          <div><b>${m.left}</b><small>meals left</small></div></div>
        <div class="trk-info">
          <div><span>Used</span><b>${m.mealsUsed} / ${m.mealsTotal}</b></div>
          <div><span>Days left</span><b>${Math.max(0, m.daysLeft)}</b></div>
          <div><span>Expires</span><b>${dShort(m.expires)}</b></div>
        </div>
      </div>
      <div class="mem-state ${m.state === 'active' ? '' : 'bad'}"><i></i>${m.state === 'active' ? `Active · ${usedToday} of ${passRules.perDay} pass meals used today` : m.state[0].toUpperCase() + m.state.slice(1)}</div>
      ${why ? `<p class="mem-why">${why}</p>` : ''}
      <button class="btn primary block-w" id="mUse" data-sfx="open" ${can ? '' : 'disabled'}><svg><use href="#i-menu"/></svg>Use a pass meal</button>
      <p class="fine-note">Each pass meal covers one dish with up to ${passRules.proteinCap} g of protein. Add-ons, extra protein and drinks are paid right away.</p>
      ${hist.length ? `<p class="o-label">Your pass meals · by date</p><div class="mem-hist">${hist.slice(0, 12).map(x => `
        <div class="mh ${x.undone ? 'undone' : ''}"><span class="n">${pad(x.n)}</span><div><b>${esc(x.dish)}</b><small>${tShort(x.t)} · meal ${x.no} of ${x.of}${x.undone ? ' · cancelled' : ''}</small>${x.extrasAmt ? `<small class="mh-x">+ ${(x.extras || []).join(', ')} · ₹${x.extrasAmt} <em class="${x.extrasStatus === 'due' ? 'due' : 'ok'}">${x.extrasStatus === 'due' ? 'DUE' : x.extrasStatus === 'upi-claimed' ? 'paid by UPI' : 'paid'}</em></small>` : ''}</div></div>`).join('')}</div>` : ''}`;
    requestAnimationFrame(() => setTimeout(() => { const fg = $('.trk-ring .fg', el); if (fg) fg.style.strokeDashoffset = off; }, 80));
    $('#mOut').onclick = async () => { try { await api('logout', {}); } catch (e) {} mem.token = false; mem.data = null; store.set('hh-min', false); renderTracker(); toast('Logged out'); };
    $('#mUse').onclick = () => openPassPick();
  }

  function openPassPick() {
    const m = mem.data.member; mem.pick = null; mem.extras = {};
    const ok = meals.filter(x => passEligible(m.plan, x));
    const body = $('#memberBody');
    body.innerHTML = `
      <div class="tray-head mem-sh"><h2 id="memberTitle">Use a pass meal</h2><button class="x" data-close aria-label="Close"><svg><use href="#i-close"/></svg></button></div>
      <p class="lede small">${planLabel(m.plan)} · <b>${m.left} left</b>. Pick one dish — up to ${passRules.proteinCap} g of protein is covered.</p>
      <div class="search mini"><svg><use href="#i-search"/></svg><input id="mSearch" placeholder="Search or type the dish number" autocomplete="off"></div>
      <div class="mp-list" id="mpList">${ok.map(x => `
        <button class="mp" data-mp="${x.n}" data-sfx="select"><img src="${x.img}" alt="" loading="lazy"><span class="n">${pad(x.n)}</span>
          <div><b>${x.dish}</b><small>${x.pg} g protein · ${x.kcal} kcal</small></div><span class="tick"><svg><use href="#i-check"/></svg></span></button>`).join('')}</div>
      <div id="mpRest"></div>`;
    openSheet($('#memberSheet'));
    $('#mSearch').oninput = e => {
      const q = e.target.value.trim().toLowerCase().replace(/^#|^no\.?\s*/, '');
      $$('.mp', body).forEach(b => { const x = meals.find(y => y.n === +b.dataset.mp); b.hidden = !!q && !(/^\d+$/.test(q) ? String(x.n) === String(+q) : x.dish.toLowerCase().includes(q)); });
    };
    body.onclick = e => {
      if (e.target.closest('[data-close]')) return closeSheet();
      const b = e.target.closest('[data-mp]');
      if (b) { mem.pick = +b.dataset.mp; $$('.mp', body).forEach(x => x.classList.toggle('on', x === b)); renderPassRest(); setTimeout(() => $('#mpRest').scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); return; }
      const st = e.target.closest('[data-exq]');
      if (st) {
        const id = st.dataset.exq, d = +st.dataset.d, q = Math.max(0, Math.min(6, (mem.extras[id] || 0) + d));
        if (q) mem.extras[id] = q; else delete mem.extras[id];
        const row = st.closest('.xq'); row.classList.toggle('on', !!q); $('.xq-n', row).textContent = q;
        SFX.play(d > 0 ? 'tick' : 'remove'); renderPassTotal(); return;
      }
      if (e.target.closest('#mPaidUpi')) return claimExtras(e.target.closest('#mPaidUpi'));
      if (e.target.closest('#mPayLater')) { passDone(mem.last); return; }
      { const sq = e.target.closest('[data-save-cafe-qr]'); if (sq) { saveCafeQr(+sq.dataset.amt || 0); return; } }
      if (e.target.closest('[data-upi-app]')) { try { navigator.clipboard && navigator.clipboard.writeText(String(mem.last.meal.extrasAmt)).catch(() => {}); } catch (er) {} toast('In the app: Scan → gallery → pick the QR → type ₹' + mem.last.meal.extrasAmt); return; }
      if (e.target.closest('#mConfirm')) confirmPass(e.target.closest('#mConfirm'));
    };
  }
  const extraOpts = () => [...addons.map(a => ({ id: a.id, name: a.name.replace(/^Single /, ''), sub: (/g$/.test(a.qty) ? '+' : '') + a.qty, price: a.price, img: a.img, veg: a.veg, kind: 'add' })),
    ...meals.filter(x => x.cat === 'drinks').map(x => ({ id: String(x.n), name: x.dish, sub: 'Drink / bite', price: x.price, img: x.img, veg: true, kind: 'drink' }))];
  const extrasAmt = () => Object.entries(mem.extras).reduce((s, [id, q]) => s + ((extraOpts().find(o => o.id === id) || {}).price || 0) * q, 0);
  const extrasList = () => Object.entries(mem.extras).map(([id, qty]) => ({ id, qty }));
  // the add-on that matches the dish's own protein, shown first ("More chicken")
  const proteinAddon = x => ({ chicken: 'A1', paneer: 'A2', tofu: 'A3', soya: 'A4', egg: 'A5' })[x.cat] || (/chicken/i.test(x.dish) ? 'A1' : /paneer/i.test(x.dish) ? 'A2' : /soya/i.test(x.dish) ? 'A4' : '');
  function renderPassRest() {
    const x = meals.find(y => y.n === mem.pick), m = mem.data.member;
    const opts = extraOpts().filter(o => m.plan === 'nonveg' || o.veg);
    $('#mpRest').innerHTML = `
      <div class="mp-chosen"><img src="${x.img}" alt=""><div><small>Pass meal ${m.mealsUsed + 1} of ${m.mealsTotal}</small><b>No. ${pad(x.n)} · ${x.dish}</b><span class="cov"><svg><use href="#i-check"/></svg>Covered by your pass</span></div></div>
      <p class="o-label">Want it bigger? <span class="opt">extra is paid right away</span></p>
      <p class="mp-cap">Your pass covers this plate as listed (up to ${passRules.proteinCap} g protein). Add more below — e.g. tap + twice on Rice for 200 g extra.</p>
      <div class="xqs">${(() => { const pa = proteinAddon(x); const sorted = [...opts].sort((a, b) => (b.id === pa) - (a.id === pa) || (b.id === 'A7') - (a.id === 'A7') || (a.kind === 'drink') - (b.kind === 'drink')); return sorted.map(o => `
        <div class="xq ${mem.extras[o.id] ? 'on' : ''} ${o.id === pa ? 'hl' : ''}"><img src="${o.img}" alt=""><div><b>${o.id === pa ? 'More ' + o.name.toLowerCase() : o.name}</b><small>${o.sub} · ${inr(o.price)} each</small></div>
          <span class="xq-s"><button data-exq="${o.id}" data-d="-1" aria-label="Less ${o.name}" data-sfx="none">−</button><b class="xq-n">${mem.extras[o.id] || 0}</b><button data-exq="${o.id}" data-d="1" aria-label="More ${o.name}" data-sfx="none">+</button></span></div>`).join(''); })()}</div>
      <label class="o-label" for="mBranch">Branch</label>
      <select class="o-input" id="mBranch">${branches.map(b => `<option ${b.label === mem.branch ? 'selected' : ''}>${b.label}</option>`).join('')}</select>
      <div class="mp-total" id="mpTotal"></div>`;
    $('#mBranch').onchange = e => { mem.branch = e.target.value; };
    renderPassTotal();
  }
  function renderPassTotal() {
    const amt = extrasAmt(), gw = mem.data.gateway;
    $('#mpTotal').innerHTML = `
      <div class="totals-row"><span>Pass meal</span><strong>₹0</strong></div>
      <div class="totals-row"><span>Extras</span><strong>${inr(amt)}</strong></div>
      <button class="btn ${amt ? 'terra' : 'primary'} block-w" id="mConfirm" data-sfx="none">${amt ? `<svg><use href="#i-bolt"/></svg>Confirm &amp; pay ${inr(amt)} now` : '<svg><use href="#i-check"/></svg>Confirm pass meal'}</button>
      <p class="note">${amt ? (gw ? 'Pay with any UPI app — just enter your PIN. Your pass meal is used only after the payment goes through.' : `Next you pay ${inr(amt)} to the cafe by UPI (GPay, PhonePe, Paytm or the QR). Your next pass meal stays locked until the extras are paid.`) : 'Your meal count updates the moment you confirm. Then send the order to the kitchen on WhatsApp.'}</p>`;
  }
  async function confirmPass(btn) {
    if (mem.busy || !mem.pick) return;
    mem.busy = true; const html = btn.innerHTML; btn.disabled = true; btn.textContent = 'Confirming…';
    const req = { n: mem.pick, extras: extrasList(), branch: mem.branch, ref: payRef() };
    const done = () => { mem.busy = false; if (btn.isConnected) { btn.disabled = false; btn.innerHTML = html; } };
    try {
      const amt = extrasAmt();
      if (amt && mem.data.gateway) {
        const o = await api('extras-order', req);
        await loadRzp();
        const m = mem.data.member;
        new window.Razorpay({
          key: o.key, order_id: o.orderId, amount: o.amount, currency: 'INR', name: 'The Healthy Hub Cafe', description: 'Pass meal extras',
          image: location.origin + '/assets/brand/icon-192.png', prefill: { name: m.name, contact: '+91' + m.phone }, theme: { color: '#1D4A2D' },
          handler: async resp => {
            try { const r = await api('redeem', { ...req, payment: { orderId: resp.razorpay_order_id, paymentId: resp.razorpay_payment_id, signature: resp.razorpay_signature } }); passDone(r); }
            catch (er) { toast(er.message, false); done(); }
          },
          modal: { ondismiss: () => { toast('Payment cancelled — your pass meal was not used', false); done(); } },
        }).open();
        return;
      }
      const r = await api('redeem', req);
      if (r.meal.extrasStatus === 'due') return showExtrasPay(r);
      passDone(r);
    } catch (er) { toast(er.message, false); SFX.play('remove'); done(); }
  }
  // Extras without the online gateway: pay the cafe's UPI right now, then tap "I've paid"
  function showExtrasPay(r) {
    mem.busy = false; mem.last = r;
    const amt = r.meal.extrasAmt;
    $('#memberBody').innerHTML = `
      <div class="tray-head mem-sh"><h2 id="memberTitle">Pay ${inr(amt)} for extras</h2></div>
      <p class="lede small">Pass meal ${r.meal.no} of ${r.meal.of} is saved. Pay the extras now: <b>${r.meal.extras.map(e => e.name).join(', ')}</b>.</p>
      <div class="mx-pay">
        <div class="mx-amt">${inr(amt)}</div>
        <p class="mx-to">to <b>${contact.upiName}</b> · ${contact.upiId}</p>
        <ol class="pay-steps mx-steps">
          <li><button class="btn primary block-w" data-save-cafe-qr data-amt="${amt}" data-sfx="none"><svg><use href="#i-down"/></svg>Save ${inr(amt)} QR to phone</button></li>
          <li><span class="ps-t">Open your UPI app → <b>Scan</b> → <b>gallery</b> → pick the QR</span>${upiApps().length ? `<div class="upi-apps">${appButtons()}</div>` : ''}</li>
          <li><span class="ps-t">Check <b>${inr(amt)}</b> is filled in → UPI PIN</span></li>
        </ol>
        <p class="mx-or">or scan with another phone</p>
        <div class="mx-qr">${qrSvg(amountQr(amt))}</div>
      </div>
      <button class="btn primary block-w" id="mPaidUpi" data-sfx="none"><svg><use href="#i-check"/></svg>I've paid ${inr(amt)}</button>
      <button class="mem-later" id="mPayLater">I'll pay at the counter</button>
      <p class="note">Type ${inr(amt)} in your UPI app (it's copied for you). The kitchen matches it in Paytm. Unpaid extras lock your next pass meal.</p>`;
    $('#memberBody').closest('.sheet-scroll').scrollTop = 0;
    SFX.play('open');
  }
  async function claimExtras(btn) {
    btn.disabled = true; btn.textContent = 'Saving…';
    try { const r = await api('extras-claim', { id: mem.last.meal.id }); mem.last.meal = r.meal; passDone(mem.last); }
    catch (er) { toast(er.message, false); btn.disabled = false; btn.innerHTML = '<svg><use href="#i-check"/></svg>I\'ve paid'; }
  }
  function passDone(r) {
    mem.busy = false;
    const row = r.meal, m = r.member;
    const ex = row.extras || [];
    const msg = [
      `*PASS MEAL* \u2705 verified by app`,
      `Member: *${m.name}* (${m.phone})`,
      `${planLabel(m.plan)} \u00b7 meal *${row.no} of ${row.of}* \u00b7 ${m.left} left`,
      ``,
      `*No. ${pad(row.n)} \u00b7 ${row.dish}*`,
      ...(ex.length ? [`Extras: ${ex.map(e => `${e.name} (${inr(e.price)})`).join(', ')}`,
        row.extrasStatus === 'paid-online' ? `Extras: *PAID ${inr(row.extrasAmt)} online* \u2705 ${row.payId}`
          : row.extrasStatus === 'upi-claimed' ? `Extras: *PAID ${inr(row.extrasAmt)} by UPI* \u2014 _match it in Paytm before serving_`
          : `Extras: *NOT PAID \u2014 collect ${inr(row.extrasAmt)} before serving*`] : []),
      `Branch: ${row.branch}`,
      `Pass ID: ${row.id}`,
    ].join('\n');
    const url = waUrl(msg);
    $('#memberBody').innerHTML = `
      <div class="tray-head mem-sh"><h2 id="memberTitle">Pass meal confirmed</h2><button class="x" data-close aria-label="Close"><svg><use href="#i-close"/></svg></button></div>
      <div class="paid mem-done"><div class="gw-tick"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24"/><path d="m15 27 7 7 15-16"/></svg></div>
        <h3>Meal ${row.no} of ${row.of}</h3><p><b>No. ${pad(row.n)} · ${row.dish}</b><br>${m.left} meals left on your pass</p>
        ${row.extrasAmt ? `<p class="mem-x ${row.extrasStatus === 'due' ? 'due' : ''}">Extras ${inr(row.extrasAmt)} · ${row.extrasStatus === 'due' ? 'pay at the counter' : 'paid'}</p>` : ''}
        <p class="mem-dated">Added to your pass on ${new Date(row.t).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</p>
        <a class="btn wa block-w" id="mSend" href="${url}" target="_blank" rel="noopener" data-sfx="none"><svg><use href="#i-wa"/></svg>Send to kitchen</a>
        <p class="note">WhatsApp opens with your pass meal ready — just tap Send.</p></div>`;
    SFX.play('reveal');
    mem.data = null; renderTracker();
    setTimeout(() => { if ($('#mSend') && $('#memberSheet').classList.contains('on')) location.href = url; }, 1800);
  }

  /* ---------- info ---------- */
  const pIcons = ['i-leaf', 'i-bolt', 'i-chef', 'i-check'];
  $('#promise').innerHTML = promise.map(([b, s], i) => `<div><span class="pi"><svg><use href="#${pIcons[i]}"/></svg></span><b>${b}</b><small>${s}</small></div>`).join('');
  $('#branches').innerHTML = branches.map(b => `
    <a class="branch" target="_blank" rel="noopener" href="https://www.google.com/maps/search/${encodeURIComponent(b.gym + ' ' + b.area + ' Pune')}">
      <span class="bn">${b.n}</span><div><b>${b.name} <em class="b-gym">(${b.gym})</em></b><small>${b.area}</small></div><svg><use href="#i-pin"/></svg></a>`).join('');
  $('#waLink').href = waUrl('Hi Healthy Hub Cafe!');
  $('#waLink2').href = `https://wa.me/${contact.whatsapp2}?text=${encodeURIComponent('Hi Healthy Hub Cafe!')}`;
  $('#waCustom').href = waUrl('Hi Healthy Hub Cafe! I\'d like a customised meal plan. My goal: ');
  $('#waDelivery').href = waUrl('Hi Healthy Hub Cafe! I\'d like to order for home delivery.');
  $('#igLink').href = `https://www.instagram.com/${contact.instagram}/`;

  addEventListener('hashchange', () => { const v = location.hash.slice(1); if (['menu','goals','pass','info'].includes(v)) go(v, false); });

  /* ---------- boot ---------- */
  renderMenu();
  observe(document);
  const initial = (location.hash || '').slice(1);
  requestAnimationFrame(() => {
    moveTabPill(false); positionChipPill();
    if (['goals', 'pass', 'info'].includes(initial)) go(initial, false);
  });
  document.fonts && document.fonts.ready.then(() => { moveTabPill(false); positionChipPill(); positionSeg(); });

  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
