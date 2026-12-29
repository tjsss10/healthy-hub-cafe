// Nightly backup, run by Vercel Cron (vercel.json "crons"). Saves a private copy of all cafe data
// to backups/YYYY-MM-DD.json and deletes copies older than 35 days.
// Vercel sends "Authorization: Bearer <CRON_SECRET>" when CRON_SECRET is set; without it, a backup
// can still only run once every 20 hours, so calling this URL can't be used to waste storage.
const { wrap, send, log } = require('./_guard');
const db = require('./_db');
const auth = require('./_auth');
const P = require('./_pass');

module.exports = wrap(async (req, res) => {
  if (!db.configured()) return send(res, 503, { error: 'Storage is not connected.' });
  const cs = process.env.CRON_SECRET || '';
  const fromCron = cs && auth.eq(String(req.headers.authorization || ''), 'Bearer ' + cs);
  if (cs && !fromCron) return send(res, 401, { error: 'Cron only' });
  // No CRON_SECRET: only Vercel's scheduler (user agent vercel-cron/...) gets through, so random visitors
  // never even cause a storage read.
  if (!cs && !/^vercel-cron\//.test(String(req.headers['user-agent'] || ''))) return send(res, 401, { error: 'Cron only' });
  const d0 = await db.load({ fresh: true });
  if (!fromCron && d0.lastBackup && Date.now() - Date.parse(d0.lastBackup) < 20 * 3600e3) return send(res, 200, { ok: true, skipped: 'recent' });
  const day = P.today(), prev = P.addDays(day.slice(0, 7) + '-01', -1).slice(0, 7);
  const snap = await db.snapshot(day, prev);
  const path = await db.saveBackup(snap, day);
  const removed = await db.pruneBackups(35);
  await db.update(d => { d.lastBackup = new Date().toISOString(); });
  log('info', 'backup_done', { members: Object.keys(snap.main.members).length, removed });
  send(res, 200, { ok: true, path, removed });
}, { name: 'backup', methods: ['GET'], rate: [6, 60e3] });
