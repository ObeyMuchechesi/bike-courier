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
| `GEOAPIFY_API_KEY` | Geoapify API key | Optional; enables address autocomplete and reverse geocoding. Keep server-side only. |
| `PAYNOW_INTEGRATION_ID` | supplied by PayNow | Leave empty to pause top-ups |
| `PAYNOW_INTEGRATION_KEY` | supplied by PayNow | |
| `PAYNOW_AUTHEMAIL` | merchant email | Only for PayNow test integrations |
| `PAYNOW_ALLOWED_IPS` | `196.44.182.165,196.43.102.11` | Comma-separated PayNow callback IPs; both addresses are allowed by default |
| `SUPER_ADMIN_EMAIL` | `muchechesio@gmail.com` | The single email permitted to become super administrator |
| `SUPER_ADMIN_NAME` | `Super Administrator` | Optional name used if bootstrap creates the account |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Firebase Admin service-account JSON | Keep private; enables server-sent Web Push |
| `VITE_FIREBASE_API_KEY` | Firebase web app config | Optional override; restrict its domains in Google Cloud |
| `VITE_FIREBASE_AUTH_DOMAIN` | Firebase web app config | Optional override |
| `VITE_FIREBASE_PROJECT_ID` | Firebase web app config | Optional override |
| `VITE_FIREBASE_STORAGE_BUCKET` | Firebase web app config | Optional override |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Firebase web app config | Optional override |
| `VITE_FIREBASE_APP_ID` | Firebase web app config | Optional override |
| `VITE_FIREBASE_VAPID_KEY` | Firebase Web Push certificate | Public client setting from Firebase Cloud Messaging settings |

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

Set `SUPER_ADMIN_EMAIL=muchechesio@gmail.com` and the production `MONGODB_URI` in `server/.env`,
then run the bootstrap script locally in an interactive terminal:

```bash
npm run bootstrap:admin -- --email muchechesio@gmail.com
```

The script prompts for the password without echoing it and requires at least 12 characters. It can
promote an existing account with that email. Never pass the password as a command-line argument.

## 4. PayNow result URL

The server exposes `POST /api/paynow/result`. It checks the sender IP against
`PAYNOW_ALLOWED_IPS` and verifies the result with the integration key. The default allowlist
includes `196.44.182.165` and `196.43.102.11`. PayNow sends results to the `resulturl` that is
built from `PUBLIC_URL`.

## 5. Verify

- `GET /api/health` → `{ "db": "connected", "paynow": "configured" }`
- Register a rider → the wallet shows the welcome credit
- Register a client → post a delivery
- As the rider: unlock, bid → balance drops by the unlock + bid fees
- As the client: accept the bid → rider marks in transit, then delivered
