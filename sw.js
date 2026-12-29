/* Offline support: pages are network-first, assets are cache-first. */
const V = 'hh-v-alerts1';
const CORE = ['/', '/index.html', '/css/styles.css', '/css/fonts.css', '/js/boot.js', '/js/data.js', '/js/sound.js', '/js/vendor/qrcode.js', '/js/app.js', '/assets/brand/logo.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(CORE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin || new URL(r.url).pathname.startsWith('/api/')) return;
  const isPage = r.mode === 'navigate' || /\.(html|js|css)$/.test(new URL(r.url).pathname);
  if (isPage) {
    e.respondWith(fetch(r).then(res => { const c = res.clone(); caches.open(V).then(x => x.put(r, c)); return res; }).catch(() => caches.match(r).then(m => m || caches.match('/index.html'))));
  } else {
    e.respondWith(caches.match(r).then(m => m || fetch(r).then(res => { const c = res.clone(); caches.open(V).then(x => x.put(r, c)); return res; })));
  }
});

/* Order alerts for the owner (Web Push). Rings and vibrates even when the app is closed. */
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (er) { d = { title: 'New order', body: e.data ? e.data.text() : '' }; }
  const url = typeof d.url === 'string' && d.url.startsWith('/') ? d.url : '/owner#orders';
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title || 'New order · Healthy Hub', {
      body: d.body || 'Open the dashboard to see it.', icon: '/assets/brand/owner-192.png', badge: '/assets/brand/badge-96.png',
      tag: d.tag || 'order', renotify: true, requireInteraction: d.tag !== 'test', vibrate: [300, 120, 300, 120, 600],
      timestamp: d.t || Date.now(), data: { url },
    }),
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => cs.forEach(c => c.postMessage({ hh: 'order', tag: d.tag }))),
  ]));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/owner#orders', location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    const w = cs.find(c => new URL(c.url).pathname.startsWith('/owner'));
    if (w) { w.postMessage({ hh: 'open-orders' }); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});
