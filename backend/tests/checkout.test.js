import { jest } from '@jest/globals';
import { createHmac, randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';
import routes from '../routes/orderRoutes.js';
import { errorHandler } from '../middleware/errorMiddleware.js';
import Order from '../models/orderModel.js';
import Product from '../models/productModel.js';
import User from '../models/userModel.js';

const app = express();
app.use(express.json(), cookieParser());
app.use('/orders', routes);
app.use(errorHandler);
const dbName = 'proshop_test_' + randomUUID().replaceAll('-', '');
const cookie = user => 'jwt=' + jwt.sign({ userId: user.id }, process.env.JWT_SECRET);
let buyer, other, product, path, body, remote, payment, details;
const start = () => request(app).post(path + '/razorpay').set('Cookie', buyer);
const verify = data => request(app).put(path + '/pay').set('Cookie', buyer).send(data);
const reply = data => fetch.mockResolvedValueOnce({ ok: true, json: async () => data });

beforeAll(async () => {
  process.env.JWT_SECRET = randomUUID();
  process.env.RAZORPAY_KEY_ID = 'rzp_test_example';
  process.env.RAZORPAY_KEY_SECRET = randomUUID();
  const port = Number(process.env.TEST_MONGO_PORT || 27017);
  await mongoose.connect('mongodb://127.0.0.1:' + port + '/' + dbName,
    { serverSelectionTimeoutMS: 3000 });
  const user = await User.create({ name: 'Buyer', email: 'a@example.org', password: randomUUID() });
  buyer = cookie(user);
  other = cookie(await User.create({ name: 'Other', email: 'b@example.org', password: randomUUID() }));
  product = await Product.create({ name: 'Test', price: 120, countInStock: 2,
    brand: 'Test', category: 'Test', image: '/test.jpg', description: 'Test', user: user.id });
  body = { orderItems: [{ _id: product.id, qty: 1, price: 1 }], totalPrice: 1,
    shippingAddress: { address: 'Test', city: 'Chennai', postalCode: '600001', country: 'India' } };
});
afterAll(async () => {
  if (mongoose.connection.name === dbName && mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
  }
  await mongoose.disconnect();
});
beforeEach(async () => {
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No external calls'));
  const result = await request(app).post('/orders').set('Cookie', buyer).send(body).expect(201);
  path = '/orders/' + result.body._id;
  remote = { id: 'order_' + result.body._id, amount: 13800, currency: 'INR' };
  payment = { ...remote, order_id: remote.id, id: 'pay_' + result.body._id,
    captured: true, status: 'captured' };
  details = { razorpay_order_id: remote.id, razorpay_payment_id: payment.id,
    razorpay_signature: createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(remote.id + '|' + payment.id).digest('hex') };
});
afterEach(() => jest.restoreAllMocks());

test('rejects anonymous checkout and access to someone else’s order', async () => {
  await request(app).post(path + '/razorpay').expect(401);
  await request(app).get(path).set('Cookie', other).expect(404);
  await request(app).post(path + '/razorpay').set('Cookie', other).expect(404);
  await request(app).put(path + '/pay').set('Cookie', other).send(details).expect(404);
  expect(fetch).not.toHaveBeenCalled();
});
test.each([-1, 0, 0.5, 3])('rejects invalid quantity %s', async qty => {
  await request(app).post('/orders').set('Cookie', buyer)
    .send({ ...body, orderItems: [{ _id: product.id, qty }] }).expect(400);
});
test('missing keys leave the order unpaid', async () => {
  const key = process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_ID;
  try { await start().expect(503); } finally { process.env.RAZORPAY_KEY_ID = key; }
  expect(fetch).not.toHaveBeenCalled();
});
test('server prices in paise override submitted prices and retries reuse the order', async () => {
  reply(remote);
  const result = await start().expect(200);
  expect(result.body).toEqual({ key: process.env.RAZORPAY_KEY_ID, amount: 13800,
    currency: 'INR', order_id: remote.id });
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({ amount: 13800, currency: 'INR' });
  reply({ items: [] });
  expect((await start()).body).toEqual(result.body);
  expect(fetch.mock.calls[1][0]).toContain('/orders/' + remote.id + '/payments');
});
test('rejects invalid signatures and foreign orders before querying payments', async () => {
  reply(remote);
  await start().expect(200);
  await verify({ ...details, razorpay_signature: '0'.repeat(64) }).expect(400);
  await verify({ ...details, razorpay_order_id: 'order_other' }).expect(400);
  expect(fetch).toHaveBeenCalledTimes(1);
});
test.each([{ amount: 1 }, { currency: 'USD' }, { status: 'authorized' },
  { captured: false }, { order_id: 'order_other' }, { id: 'pay_other' }])(
  'does not settle mismatched payment %j', async mismatch => {
    reply(remote);
    await start().expect(200);
    reply({ ...payment, ...mismatch });
    await verify(details).expect(409);
    expect((await request(app).get(path).set('Cookie', buyer)).body.isPaid).toBe(false);
  });
test('a verified capture settles only once', async () => {
  reply(remote);
  await start().expect(200);
  reply(payment);
  const paid = await verify(details).expect(200);
  expect(paid.body.isPaid).toBe(true);
  expect((await verify(details).expect(200)).body.paidAt).toBe(paid.body.paidAt);
  expect(fetch).toHaveBeenCalledTimes(2);
});
test('recovers a captured payment after a lost callback', async () => {
  reply(remote);
  await start().expect(200);
  reply({ items: [payment] });
  expect((await start().expect(200)).body.isPaid).toBe(true);
});
test('gateway failures do not expose credentials', async () => {
  const result = await start().expect(502);
  expect(result.text).not.toContain(process.env.RAZORPAY_KEY_SECRET);
});
