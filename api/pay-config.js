const { KEY_ID, enabled, send } = require('./_lib');
// Tells the app whether online payment is switched on. Only the public key id is shared.
module.exports = (req, res) => send(res, 200, enabled()
  ? { enabled: true, key: KEY_ID, mode: KEY_ID.startsWith('rzp_live') ? 'live' : 'test' }
  : { enabled: false });
