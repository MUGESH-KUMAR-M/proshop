# ProShop

A MERN storefront with Redux Toolkit, JWT sign-in, an admin area for products, orders and users, and Razorpay Standard Checkout in INR.

## Run locally

Use Node.js 22, npm and a running MongoDB instance.

```sh
npm ci
npm ci --prefix frontend --legacy-peer-deps
cp .env.example .env
```

Set MONGO_URI to a dedicated development database and JWT_SECRET to a long random value. For example, use mongodb://127.0.0.1:27017/proshop for local MongoDB. Keep .env private.

For a new demo database only, run `npm run data:import`. **This replaces users, orders and products.** The sample logins are in backend/data/users.js. Use them only on a local machine.

Run `npm run dev`, then open [ProShop](http://localhost:3000). The API listens on 127.0.0.1:5000.

## Razorpay

Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET from the [Razorpay dashboard](https://dashboard.razorpay.com/) in test mode to the root .env file. Restart the API after changing keys. Use automatic capture. Only the key ID is sent to Checkout.

Place an order and choose Pay with Razorpay on the order page. The server calculates totals from MongoDB prices in INR, creates the gateway order in paise and verifies the checkout signature and captured payment. If the callback is interrupted, click the payment button again to check for an existing capture. This demo uses on-demand reconciliation. It has no background webhook processing.

Without keys the order is saved and remains unpaid. Sample price numbers are treated as rupees without conversion. Review all catalog prices before accepting payments.

## Tests

```sh
npm test
npm test --prefix frontend -- --watchAll=false --runInBand
npm run build --prefix frontend
```

Jest and Supertest use a randomly named disposable MongoDB database on localhost, port 27017. Set TEST_MONGO_PORT to use a different port. Tests mock Razorpay HTTP responses and never charge a card.

## Credits

Adapted from Brad Traversy’s ProShop course project and its contributors. The original Traversy Media copyright and MIT terms are in [LICENSE](LICENSE).
