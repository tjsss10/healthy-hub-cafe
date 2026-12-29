/* Offline support: pages are network-first, assets are cache-first. */
const V = 'hh-v-secure1';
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
