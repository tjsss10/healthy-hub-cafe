const { KEY_ID, enabled } = require('./_lib');
const { wrap, send, turnstileOn } = require('./_guard');
// Tells the app whether online payment and the bot check are switched on. Only public keys are shared.
module.exports = wrap((req, res) => send(res, 200, {
  ...(enabled() ? { enabled: true, key: KEY_ID, mode: KEY_ID.startsWith('rzp_live') ? 'live' : 'test' } : { enabled: false }),
  // Turnstile site key is public (it is shown to every visitor); the check is only on once TURNSTILE_SECRET is set.
  turnstile: turnstileOn() ? (process.env.TURNSTILE_SITE_KEY || '0x4AAAAAAHHJ5JBYSRRaF3rw') : null,
}), { name: 'pay-config', methods: ['GET'], rate: [60, 60e3] });
