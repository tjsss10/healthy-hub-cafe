const { KEY_ID, enabled, priceOf, rzp, send } = require('./_lib');
// Creates a Razorpay order for the tray. The amount is calculated here, not trusted from the browser.
module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  if (!enabled()) return send(res, 503, { error: 'Online payment is not set up yet' });
  try {
    const b = req.body || {};
    const { total, summary } = priceOf(b.lines);
    if (total < 1 || total > 20000) return send(res, 400, { error: 'Check your tray and try again' });
    const ref = String(b.ref || '').replace(/[^\w-]/g, '').slice(0, 20) || 'HH';
    const order = await rzp('POST', '/orders', {
      amount: total * 100, currency: 'INR', receipt: ref,
      notes: { name: String(b.name || '').slice(0, 40), ref, items: summary, branch: String(b.branch || '').slice(0, 40) },
    });
    send(res, 200, { orderId: order.id, amount: order.amount, key: KEY_ID, total });
  } catch (e) {
    send(res, 502, { error: e.message });
  }
};
