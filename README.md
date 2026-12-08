# BikeCourier

A two-sided bike courier marketplace: clients post deliveries for free, nearby riders bid
for them, and riders spend a prepaid wallet on address unlocks and, after their free onboarding
bids, on each bid. A 12% commission is deducted from the rider's wallet when a delivery is completed.

- **Client** — post a delivery (category, weight up to 10 kg, size, fragile/insulated flags),
  choose urgency, compare bids with ETAs, accept one, follow the live rider pin, hand over a 4-digit code, rate the rider.
- **Rider** — set vehicle and carrier capacity, see only jobs the bike can carry, unlock addresses,
  offer a price and ETA, revise an offer without an extra bid fee, add pickup/drop-off photos, share live location,
  complete with the client's OTP.
- **Admin** — platform stats, user search, block accounts, adjust wallets, cancel deliveries, configure starting fares.
- **Fleet operator** — register multiple bikes, invite riders with one-time setup links, and review team delivery activity.
- **Super administrator** — system-wide KPIs, fleet and account activity, wallet movements, and delivery operations.

Open deliveries remain available until the client accepts an offer or cancels. Starting fares are based on
route distance and can be changed in the Admin console. Defaults are $3 for 0-3 km, $4 for over 3-5 km,
$5 for over 5-10 km, $8 for over 10-15 km, $10 for over 15-20 km, $13 for over 20-25 km, and $15 for
over 25-30 km; each started kilometre over 30 km adds $1. Urgent deliveries add 25%, and Express adds 50%.
Clients can accept an offer below or above the starting fare.

Food deliveries support ready-order pickup or a rider purchasing listed items at an outlet. Nearby outlet
search uses Geoapify Places when `GEOAPIFY_API_KEY` is configured; clients can also enter the outlet manually.
Only riders with an insulated box are eligible for food requests. Food purchases are paid to the outlet directly,
outside BikeCourier.

## Bike rules

- Parcels are capped at **10 kg**; bicycles typically declare 2–5 kg, scooters and motorbikes up to 10 kg.
- Food and medicine can require an **insulated box**, so riders without one never see those jobs.
- The feed filters by capacity and insulation before distance, so riders only see what they can carry.
- Route distance and ride time come from OSRM (no key); if it is unreachable the server falls back to
  a scaled straight-line estimate so posting never fails.
- Active delivery screens draw general road geometry and directions for the client and assigned
  rider. The configured OSRM driving profile is not motorcycle-specific; the UI labels this clearly
  and offers external navigation. Riders can open the next stop in Apple Maps on iOS, Google Maps,
  or Waze. Live GPS sharing runs only while a delivery is active and the rider app is open.

## Stack

- React 18 + Vite + Tailwind (client)
- Express + Mongoose (server), JWT auth, bcrypt
- MongoDB Atlas (2dsphere indexes for nearby jobs)
- PayNow (Zimbabwe) for in-app wallet top-ups: EcoCash and OneMoney phone prompts
- Deployed on Vercel as one serverless API function plus a static client

Real-time bid updates and delivery tracking use polling rather than Socket.IO because Vercel's
serverless functions cannot keep WebSocket connections open. Delivery details poll for status and
rider location; the rider's displayed route is recalculated at most every 30 seconds as their
shared location changes. An always-on API host could support Socket.IO if needed.

## Wallet economics

| Action | Fee |
| --- | --- |
| Post a delivery | Free |
| Reveal exact pickup/dropoff + contact | `UNLOCK_FEE` (default $0.25) |
| Place a bid | Free for the first `FREE_BIDS` (default 20), then `BID_FEE` (default $0.05) |
| New rider welcome credit | `SIGNUP_BONUS` (default $1.00) |
| Platform commission | `COMMISSION_RATE` (default 12%) of the agreed fare, charged to the rider on completion |

Debits are atomic (`balance >= fee` guard inside a single `findOneAndUpdate`), so concurrent
bids can never drive a balance negative. Commission is the one deliberate exception and may take
a rider's balance below zero; it is still written to `wallettransactions` like every other movement.

## Local development

```bash
cp .env.example server/.env       # then fill in MONGODB_URI and JWT_SECRET
npm run install:all
npm run dev:server                # API on :5000
npm run dev:client                # app on :3000 (proxies /api to :5000)
```

Create the allow-listed super administrator:

```bash
npm run bootstrap:admin -- --email muchechesio@gmail.com
```

Set `SUPER_ADMIN_EMAIL` to the single allowed super-admin email before running the bootstrap command.
The script asks for the password without echoing it and never accepts it as a command-line argument.
Fleet operators register through the app, add bikes, and invite riders with a one-time link; riders create
their own passwords. Deactivated riders cannot sign in, but their accounts and delivery history remain
available to the fleet owner.

## Sign-in and notifications

Sign-in persists across browser and PWA restarts until the user signs out or the account is disabled.
The API uses short-lived access tokens with revocable refresh sessions; refresh secrets are stored hashed.
In-app notifications are saved in MongoDB. New deliveries notify online, verified riders whose bikes
can carry the parcel and who are nearby (or have not shared a recent location). Firebase Cloud
Messaging adds device-level push alerts when configured and enabled from the Notifications menu.
Push can appear while the app is in the background; on iPhone/iPad, install the PWA to the Home
Screen and use iOS 16.4 or newer.

The supplied Firebase web-app config is included as the client default. Copy `client/.env.example`
to `client/.env.local` to override it or configure the Web Push VAPID key for local development.
Set `VITE_FIREBASE_VAPID_KEY` in Vercel and set `FIREBASE_SERVICE_ACCOUNT_JSON` on the server to the
private Firebase Admin service-account JSON to enable browser push. The VAPID key comes from Firebase
Console Project settings > Cloud Messaging. Restrict the Firebase web API key to the app's domains
in Google Cloud; it is a public client identifier, not a server credential.

Older databases created before the bike rules need a one-off backfill, and the API test script
exercises the whole flow (capability filters, free bids, OTP handover, commission):

```bash
npm run migrate:bike-fields
npm test                          # isolated refresh-session unit tests
npm run test:api                  # full API tests at http://127.0.0.1:5055/api
```

Run the API test suite only against a disposable test database; it creates users and deliveries
and does not clean those records up afterward.

## Address search

Pickup/dropoff autocomplete and reverse geocoding are proxied by the API (`/api/geo/search` and
`/api/geo/reverse`). Configure `GEOAPIFY_API_KEY` for Geoapify; without it, the API falls back to
OpenStreetMap's Nominatim. The "Use my location" button reads device GPS and reverse-geocodes it.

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
