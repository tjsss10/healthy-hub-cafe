// Tiny JSON database for members, pass meals and renewals.
// Production: one private file in the cafe's Vercel Blob store (db/cafe.json).
// Every write is a compare-and-swap on the file's ETag, so two writes at the same
// moment can't overwrite each other: the loser re-reads and tries again.
// Tests: set HH_LOCAL_DB to a file path to use a local file instead.
const fs = require('fs');
const crypto = require('crypto');

const MAIN = 'db/cafe.json';
const LOCAL = process.env.HH_LOCAL_DB || '';
// Local test files sit next to HH_LOCAL_DB: cafe.json -> cafe.orders-2026-12.json
const localPath = p => p === MAIN ? LOCAL : LOCAL.replace(/\.json$/, '') + '.' + p.split('/').pop();
const TOKEN = process.env.BLOB_READ_WRITE_TOKEN || '';
const configured = () => !!(LOCAL || TOKEN || process.env.BLOB_STORE_ID);

const emptyMain = () => ({ v: 1, members: {}, meals: [], renewals: [], audit: [] });
const emptyOrders = () => ({ v: 1, orders: [] });
const empty = p => p === MAIN ? emptyMain() : emptyOrders();

const caches = {}; // path -> { data, etag, at }

async function readRaw(PATH) {
  if (LOCAL) {
    const f = localPath(PATH);
    if (!fs.existsSync(f)) return { data: empty(PATH), etag: null };
    const txt = fs.readFileSync(f, 'utf8');
    return { data: JSON.parse(txt), etag: crypto.createHash('md5').update(txt).digest('hex') };
  }
  const { get } = require('@vercel/blob');
  const r = await get(PATH, { access: 'private', useCache: false });
  if (!r || r.statusCode !== 200) return { data: empty(PATH), etag: null };
  const txt = await new Response(r.stream).text();
  return { data: JSON.parse(txt || '{}'), etag: r.blob.etag };
}

async function writeRaw(PATH, data, etag) {
  const txt = JSON.stringify(data);
  if (LOCAL) {
    const f = localPath(PATH);
    const cur = fs.existsSync(f) ? crypto.createHash('md5').update(fs.readFileSync(f, 'utf8')).digest('hex') : null;
    if (cur !== etag) { const e = new Error('conflict'); e.conflict = true; throw e; }
    fs.writeFileSync(f, txt);
    return crypto.createHash('md5').update(txt).digest('hex');
  }
  const { put, BlobPreconditionFailedError } = require('@vercel/blob');
  try {
    const r = await put(PATH, txt, {
      access: 'private', contentType: 'application/json', addRandomSuffix: false,
      allowOverwrite: !!etag, ...(etag ? { ifMatch: etag } : {}), cacheControlMaxAge: 60,
    });
    return r.etag;
  } catch (e) {
    if (e instanceof BlobPreconditionFailedError || /precondition|already exists/i.test(String(e && e.message))) e.conflict = true;
    throw e;
  }
}

function normalise(d, PATH) {
  d = d && typeof d === 'object' ? d : empty(PATH);
  if (PATH === MAIN) { d.members = d.members || {}; d.meals = d.meals || []; d.renewals = d.renewals || []; d.audit = d.audit || []; d.sessions = d.sessions || {}; }
  else d.orders = d.orders || [];
  return d;
}

// Read (short in-memory cache for read-only screens)
async function load({ fresh = false, path: PATH = MAIN } = {}) {
  const c = caches[PATH];
  if (!fresh && c && Date.now() - c.at < 8000) return c.data;
  const { data, etag } = await readRaw(PATH);
  caches[PATH] = { data: normalise(data, PATH), etag, at: Date.now() };
  return caches[PATH].data;
}

// Read-modify-write. fn(data) changes data in place and returns a result,
// or throws an Error with .status to refuse (nothing is written then).
async function update(fn, { path: PATH = MAIN } = {}) {
  for (let i = 0; i < 6; i++) {
    const { data, etag } = await readRaw(PATH);
    const d = normalise(data, PATH);
    const result = await fn(d);
    try {
      const newTag = await writeRaw(PATH, d, etag);
      caches[PATH] = { data: d, etag: newTag, at: Date.now() };
      return result;
    } catch (e) {
      if (!e.conflict) throw e;
      await new Promise(r => setTimeout(r, 120 + Math.random() * 300));
    }
  }
  const e = new Error('The cafe system is busy. Please try again.'); e.status = 503; throw e;
}

// Orders are kept one file per month (db/orders-2026-12.json) so files stay small
const ordersPath = ym => `db/orders-${ym}.json`;

// Backups: one private file per day under backups/, kept 35 days. No session hashes or authenticator secret inside.
const strip = d => { const { sessions, ownerMfa, ownerMfaPending, ownerLock, ownerPw, pushSubs, ...rest } = d; return rest; };
async function snapshot(today, prevMonth) {
  const ym = today.slice(0, 7);
  const [main, oNow, oPrev] = await Promise.all([readRaw(MAIN), readRaw(ordersPath(ym)), readRaw(ordersPath(prevMonth))]);
  return { kind: 'healthy-hub-backup', v: 1, at: new Date().toISOString(), main: strip(normalise(main.data, MAIN)), orders: { [prevMonth]: normalise(oPrev.data, 'o'), [ym]: normalise(oNow.data, 'o') } };
}
async function saveBackup(snap, day) {
  const txt = JSON.stringify(snap), path = `backups/${day}.json`;
  if (LOCAL) { fs.writeFileSync(localPath(path), txt); return path; }
  const { put } = require('@vercel/blob');
  await put(path, txt, { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true });
  return path;
}
async function pruneBackups(keepDays = 35) {
  const cutoff = new Date(Date.now() - keepDays * 864e5).toISOString().slice(0, 10);
  if (LOCAL) return 0;
  const { list, del } = require('@vercel/blob');
  const { blobs } = await list({ prefix: 'backups/', limit: 200 });
  const old = blobs.filter(b => (b.pathname.match(/(\d{4}-\d{2}-\d{2})/) || [])[1] < cutoff).map(b => b.url);
  if (old.length) await del(old);
  return old.length;
}
// Restore a backup file: replaces members/meals/renewals and the two months of orders. Sessions and the
// authenticator are kept, so the owner stays logged in.
async function restore(snap) {
  if (!snap || snap.kind !== 'healthy-hub-backup' || !snap.main) throw new Error('Not a Healthy Hub backup file');
  await update(d => { const keep = { sessions: d.sessions, ownerMfa: d.ownerMfa, ownerLock: d.ownerLock, ownerPw: d.ownerPw, pushSubs: d.pushSubs }; for (const k of Object.keys(d)) delete d[k]; Object.assign(d, normalise(snap.main, MAIN), keep); });
  for (const [ym, o] of Object.entries(snap.orders || {})) if (/^\d{4}-\d{2}$/.test(ym)) await update(d => { d.orders = (o && o.orders) || []; }, { path: ordersPath(ym) });
}

module.exports = { load, update, configured, ordersPath, snapshot, saveBackup, pruneBackups, restore, strip };
