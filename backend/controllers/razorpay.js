import { createHmac, timingSafeEqual } from 'node:crypto';
import Order from '../models/orderModel.js';
import asyncHandler from '../middleware/asyncHandler.js';

function fail(res, code, message) {
  res.status(code);
  throw new Error(message);
}

async function ownedOrder(req, res) {
  const order = await Order.findOne({ _id: req.params.id, user: req.user._id });
  if (!order) fail(res, 404, 'Order not found');
  if (order.paymentMethod !== 'Razorpay') fail(res, 409, 'Unsupported payment method');
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
    fail(res, 503, 'Razorpay is not configured. Your order is saved.');
  }
  return order;
}

async function gateway(res, path, body) {
  const auth = Buffer.from(
    process.env.RAZORPAY_KEY_ID + ':' + process.env.RAZORPAY_KEY_SECRET
  ).toString('base64');
  try {
    const response = await fetch('https://api.razorpay.com/v1/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Basic ' + auth, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(12000),
      redirect: 'error',
    });
    if (response.ok) return await response.json();
  } catch {
    // Never send gateway credentials or raw upstream errors to the client.
  }
  fail(res, 502, 'Could not confirm Razorpay status. Retry to check your payment.');
}

function paise(order) {
  return Math.round(order.totalPrice * 100);
}

async function settle(res, order, payment) {
  if (!/^pay_[a-zA-Z0-9]+$/.test(payment.id) ||
      payment.order_id !== order.razorpayOrderId ||
      payment.amount !== paise(order) || payment.currency !== 'INR' ||
      payment.status !== 'captured' || payment.captured !== true) {
    fail(res, 409, 'Payment not confirmed. Check payment status before retrying.');
  }
  const paid = await Order.findOneAndUpdate(
    { _id: order._id, razorpayOrderId: payment.order_id, isPaid: false },
    { isPaid: true, paidAt: new Date(), paymentResult: { id: payment.id, status: 'captured' } },
    { new: true }
  );
  const result = paid || await Order.findById(order._id);
  if (result?.paymentResult?.id !== payment.id) fail(res, 409, 'Payment conflict');
  return res.json(result);
}

export const checkout = asyncHandler(async (req, res) => {
  let order = await ownedOrder(req, res);
  if (order.isPaid) return res.json(order);
  const amount = paise(order);
  if (!Number.isSafeInteger(amount) || amount < 100) fail(res, 400, 'Invalid total');

  if (order.razorpayOrderId) {
    // Recover a capture after the shopper closed the tab or lost connectivity.
    const { items } = await gateway(res, 'orders/' + order.razorpayOrderId + '/payments');
    if (!Array.isArray(items)) fail(res, 502, 'Payment status unavailable');
    const captured = items.find(p => p.status === 'captured');
    if (captured) return settle(res, order, captured);
    if (items.some(p => p.status === 'authorized')) fail(res, 409, 'Awaiting payment capture');
  } else {
    const remote = await gateway(res, 'orders', {
      amount, currency: 'INR', receipt: order.id,
    });
    if (!/^order_[a-zA-Z0-9]+$/.test(remote.id) || remote.amount !== amount ||
        remote.currency !== 'INR') fail(res, 502, 'Invalid Razorpay order');
    order = await Order.findOneAndUpdate(
      { _id: order._id, isPaid: false, razorpayOrderId: null },
      { razorpayOrderId: remote.id }, { new: true }
    );
    if (!order) fail(res, 409, 'Checkout already started. Refresh this order.');
  }
  res.json({ key: process.env.RAZORPAY_KEY_ID, order_id: order.razorpayOrderId,
    amount, currency: 'INR' });
});

export const verifyPayment = asyncHandler(async (req, res) => {
  const order = await ownedOrder(req, res);
  const { razorpay_order_id: id, razorpay_payment_id: paymentId,
    razorpay_signature: signature } = req.body;
  if (!order.razorpayOrderId || id !== order.razorpayOrderId ||
      typeof paymentId !== 'string' || !/^pay_[a-zA-Z0-9]+$/.test(paymentId) ||
      typeof signature !== 'string' || !/^[a-f0-9]{64}$/i.test(signature)) {
    fail(res, 400, 'Invalid payment details');
  }
  const expected = createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(order.razorpayOrderId + '|' + paymentId).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) {
    fail(res, 400, 'Invalid payment signature');
  }
  if (order.isPaid && order.paymentResult.id === paymentId) return res.json(order);
  const payment = await gateway(res, 'payments/' + paymentId);
  if (payment.id !== paymentId) fail(res, 409, 'Payment mismatch');
  return settle(res, order, payment);
});
