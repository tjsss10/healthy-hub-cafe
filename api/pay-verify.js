const { enabled, rzp, validSignature, send } = require('./_lib');
// Confirms a payment really happened: checks Razorpay's signature, then asks Razorpay for its status.
module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  if (!enabled()) return send(res, 503, { error: 'Online payment is not set up yet' });
  const { orderId, paymentId, signature } = req.body || {};
  if (!orderId || !paymentId || !validSignature(orderId, paymentId, signature)) return send(res, 400, { ok: false, error: 'Payment could not be verified' });
  try {
    const p = await rzp('GET', '/payments/' + encodeURIComponent(paymentId));
    const ok = p.order_id === orderId && (p.status === 'captured' || p.status === 'authorized');
    send(res, ok ? 200 : 400, { ok, amount: Math.round(p.amount / 100), method: p.method, vpa: p.vpa || null, status: p.status });
  } catch (e) {
    send(res, 502, { ok: false, error: e.message });
  }
};
