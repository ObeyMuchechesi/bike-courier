# BikeCourier

A two-sided bike courier marketplace: clients post deliveries for free, nearby riders bid
for them, and riders pay a small fee out of a prepaid wallet for each bid and each exact
address unlock.

- **Client** — post a delivery, watch bids arrive, accept one, call the rider, pay on delivery.
- **Rider** — share a location, unlock addresses when a job looks right, bid with a price and
  a message, then mark the job in transit and delivered.
- **Admin** — platform stats, user search, block accounts, adjust wallets, cancel deliveries.

## Stack

- React 18 + Vite + Tailwind (client)
- Express + Mongoose (server), JWT auth, bcrypt
- MongoDB Atlas (2dsphere indexes for nearby jobs)
- PayNow (Zimbabwe) for wallet top-ups: EcoCash, OneMoney, hosted checkout
- Deployed on Vercel as one serverless API function plus a static client

Real-time bid updates use polling (8–12s) rather than Socket.IO, because Vercel's serverless
functions cannot hold a WebSocket connection. If you move the API to an always-on host
(Render, Railway, Fly), adding Socket.IO is a drop-in change on top of the same routes.

## Wallet economics

| Action | Fee |
| --- | --- |
| Post a delivery | Free |
| Reveal exact pickup/dropoff + contact | `UNLOCK_FEE` (default $0.25) |
| Place a bid | `BID_FEE` (default $0.50) |
| New rider welcome credit | `SIGNUP_BONUS` (default $1.00) |

Debits are atomic (`balance >= fee` guard inside a single `findOneAndUpdate`), so concurrent
bids can never drive a balance negative. Every movement is written to `wallettransactions`.

## Local development

```bash
cp .env.example server/.env       # then fill in MONGODB_URI and JWT_SECRET
npm run install:all
npm run dev:server                # API on :5000
npm run dev:client                # app on :3000 (proxies /api to :5000)
```

Create an admin:

```bash
npm run bootstrap:admin -- --email you@example.com --password 'long-password' --name "Your Name"
```

## Address search

Pickup/dropoff addresses are geocoded through OpenStreetMap's Nominatim, proxied by the API
(`/api/geo/search`). No API key is needed. The "Use my location" button reads the device GPS
and reverse-geocodes it. Respect Nominatim's usage policy if you swap in a larger volume.

## Payments

Wallet top-ups require PayNow credentials:

```
PAYNOW_INTEGRATION_ID=
PAYNOW_INTEGRATION_KEY=
PAYNOW_AUTHEMAIL=      # test integrations only: the merchant's own email
```

Without keys the app still works end to end (welcome credit, admin wallet adjustments); the
top-up form reports that payments are paused.

## Deploy

See [DEPLOY.md](./DEPLOY.md).
