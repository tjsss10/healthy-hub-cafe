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
  if (PATH === MAIN) { d.members = d.members || {}; d.meals = d.meals || []; d.renewals = d.renewals || []; d.audit = d.audit || []; }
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

module.exports = { load, update, configured, ordersPath };
