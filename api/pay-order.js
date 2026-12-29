const { KEY_ID, enabled, priceOf, rzp, clean } = require('./_lib');
const { wrap, send, human } = require('./_guard');
// Creates a Razorpay order for the tray. The amount is calculated here from the menu, never taken from the browser.
module.exports = wrap(async (req, res) => {
  if (!enabled()) return send(res, 503, { error: 'Online payment is not set up yet' });
  const b = req.body || {};
  // Not passing Turnstile only lowers the limit (a real customer is never blocked from paying)
  if (!(await human(req, b.human, 'pay')) && req.limit('unverified', 3, 10 * 60e3)) return send(res, 429, { error: 'Too many tries from this device. Please pay at the counter.' });
  const { total, summary } = priceOf(b.lines);
  if (total < 1 || total > 20000) return send(res, 400, { error: 'Check your tray and try again' });
  const ref = String(b.ref || '').replace(/[^\w-]/g, '').slice(0, 20) || 'HH';
  try {
    const order = await rzp('POST', '/orders', {
      amount: total * 100, currency: 'INR', receipt: ref,
      notes: { kind: 'tray', name: clean(b.name, 40), ref, items: summary, branch: clean(b.branch, 60), total: String(total) },
    });
    send(res, 200, { orderId: order.id, amount: order.amount, key: KEY_ID, total });
  } catch (e) { send(res, 502, { error: 'Payment service is busy. Please try again.' }); }
}, { name: 'pay-order', methods: ['POST'], rate: [15, 60e3] });
