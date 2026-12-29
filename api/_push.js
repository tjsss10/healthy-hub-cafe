// Order alerts on the owner's phone (Web Push): free, instant, with sound, even when the app is closed.
//   The VAPID key pair is derived from the server secret, so there is no extra key to keep in Vercel.
//   Phones that turned alerts on are kept in d.pushSubs (owner only, at most 10). Push addresses are
//   only accepted on the real push services (Google, Apple, Mozilla, Microsoft), so this can never be
//   used to make the server call some other address.
const crypto = require('crypto');
let webpush = null; // loaded only when an alert is sent, so other requests start faster

const SECRET = process.env.SESSION_SECRET || process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID || process.env.OWNER_PASSWORD || '';
let KEYS = null;
function keys() {
  if (KEYS || !SECRET) return KEYS;
  for (let i = 0; i < 5; i++) { // a random 32-byte value is a valid P-256 key almost always; try the next one if not
    try {
      const priv = crypto.createHmac('sha256', 'hh-keys:' + SECRET).update('vapid-v1' + (i ? ':' + i : '')).digest();
      const ec = crypto.createECDH('prime256v1'); ec.setPrivateKey(priv);
      KEYS = { publicKey: ec.getPublicKey().toString('base64url'), privateKey: priv.toString('base64url') };
      return KEYS;
    } catch (e) { /* next */ }
  }
  return null;
}
const publicKey = () => (keys() || {}).publicKey || '';

const HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /^web\.push\.apple\.com$/, /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/];
function validSub(s) {
  if (!s || typeof s !== 'object' || typeof s.endpoint !== 'string' || s.endpoint.length > 800) return null;
  let u; try { u = new URL(s.endpoint); } catch (e) { return null; }
  if (u.protocol !== 'https:' || u.port || !HOSTS.some(h => h.test(u.hostname))) return null;
  const k = s.keys || {};
  if (typeof k.p256dh !== 'string' || typeof k.auth !== 'string' || !/^[\w-]{60,120}$/.test(k.p256dh) || !/^[\w-]{16,40}$/.test(k.auth)) return null;
  return { endpoint: s.endpoint, keys: { p256dh: k.p256dh, auth: k.auth } };
}
const idOf = endpoint => crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 16);

// Send to every phone; returns the ids of phones that are gone (unsubscribed or app removed).
async function send(subs, payload, { timeout = 4000 } = {}) {
  const k = keys(); if (!k) return [];
  const list = Object.entries(subs || {});
  if (!list.length) return [];
  webpush = webpush || require('web-push');
  const body = JSON.stringify(payload).slice(0, 3000);
  const gone = [];
  await Promise.race([
    Promise.all(list.map(([id, s]) => webpush.sendNotification(s.sub, body, {
      vapidDetails: { subject: 'https://healthy-hub-cafe.vercel.app/owner.html', publicKey: k.publicKey, privateKey: k.privateKey },
      TTL: 3 * 3600, urgency: 'high', topic: String(payload.tag || 'order').replace(/[^\w-]/g, '').slice(0, 32) || undefined, timeout,
    }).catch(e => { if (e && (e.statusCode === 404 || e.statusCode === 410)) gone.push(id); }))),
    new Promise(r => setTimeout(r, timeout + 500)),
  ]);
  return gone;
}

module.exports = { publicKey, validSub, idOf, send };
