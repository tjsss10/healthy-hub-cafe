// Sign-in for member and owner accounts.
//   Sessions: a random 256-bit token lives only in an HttpOnly __Host- cookie. The server stores
//   just its SHA-256 hash with an expiry (d.sessions), so a leaked data file logs nobody in and
//   any session can be ended at once (log out, PIN reset, member removed).
//   Member PINs: scrypt with a random salt per member and a secret pepper (HMAC key from the
//   server's environment), so a leaked data file is not enough to crack them.
//   Owner: password (OWNER_PASSWORD env) + authenticator app code (TOTP, RFC 6238) + recovery codes.
const crypto = require('crypto');

const SECRET = process.env.SESSION_SECRET || process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID || process.env.OWNER_PASSWORD || '';
const hk = label => crypto.createHmac('sha256', 'hh-keys:' + SECRET).update(label).digest();
const KEY_TICKET = hk('ticket-v1'), KEY_PEPPER = hk('pin-pepper-v1'), KEY_ENC = hk('enc-v1'), KEY_FEED = crypto.createHash('sha256').update('hh-session:' + SECRET).digest();
const hasSecret = () => !!SECRET;
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const eq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

/* ---------- server-side sessions ---------- */
const COOKIE = { m: '__Host-hh_m', o: '__Host-hh_o' };
const LIFE = { m: 30 * 864e5, o: 7 * 864e5 };
function pruneSessions(d) {
  d.sessions = d.sessions || {};
  const now = Date.now();
  for (const [h, s] of Object.entries(d.sessions)) if (!s || s.exp <= now) delete d.sessions[h];
}
// Call inside db.update: stores the hash, returns the raw token for the cookie
function newSession(d, r, id, meta = {}) {
  pruneSessions(d);
  const mine = Object.entries(d.sessions).filter(([, s]) => s.r === r && s.id === id).sort((a, b) => a[1].created - b[1].created);
  while (mine.length >= 8) delete d.sessions[mine.shift()[0]]; // at most 8 devices per account
  const token = crypto.randomBytes(32).toString('base64url');
  d.sessions[sha(token)] = { r, id, created: Date.now(), exp: Date.now() + LIFE[r], ...meta };
  return token;
}
function endSessions(d, r, id) { pruneSessions(d); for (const [h, s] of Object.entries(d.sessions)) if (s.r === r && s.id === id) delete d.sessions[h]; }
function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) { const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim(); }
  return out;
}
const tokenOf = (req, r) => { const t = cookies(req)[COOKIE[r]] || ''; return /^[\w-]{43}$/.test(t) ? t : ''; };
function sessionOf(req, d, r) {
  const t = tokenOf(req, r); if (!t) return null;
  const s = (d.sessions || {})[sha(t)];
  return s && s.r === r && s.exp > Date.now() ? { ...s, hash: sha(t) } : null;
}
const setCookie = (res, r, token) => res.setHeader('Set-Cookie', `${COOKIE[r]}=${token}; Path=/; Max-Age=${LIFE[r] / 1000}; HttpOnly; Secure; SameSite=Strict`);
const clearCookie = (res, r) => res.setHeader('Set-Cookie', `${COOKIE[r]}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`);
const logoutHash = (req, r) => { const t = tokenOf(req, r); return t ? sha(t) : ''; };

/* ---------- short signed tickets (owner: between password and code steps, 10 minutes) ---------- */
function ticket(payload, mins = 10) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + mins * 60e3, n: crypto.randomBytes(6).toString('hex') })).toString('base64url');
  return body + '.' + crypto.createHmac('sha256', KEY_TICKET).update(body).digest('base64url');
}
function readTicket(t) {
  const [body, mac] = String(t || '').split('.');
  if (!body || !mac || !SECRET || !eq(crypto.createHmac('sha256', KEY_TICKET).update(body).digest('base64url'), mac)) return null;
  try { const p = JSON.parse(Buffer.from(body, 'base64url').toString()); return p.exp > Date.now() ? p : null; } catch (e) { return null; }
}

/* ---------- member PINs ---------- */
const pinKey = pin => crypto.createHmac('sha256', KEY_PEPPER).update(String(pin)).digest();
function hashPin(pin, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(pinKey(pin), salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString('hex'), v: 2 };
}
function pinOk(pin, m) {
  if (!m || !m.pinHash || !m.pinSalt) return false;
  const h = m.pinV === 2 ? crypto.scryptSync(pinKey(pin), m.pinSalt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }) : crypto.scryptSync(String(pin), m.pinSalt, 32); // v1 = before pepper
  const want = Buffer.from(m.pinHash, 'hex');
  return h.length === want.length && crypto.timingSafeEqual(h, want);
}
const newPin = () => String(crypto.randomInt(1000, 10000));

/* ---------- owner password ---------- */
// Once the owner changes the password in the dashboard, d.ownerPw (a peppered scrypt hash) is used and
// OWNER_PASSWORD in Vercel is only the first password.
function ownerPassHash(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(pinKey('owner:' + pw), salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString('hex'), t: Date.now() };
}
function ownerPasswordOk(pw, d) {
  if (!pw || typeof pw !== 'string' || pw.length > 200) return false;
  const st = d && d.ownerPw;
  if (st && st.hash && st.salt) {
    const h = crypto.scryptSync(pinKey('owner:' + pw), st.salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }), want = Buffer.from(st.hash, 'hex');
    return h.length === want.length && crypto.timingSafeEqual(h, want);
  }
  const want = process.env.OWNER_PASSWORD || '';
  if (!want) return false;
  return crypto.timingSafeEqual(crypto.createHash('sha256').update(pw).digest(), crypto.createHash('sha256').update(want).digest());
}
const ownerConfigured = () => !!process.env.OWNER_PASSWORD;

/* ---------- encryption for the stored authenticator secret (AES-256-GCM) ---------- */
function seal(text) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', KEY_ENC, iv);
  const enc = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map(b => b.toString('base64url')).join('.');
}
function open(box) {
  try { const [iv, tag, enc] = String(box).split('.').map(s => Buffer.from(s, 'base64url')); const d = crypto.createDecipheriv('aes-256-gcm', KEY_ENC, iv); d.setAuthTag(tag); return Buffer.concat([d.update(enc), d.final()]).toString('utf8'); } catch (e) { return null; }
}

/* ---------- TOTP (authenticator apps: Google Authenticator, Microsoft Authenticator, 1Password…) ---------- */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function b32enc(buf) { let bits = '', out = ''; for (const b of buf) bits += b.toString(2).padStart(8, '0'); for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)]; return out; }
function b32dec(s) { let bits = ''; for (const ch of String(s).replace(/=+$/, '').toUpperCase()) { const v = B32.indexOf(ch); if (v < 0) continue; bits += v.toString(2).padStart(5, '0'); } const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); }
function hotp(secret, counter) {
  const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', b32dec(secret)).update(buf).digest(), o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
// Returns the time step that matched (so it can't be used twice), or -1
function totpCheck(secret, code, lastStep = 0, now = Date.now()) {
  if (!/^\d{6}$/.test(String(code || ''))) return -1;
  const step = Math.floor(now / 30e3);
  for (const s of [step, step - 1, step + 1]) if (s > lastStep && eq(hotp(secret, s), code)) return s;
  return -1;
}
const newTotpSecret = () => b32enc(crypto.randomBytes(20));
const recoveryCodes = () => Array.from({ length: 6 }, () => crypto.randomBytes(5).toString('hex').toUpperCase().replace(/(.{5})/, '$1-'));
const codeHash = c => crypto.createHmac('sha256', KEY_PEPPER).update(String(c).toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');

/* ---------- read-only key for the live Excel link (rotatable) ---------- */
const feedKey = (v = 1) => crypto.createHmac('sha256', KEY_FEED).update(v === 1 ? 'excel-feed-v1' : 'excel-feed-v' + v).digest('base64url').slice(0, 24);
const feedOk = (k, v = 1) => !!SECRET && typeof k === 'string' && eq(k, feedKey(v));

module.exports = { tokenOf, hasSecret, sha, eq, newSession, endSessions, sessionOf, setCookie, clearCookie, logoutHash, pruneSessions, COOKIE,
  ticket, readTicket, hashPin, pinOk, newPin, ownerPasswordOk, ownerPassHash, ownerConfigured, seal, open, hotp, totpCheck, newTotpSecret, recoveryCodes, codeHash, feedKey, feedOk };
