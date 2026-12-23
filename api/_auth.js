// Sign-in helpers for member and owner accounts.
// Sessions are signed tokens (HMAC-SHA256). The signing key comes from server-side
// environment variables only, never from the browser.
const crypto = require('crypto');

const SECRET = process.env.SESSION_SECRET || process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID || process.env.OWNER_PASSWORD || '';
const key = crypto.createHash('sha256').update('hh-session:' + SECRET).digest();

const b64 = s => Buffer.from(s).toString('base64url');
function sign(payload, days) {
  const body = b64(JSON.stringify({ ...payload, exp: Date.now() + days * 864e5 }));
  const mac = crypto.createHmac('sha256', key).update(body).digest('base64url');
  return body + '.' + mac;
}
function verify(token) {
  if (!SECRET || !token) return null;
  const [body, mac] = String(token).split('.');
  if (!body || !mac) return null;
  const want = crypto.createHmac('sha256', key).update(body).digest('base64url');
  if (want.length !== mac.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(mac))) return null;
  try { const p = JSON.parse(Buffer.from(body, 'base64url').toString()); return p.exp > Date.now() ? p : null; } catch (e) { return null; }
}
const bearer = req => verify(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));

// 4-digit member PINs are stored as salted scrypt hashes
function hashPin(pin, salt = crypto.randomBytes(12).toString('hex')) {
  return { salt, hash: crypto.scryptSync(String(pin), salt, 32).toString('hex') };
}
function pinOk(pin, m) {
  if (!m || !m.pinHash) return false;
  const h = crypto.scryptSync(String(pin), m.pinSalt, 32);
  const want = Buffer.from(m.pinHash, 'hex');
  return h.length === want.length && crypto.timingSafeEqual(h, want);
}
const newPin = () => String(crypto.randomInt(1000, 10000));

function ownerPasswordOk(pw) {
  const want = process.env.OWNER_PASSWORD || '';
  if (!want || !pw) return false;
  const a = crypto.createHash('sha256').update(String(pw)).digest(), b = crypto.createHash('sha256').update(want).digest();
  return crypto.timingSafeEqual(a, b);
}
const ownerConfigured = () => !!process.env.OWNER_PASSWORD;

// Read-only key for the live Excel link (so Excel can refresh without signing in)
const feedKey = () => crypto.createHmac('sha256', key).update('excel-feed-v1').digest('base64url').slice(0, 24);
function feedOk(k) { const want = feedKey(); return !!SECRET && typeof k === 'string' && k.length === want.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(want)); }

module.exports = { sign, verify, bearer, hashPin, pinOk, newPin, ownerPasswordOk, ownerConfigured, feedKey, feedOk, hasSecret: () => !!SECRET };
