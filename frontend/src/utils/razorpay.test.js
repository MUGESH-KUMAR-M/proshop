import { loadCheckout } from './razorpay';

test('loads the official checkout script once and can retry a failed download', async () => {
  const first = loadCheckout();
  expect(loadCheckout()).toBe(first);
  const selector = 'script[src="https://checkout.razorpay.com/v1/checkout.js"]';
  document.querySelector(selector).dispatchEvent(new Event('error'));
  await expect(first).rejects.toThrow('Unable to load Razorpay');
  expect(document.querySelector(selector)).toBeNull();
  const retry = loadCheckout();
  document.querySelector(selector).dispatchEvent(new Event('load'));
  await expect(retry).resolves.toBeDefined();
});
