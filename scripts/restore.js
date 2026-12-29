// Restore a backup into the live store (or a local file for testing).
//   BLOB_READ_WRITE_TOKEN=... node scripts/restore.js healthy-hub-backup-2027-01-05.json
//   HH_LOCAL_DB=/tmp/test.json node scripts/restore.js backup.json
const fs = require('fs');
const db = require('../api/_db');
(async () => {
  const f = process.argv[2];
  if (!f) { console.error('Usage: node scripts/restore.js <backup.json>'); process.exit(1); }
  const snap = JSON.parse(fs.readFileSync(f, 'utf8'));
  await db.restore(snap);
  console.log('Restored', Object.keys(snap.main.members).length, 'members,', snap.main.meals.length, 'pass meals from', snap.at);
})().catch(e => { console.error(e.message); process.exit(1); });
