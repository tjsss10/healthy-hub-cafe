// Tiny JSON database for members, pass meals and renewals.
// Production: one private file in the cafe's Vercel Blob store (db/cafe.json).
// Every write is a compare-and-swap on the file's ETag, so two writes at the same
// moment can't overwrite each other: the loser re-reads and tries again.
// Tests: set HH_LOCAL_DB to a file path to use a local file instead.
const fs = require('fs');
const crypto = require('crypto');

const PATH = 'db/cafe.json';
const LOCAL = process.env.HH_LOCAL_DB || '';
const TOKEN = process.env.BLOB_READ_WRITE_TOKEN || '';
const configured = () => !!(LOCAL || TOKEN || process.env.BLOB_STORE_ID);

const empty = () => ({ v: 1, members: {}, meals: [], renewals: [], audit: [] });

let cache = null; // { data, etag, at }

async function readRaw() {
  if (LOCAL) {
    if (!fs.existsSync(LOCAL)) return { data: empty(), etag: null };
    const txt = fs.readFileSync(LOCAL, 'utf8');
    return { data: JSON.parse(txt), etag: crypto.createHash('md5').update(txt).digest('hex') };
  }
  const { get } = require('@vercel/blob');
  const r = await get(PATH, { access: 'private', useCache: false });
  if (!r || r.statusCode !== 200) return { data: empty(), etag: null };
  const txt = await new Response(r.stream).text();
  return { data: JSON.parse(txt || '{}'), etag: r.blob.etag };
}

async function writeRaw(data, etag) {
  const txt = JSON.stringify(data);
  if (LOCAL) {
    const cur = fs.existsSync(LOCAL) ? crypto.createHash('md5').update(fs.readFileSync(LOCAL, 'utf8')).digest('hex') : null;
    if (cur !== etag) { const e = new Error('conflict'); e.conflict = true; throw e; }
    fs.writeFileSync(LOCAL, txt);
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

function normalise(d) {
  d = d && typeof d === 'object' ? d : empty();
  d.members = d.members || {}; d.meals = d.meals || []; d.renewals = d.renewals || []; d.audit = d.audit || [];
  return d;
}

// Read (short in-memory cache for read-only screens)
async function load({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cache.at < 8000) return cache.data;
  const { data, etag } = await readRaw();
  cache = { data: normalise(data), etag, at: Date.now() };
  return cache.data;
}

// Read-modify-write. fn(data) changes data in place and returns a result,
// or throws an Error with .status to refuse (nothing is written then).
async function update(fn) {
  for (let i = 0; i < 6; i++) {
    const { data, etag } = await readRaw();
    const d = normalise(data);
    const result = await fn(d);
    try {
      const newTag = await writeRaw(d, etag);
      cache = { data: d, etag: newTag, at: Date.now() };
      return result;
    } catch (e) {
      if (!e.conflict) throw e;
      await new Promise(r => setTimeout(r, 120 + Math.random() * 300));
    }
  }
  const e = new Error('The cafe system is busy. Please try again.'); e.status = 503; throw e;
}

module.exports = { load, update, configured };
