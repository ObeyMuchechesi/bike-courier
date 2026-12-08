# Deploying BikeCourier

The repository deploys as a single Vercel project: the client is built to `client/dist`, and
`api/index.js` runs the Express app as one serverless function (see `vercel.json`).

## 1. Environment variables

Set these on the Vercel project (Production and Preview):

| Name | Example | Notes |
| --- | --- | --- |
| `MONGODB_URI` | `mongodb+srv://user:pass@cluster0.xxxxx.mongodb.net/bike-courier` | Atlas cluster; add the DB name |
| `JWT_SECRET` | long random string | Rotating it signs everyone out |
| `CLIENT_URL` | `https://bike-courier.vercel.app` | Used for CORS and PayNow return URLs |
| `PUBLIC_URL` | same as `CLIENT_URL` | Optional; falls back to `CLIENT_URL` |
| `BID_FEE` | `0.05` | Per bid, after the free bids run out |
| `FREE_BIDS` | `20` | Bids each rider places for free |
| `UNLOCK_FEE` | `0.25` | Per address unlock |
| `SIGNUP_BONUS` | `1.00` | Rider welcome credit |
| `COMMISSION_RATE` | `0.12` | Share of the fare debited from the rider's wallet on completion |
| `DEFAULT_RADIUS_KM` | `8` | Default job feed radius |
| `OTP_SECRET` | long random string | Handover codes; falls back to `JWT_SECRET` |
| `OSRM_URL` | `https://router.project-osrm.org` | Optional routing server; straight-line estimate if unset or down |
| `ORS_API_KEY` | OpenRouteService API key | Optional; enables cycling-profile route geometry and turn instructions. Keep server-side only. |
| `GEOAPIFY_API_KEY` | Geoapify API key | Optional; enables address autocomplete and reverse geocoding. Keep server-side only. |
| `PAYNOW_INTEGRATION_ID` | supplied by PayNow | Leave empty to pause top-ups |
| `PAYNOW_INTEGRATION_KEY` | supplied by PayNow | |
| `PAYNOW_AUTHEMAIL` | merchant email | Only for PayNow test integrations |

Add the PayNow keys from the CLI, e.g.:

```bash
npx vercel env add PAYNOW_INTEGRATION_ID production
npx vercel env add PAYNOW_INTEGRATION_KEY production
```

## 2. Deploy

```bash
npx vercel link --yes --project bike-courier
npx vercel --prod --yes
```

The build runs `npm --prefix client install && npm --prefix client run build`; the API function
reuses the root `node_modules` (root `package.json` carries the server dependencies).

## 3. Create the super admin

Run the bootstrap script locally against the production database:

```bash
npm run bootstrap:admin -- --email you@example.com --password 'long-password' --name "Your Name"
```

(it reads `MONGODB_URI` from `server/.env`). The same script can promote an existing account.

## 4. PayNow result URL

The server exposes `POST /api/paynow/result`. It is verified with the integration key, so it
works from any origin. PayNow sends results to the `resulturl` that is built from `PUBLIC_URL`.

## 5. Verify

- `GET /api/health` → `{ "db": "connected", "paynow": "configured" }`
- Register a rider → the wallet shows the welcome credit
- Register a client → post a delivery
- As the rider: unlock, bid → balance drops by the unlock + bid fees
- As the client: accept the bid → rider marks in transit, then delivered
