const { enabled, rzp, validSignature } = require('./_lib');
const { wrap, send } = require('./_guard');
// Confirms a payment really happened: checks Razorpay's signature (constant-time), then asks
// Razorpay itself for the payment's status, order and amount.
module.exports = wrap(async (req, res) => {
  if (!enabled()) return send(res, 503, { error: 'Online payment is not set up yet' });
  const { orderId, paymentId, signature } = req.body || {};
  if (!/^order_\w{6,40}$/.test(String(orderId)) || !/^pay_\w{6,40}$/.test(String(paymentId)) || !validSignature(orderId, paymentId, signature)) return send(res, 400, { ok: false, error: 'Payment could not be verified' });
  try {
    const [p, o] = await Promise.all([rzp('GET', '/payments/' + encodeURIComponent(paymentId)), rzp('GET', '/orders/' + encodeURIComponent(orderId))]);
    const ok = p.order_id === orderId && ['captured', 'authorized'].includes(p.status) && p.amount === o.amount && p.currency === 'INR';
    send(res, ok ? 200 : 400, { ok, amount: Math.round(p.amount / 100), method: p.method, status: p.status });
  } catch (e) { send(res, 502, { ok: false, error: 'Could not reach the payment service' }); }
}, { name: 'pay-verify', methods: ['POST'], rate: [30, 60e3] });
