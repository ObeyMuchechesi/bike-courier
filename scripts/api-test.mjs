/**
 * End-to-end API check against a running server.
 *   node scripts/api-test.mjs            (defaults to http://127.0.0.1:5055/api)
 *   API=https://bike-courier.vercel.app/api node scripts/api-test.mjs
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const paynow = require('../server/services/paynow');
const payments = require('../server/services/payments');

const API = process.env.API || 'http://127.0.0.1:5055/api';

let passed = 0;
let failed = 0;

const check = (name, condition, extra) => {
  if (condition) {
    passed += 1;
    console.log(`ok    ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${name}`, extra === undefined ? '' : JSON.stringify(extra).slice(0, 300));
  }
};

const req = async (path, { method = 'GET', token, body, raw = false } = {}) => {
  const response = await fetch(API + path, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (raw) return { status: response.status, type: response.headers.get('content-type'), buffer: Buffer.from(await response.arrayBuffer()) };
  const data = await response.json().catch(() => null);
  return { status: response.status, data };
};

const stamp = Number(process.env.TEST_STAMP) || Date.now();
const photo =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const stop = (address, lat, lng) => ({ address, coordinates: { lat, lng } });

const checkPaynowContract = async () => {
  const originalFetch = globalThis.fetch;
  const previousId = process.env.PAYNOW_INTEGRATION_ID;
  const previousKey = process.env.PAYNOW_INTEGRATION_KEY;
  const previousAuthEmail = process.env.PAYNOW_AUTHEMAIL;
  let captured;

  process.env.PAYNOW_INTEGRATION_ID = 'test-integration';
  process.env.PAYNOW_INTEGRATION_KEY = 'test-secret';
  delete process.env.PAYNOW_AUTHEMAIL;

  // A mocked provider keeps contract checks from initiating a real charge.
  globalThis.fetch = async (url, options) => {
    const body = new URLSearchParams(options.body);
    captured = { url: String(url), body };
    const raw = new URLSearchParams({
      status: 'Ok',
      pollurl: 'https://paynow.example/poll',
      browserurl: 'https://paynow.example/hosted',
      instructions: 'Approve the EcoCash prompt.',
    });
    raw.append('hash', paynow.hashValues([...raw.entries()].map(([, value]) => value)));
    return new Response(raw.toString(), { status: 200 });
  };

  try {
    const result = await paynow.initiateMobile({
      reference: 'BC-TEST',
      amount: 5,
      info: 'Contract test',
      returnUrl: 'https://bike-courier.example/wallet',
      resultUrl: 'https://bike-courier.example/api/paynow/result',
      email: 'rider@example.com',
      phone: '0771234567',
      method: 'ecocash',
    });
    check('mobile PayNow request uses the express endpoint', captured.url.endsWith('/interface/remotetransaction'), captured.url);
    check('mobile PayNow request sends the selected method and phone', captured.body.get('method') === 'ecocash' && captured.body.get('phone') === '0771234567');
    check('mobile PayNow response keeps a polling URL', result.ok && result.pollUrl === 'https://paynow.example/poll', result);
    check('mobile PayNow response never exposes a hosted checkout URL', result.ok && !('browserUrl' in result) && !('redirectUrl' in result), result);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousId === undefined) delete process.env.PAYNOW_INTEGRATION_ID;
    else process.env.PAYNOW_INTEGRATION_ID = previousId;
    if (previousKey === undefined) delete process.env.PAYNOW_INTEGRATION_KEY;
    else process.env.PAYNOW_INTEGRATION_KEY = previousKey;
    if (previousAuthEmail === undefined) delete process.env.PAYNOW_AUTHEMAIL;
    else process.env.PAYNOW_AUTHEMAIL = previousAuthEmail;
  }

  check('hosted PayNow initiation is removed', paynow.initiateTransaction === undefined);

  const rejection = async (method, phone = '0771234567') => {
    try {
      await payments.createTopup({
        user: { _id: 'test-user', name: 'Test Rider', email: 'rider@example.com' },
        amount: 5,
        method,
        phone,
      });
      return null;
    } catch (err) {
      return err;
    }
  };

  const hosted = await rejection('web');
  check('hosted checkout is rejected before a payment is created', hosted?.status === 400 && hosted.code === 'UNSUPPORTED_PAYMENT_METHOD', hosted);
  const card = await rejection('card');
  check('card checkout is rejected', card?.status === 400 && card.code === 'UNSUPPORTED_PAYMENT_METHOD', card);
  const missingMethod = await rejection(undefined);
  check('missing payment method no longer falls back to hosted checkout', missingMethod?.status === 400 && missingMethod.code === 'UNSUPPORTED_PAYMENT_METHOD', missingMethod);
  const badPhone = await rejection('ecocash', '123');
  check('invalid mobile numbers are rejected before PayNow is called', badPhone?.status === 400 && badPhone.code === 'BAD_PHONE', badPhone);
};

const run = async () => {
  await checkPaynowContract();

  if (process.env.PAYNOW_ONLY === '1') {
    console.log(`\n${passed} passed, ${failed} failed`);
    if (failed) process.exitCode = 1;
    return;
  }

  const health = await req('/health');
  check('health reports db connected', health.data?.db === 'connected', health.data);

  const meta = await req('/meta');
  check('meta advertises bike parcel categories', Array.isArray(meta.data?.parcelCategories) && meta.data.parcelCategories.includes('food'));
  check('meta caps weight at 10 kg', meta.data?.maxWeightKg === 10, meta.data?.maxWeightKg);
  check('meta exposes commission rate', meta.data?.fees?.commissionRate === 0.12, meta.data?.fees);

  const client = await req('/auth/register', {
    method: 'POST',
    body: { name: 'Test Client', email: `client${stamp}@test.zw`, password: 'Passw0rd!', role: 'client' },
  });
  check('client registers', client.status === 201, client.data);

  const rider = await req('/auth/register', {
    method: 'POST',
    body: {
      name: 'Test Rider',
      email: `rider${stamp}@test.zw`,
      password: 'Passw0rd!',
      role: 'rider',
      phone: '0771234567',
      vehicleType: 'motorcycle',
      carrierCapacityKg: 10,
      hasInsulatedBox: true,
    },
  });
  check('rider registers with capability', rider.status === 201, rider.data);
  check('rider gets welcome credit', rider.data?.wallet?.balance === 1, rider.data?.wallet);
  check('rider capability returned', rider.data?.user?.carrierCapacityKg === 10 && rider.data?.user?.vehicleType === 'motorcycle');

  const lightRider = await req('/auth/register', {
    method: 'POST',
    body: {
      name: 'Light Rider',
      email: `light${stamp}@test.zw`,
      password: 'Passw0rd!',
      role: 'rider',
      phone: '0779876543',
      vehicleType: 'bicycle',
      carrierCapacityKg: 2,
    },
  });
  check('light rider registers without insulated box', lightRider.status === 201, lightRider.data);

  const hostedTopup = await req('/wallet/topup', {
    method: 'POST',
    token: rider.data.token,
    body: { amount: 5, method: 'web', phone: '0771234567' },
  });
  check('API rejects hosted PayNow checkout', hostedTopup.status === 400 && hostedTopup.data?.error === 'UNSUPPORTED_PAYMENT_METHOD', hostedTopup.data);

  const cardTopup = await req('/wallet/topup', {
    method: 'POST',
    token: rider.data.token,
    body: { amount: 5, method: 'card', phone: '0771234567' },
  });
  check('API rejects card checkout', cardTopup.status === 400 && cardTopup.data?.error === 'UNSUPPORTED_PAYMENT_METHOD', cardTopup.data);

  const defaultTopup = await req('/wallet/topup', {
    method: 'POST',
    token: rider.data.token,
    body: { amount: 5, phone: '0771234567' },
  });
  check('API requires an in-app payment method', defaultTopup.status === 400 && defaultTopup.data?.error === 'UNSUPPORTED_PAYMENT_METHOD', defaultTopup.data);

  const invalidPhoneTopup = await req('/wallet/topup', {
    method: 'POST',
    token: rider.data.token,
    body: { amount: 5, method: 'ecocash', phone: '123' },
  });
  check('API rejects invalid payer phone numbers', invalidPhoneTopup.status === 400 && invalidPhoneTopup.data?.error === 'BAD_PHONE', invalidPhoneTopup.data);

  const clientTopup = await req('/wallet/topup', {
    method: 'POST',
    token: client.data.token,
    body: { amount: 5, method: 'ecocash', phone: '0771234567' },
  });
  check('only riders can top up a fee wallet', clientTopup.status === 403, clientTopup.data);

  const paymentHistory = await req('/wallet/payments', { token: rider.data.token });
  check(
    'payment history exposes no checkout redirect URLs',
    Array.isArray(paymentHistory.data?.payments) && paymentHistory.data.payments.every((row) => !('browserUrl' in row) && !('redirectUrl' in row)),
    paymentHistory.data
  );

  const quote = await req(
    `/deliveries/quote?pickupLat=-17.8315&pickupLng=31.0526&dropoffLat=-17.8009&dropoffLng=31.0389&category=food`,
    { token: client.data.token }
  );
  check('quote returns distance and suggested range', quote.data?.distanceKm > 0 && quote.data?.suggested?.min > 0, quote.data);

  const heavyWeight = await req('/deliveries', {
    method: 'POST',
    token: client.data.token,
    body: { title: 'Too heavy', parcelCategory: 'small_parcel', weightKg: 12, pickup: stop('Eastgate Mall, Harare, Zimbabwe', -17.8315, 31.0526), dropoff: stop('Avondale Shops, Harare, Zimbabwe', -17.8009, 31.0389) },
  });
  check('over-10 kg parcel rejected', heavyWeight.status === 400 && heavyWeight.data?.error === 'TOO_HEAVY', heavyWeight.data);

  const noCategory = await req('/deliveries', {
    method: 'POST',
    token: client.data.token,
    body: { title: 'No category', weightKg: 2, pickup: stop('Eastgate Mall, Harare, Zimbabwe', -17.8315, 31.0526), dropoff: stop('Avondale Shops, Harare, Zimbabwe', -17.8009, 31.0389) },
  });
  check('category is required', noCategory.status === 400 && noCategory.data?.error === 'BAD_CATEGORY', noCategory.data);

  const created = await req('/deliveries', {
    method: 'POST',
    token: client.data.token,
    body: {
      title: 'Hot lunch run',
      parcelCategory: 'food',
      weightKg: 3,
      dimensions: { lengthCm: 30, widthCm: 25, heightCm: 20 },
      offeredAmount: 4,
      pickup: stop('Eastgate Mall, Robert Mugabe Road, Harare, Zimbabwe', -17.8315, 31.0526),
      dropoff: stop('Avondale Shops, King George Road, Harare, Zimbabwe', -17.8009, 31.0389),
    },
  });
  const job = created.data?.delivery;
  check('delivery posted', created.status === 201, created.data);
  check('food forces an insulated box', job?.requiresInsulatedBag === true, job);
  check('route distance and ETA stored', job?.distanceKm > 0 && job?.estimatedMinutes > 0, job);
  check('owner sees the full pickup address', job?.pickup?.address?.includes('Eastgate'), job?.pickup);

  const feed = await req('/deliveries/nearby?lat=-17.83&lng=31.05&radiusKm=8', { token: rider.data.token });
  const inFeed = feed.data?.deliveries?.find((row) => row._id === job._id);
  check('insulated rider sees the food job', Boolean(inFeed), feed.data?.deliveries?.length);
  check('addresses masked in the feed', Boolean(inFeed?.pickup?.area) && !inFeed?.pickup?.address, inFeed?.pickup);
  check('feed computes rider distance', inFeed?.distanceFromRiderKm >= 0, inFeed?.distanceFromRiderKm);

  const lightFeed = await req('/deliveries/nearby?lat=-17.83&lng=31.05&radiusKm=8', { token: lightRider.data.token });
  check(
    'light rider without insulated box does not see the food job',
    !lightFeed.data?.deliveries?.some((row) => row._id === job._id)
  );

  const lightBid = await req(`/deliveries/${job._id}/bids`, {
    method: 'POST',
    token: lightRider.data.token,
    body: { amount: 4 },
  });
  check('server blocks bids the bike cannot carry', lightBid.status === 400 && lightBid.data?.error === 'TOO_HEAVY', lightBid.data);

  const unlock = await req(`/deliveries/${job._id}/unlock`, { method: 'POST', token: rider.data.token });
  check('unlock reveals the address', unlock.data?.delivery?.unlocked === true && unlock.data?.delivery?.pickup?.address?.includes('Eastgate'), unlock.data?.delivery?.pickup);
  check('unlock fee debited', unlock.data?.wallet?.balance === 0.75, unlock.data?.wallet);

  const unlockAgain = await req(`/deliveries/${job._id}/unlock`, { method: 'POST', token: rider.data.token });
  check('second unlock is free', unlockAgain.data?.wallet?.balance === 0.75, unlockAgain.data?.wallet);

  const bid = await req(`/deliveries/${job._id}/bids`, {
    method: 'POST',
    token: rider.data.token,
    body: { amount: 4, etaMinutes: 25, message: 'Can collect now' },
  });
  check('bid placed', bid.status === 201, bid.data);
  check('first bid is free', bid.data?.charging?.free === true, bid.data?.charging);
  check('free bid did not charge the wallet', bid.data?.wallet?.balance === 0.75, bid.data?.wallet);

  const duplicate = await req(`/deliveries/${job._id}/bids`, { method: 'POST', token: rider.data.token, body: { amount: 3.5 } });
  check('duplicate bid rejected', duplicate.status === 409, duplicate.data);

  const clientBids = await req(`/deliveries/${job._id}/bids`, { token: client.data.token });
  check('client sees the bid with ETA', clientBids.data?.bids?.[0]?.etaMinutes === 25, clientBids.data?.bids?.[0]);
  check('bid carries rider capability', clientBids.data?.bids?.[0]?.rider?.carrierCapacityKg === 10, clientBids.data?.bids?.[0]?.rider);

  const queue = await req(`/deliveries/${job._id}/queue`, { token: client.data.token });
  check('client gets the FIFO bid queue', queue.status === 200 && queue.data?.bids?.length === 1, queue.data);
  check('carousel window is 30 seconds', queue.data?.slideSeconds === 30, queue.data?.slideSeconds);
  check('new bids start unpresented', queue.data?.bids?.[0]?.presentedAt === null && queue.data?.bids?.[0]?.viewedCount === 0, queue.data?.bids?.[0]);

  const riderQueue = await req(`/deliveries/${job._id}/queue`, { token: rider.data.token });
  check('riders cannot read the client queue', riderQueue.status === 403, riderQueue.data);

  const presented = await req(`/deliveries/${job._id}/bids/${bid.data.bid._id}/presented`, {
    method: 'POST',
    token: client.data.token,
  });
  check('presentation is tracked', presented.status === 200 && presented.data?.bid?.viewedCount === 1 && Boolean(presented.data?.bid?.presentedAt), presented.data);

  const presentedAgain = await req(`/deliveries/${job._id}/bids/${bid.data.bid._id}/presented`, {
    method: 'POST',
    token: client.data.token,
  });
  check('repeat presentation increments the view count', presentedAgain.data?.bid?.viewedCount === 2, presentedAgain.data);

  const skipped = await req(`/deliveries/${job._id}/bids/${bid.data.bid._id}/skip`, {
    method: 'POST',
    token: client.data.token,
  });
  check('client can mark a bid skipped', skipped.status === 200 && skipped.data?.ok === true, skipped.data);

  const queueAfterSkip = await req(`/deliveries/${job._id}/queue`, { token: client.data.token });
  check('skipped bids stay in the rotating queue', queueAfterSkip.data?.bids?.[0]?.skipped === true && queueAfterSkip.data?.bids?.length === 1, queueAfterSkip.data?.bids);

  const accepted = await req(`/deliveries/${job._id}/bids/${bid.data.bid._id}/accept`, {
    method: 'POST',
    token: client.data.token,
  });
  check('bid accepted', accepted.data?.delivery?.status === 'assigned', accepted.data?.delivery?.status);
  check('agreed fare recorded', accepted.data?.delivery?.finalAmount === 4, accepted.data?.delivery?.finalAmount);
  check('client receives a 4-digit handover code', /^\d{4}$/.test(accepted.data?.delivery?.otp || ''), accepted.data?.delivery?.otp);

  const closedQueue = await req(`/deliveries/${job._id}/queue`, { token: client.data.token });
  check('accepting a bid empties the presentation queue', closedQueue.data?.delivery?.status === 'assigned' && closedQueue.data?.bids?.length === 0, closedQueue.data);

  const activeMine = await req('/deliveries/active/mine', { token: rider.data.token });
  check('rider sees the delivery in hand', activeMine.data?.delivery?._id === job._id, activeMine.data?.delivery?._id);

  const sos = await req('/safety/sos', {
    method: 'POST',
    token: rider.data.token,
    body: { deliveryId: job._id, note: 'Test SOS' },
  });
  check(
    'rider can raise an SOS on an active delivery',
    sos.status === 201 && String(sos.data?.sos?.delivery) === job._id,
    sos.data
  );

  const returnJob = await req('/deliveries', {
    method: 'POST',
    token: client.data.token,
    body: {
      title: 'Return trip near Avondale',
      parcelCategory: 'document',
      weightKg: 1,
      pickup: stop('Avondale corner shop, Harare, Zimbabwe', -17.801, 31.039),
      dropoff: stop('Mount Pleasant, Harare, Zimbabwe', -17.757, 31.047),
    },
  });
  const returnJobId = returnJob.data?.delivery?._id;

  const tightBefore = await req('/deliveries/nearby?lat=-17.83&lng=31.05&radiusKm=1', {
    token: rider.data.token,
  });
  check(
    'return-trip jobs stay hidden until the rider opts in',
    tightBefore.data?.returnTrip?.enabled === false &&
      !tightBefore.data?.deliveries?.some((row) => row._id === returnJobId),
    tightBefore.data?.returnTrip
  );

  const optedIn = await req('/auth/me', {
    method: 'PATCH',
    token: rider.data.token,
    body: { returnTripEnabled: true },
  });
  check('rider can opt into return trips', optedIn.data?.user?.returnTripEnabled === true, optedIn.data?.user);

  const tightAfter = await req('/deliveries/nearby?lat=-17.83&lng=31.05&radiusKm=1', {
    token: rider.data.token,
  });
  check(
    'return trip surfaces jobs near the drop-off',
    tightAfter.data?.returnTrip?.enabled === true &&
      tightAfter.data?.returnTrip?.activeDelivery?._id === job._id &&
      tightAfter.data?.deliveries?.some((row) => row._id === returnJobId),
    tightAfter.data?.returnTrip
  );

  const picked = await req(`/deliveries/${job._id}/status`, {
    method: 'POST',
    token: rider.data.token,
    body: { status: 'picked_up' },
  });
  check('rider marks the parcel picked up', picked.data?.delivery?.status === 'picked_up', picked.data?.delivery?.status);

  const photoUp = await req(`/deliveries/${job._id}/photos`, {
    method: 'POST',
    token: rider.data.token,
    body: { kind: 'pickup', dataUrl: photo },
  });
  check('pickup photo stored', photoUp.status === 201 && Boolean(photoUp.data?.photo?._id), photoUp.data);
  check('delivery exposes the photo id', Boolean(photoUp.data?.delivery?.pickupPhoto));

  const photoDown = await req(`/media/${photoUp.data.photo._id}`, { token: client.data.token, raw: true });
  check('client can fetch the proof photo', photoDown.status === 200 && photoDown.type?.startsWith('image/'), photoDown.type);

  const transit = await req(`/deliveries/${job._id}/status`, {
    method: 'POST',
    token: rider.data.token,
    body: { status: 'in_transit' },
  });
  check('rider starts the ride', transit.data?.delivery?.status === 'in_transit', transit.data?.delivery?.status);

  const location = await req(`/deliveries/${job._id}/location`, {
    method: 'POST',
    token: rider.data.token,
    body: { lat: -17.82, lng: 31.045 },
  });
  check('rider location ping accepted', location.status === 200, location.data);

  const tracked = await req(`/deliveries/${job._id}`, { token: client.data.token });
  check('client sees live tracking', tracked.data?.delivery?.tracking?.lat === -17.82, tracked.data?.delivery?.tracking);

  const noOtp = await req(`/deliveries/${job._id}/status`, {
    method: 'POST',
    token: rider.data.token,
    body: { status: 'delivered' },
  });
  check('completion without the handover code is refused', noOtp.status === 400 && noOtp.data?.error === 'BAD_OTP', noOtp.data);

  const done = await req(`/deliveries/${job._id}/status`, {
    method: 'POST',
    token: rider.data.token,
    body: { status: 'delivered', otp: accepted.data.delivery.otp },
  });
  check('delivery completes with the handover code', done.data?.delivery?.status === 'delivered', done.data?.delivery?.status);
  check('12% commission charged to the rider', done.data?.charging?.commission === 0.48, done.data?.charging);
  check('wallet reflects the commission', done.data?.wallet?.balance === 0.27, done.data?.wallet);

  const rate = await req(`/deliveries/${job._id}/rate`, {
    method: 'POST',
    token: client.data.token,
    body: { score: 4, comment: 'Quick and careful' },
  });
  check('client rates the rider', rate.data?.delivery?.rating?.score === 4, rate.data?.delivery?.rating);

  const rateAgain = await req(`/deliveries/${job._id}/rate`, {
    method: 'POST',
    token: client.data.token,
    body: { score: 5 },
  });
  check('double rating rejected', rateAgain.status === 409, rateAgain.data);

  const me = await req('/auth/me', { token: rider.data.token });
  check('rider rating count updated', me.data?.user?.ratingCount === 1, me.data?.user?.ratingCount);

  const riderRate = await req(`/deliveries/${job._id}/rate`, {
    method: 'POST',
    token: rider.data.token,
    body: { score: 5, comment: 'Easy handover' },
  });
  check(
    'rider rates the client after delivery',
    riderRate.data?.delivery?.clientRating?.score === 5,
    riderRate.data?.delivery?.clientRating
  );

  const clientMe = await req('/auth/me', { token: client.data.token });
  check('client rating updated from the rider', clientMe.data?.user?.ratingCount === 1, clientMe.data?.user?.ratingCount);

  const summary = await req('/wallet/summary', { token: rider.data.token });
  check(
    'earnings summary nets commission out of the completed fare',
    summary.data?.today?.trips >= 1 && summary.data?.week?.earnings === 3.52,
    summary.data?.week
  );
  check('earnings summary returns recent trips', summary.data?.recent?.[0]?.amount === 3.52, summary.data?.recent?.[0]);

  const wallet = await req('/wallet', { token: rider.data.token });
  const types = (wallet.data?.transactions || []).map((tx) => tx.type);
  check('ledger has no bid fee for the free bid', !types.includes('bid_fee'), types);
  check('ledger records the commission', types.includes('commission'), types);
  check('ledger has the unlock fee', types.includes('unlock_fee'), types);

  // Atomic overdraft guard: 4 unlocks drain a $1 wallet, the 5th must fail with 402.
  const cheapJobs = [];
  for (let index = 0; index < 4; index += 1) {
    const posted = await req('/deliveries', {
      method: 'POST',
      token: client.data.token,
      body: {
        title: `Light run ${index + 1}`,
        parcelCategory: 'document',
        weightKg: 2,
        pickup: stop(`Harare CBD pickup ${index + 1}, Harare, Zimbabwe`, -17.83, 31.05),
        dropoff: stop(`Belgravia drop ${index + 1}, Harare, Zimbabwe`, -17.81, 31.04),
      },
    });
    cheapJobs.push(posted.data.delivery._id);
  }

  let lastUnlock;
  for (const jobId of cheapJobs) {
    lastUnlock = await req(`/deliveries/${jobId}/unlock`, { method: 'POST', token: lightRider.data.token });
  }
  check('draining unlocks succeed until the wallet is empty', lastUnlock?.data?.wallet?.balance === 0, lastUnlock?.data?.wallet);

  const fifth = await req('/deliveries', {
    method: 'POST',
    token: client.data.token,
    body: {
      title: 'Fifth run',
      parcelCategory: 'document',
      weightKg: 2,
      pickup: stop('Harare CBD pickup 5, Harare, Zimbabwe', -17.83, 31.05),
      dropoff: stop('Belgravia drop 5, Harare, Zimbabwe', -17.81, 31.04),
    },
  });
  const overdraft = await req(`/deliveries/${fifth.data.delivery._id}/unlock`, { method: 'POST', token: lightRider.data.token });
  check('empty wallet blocks further spending', overdraft.status === 402 && overdraft.data?.error === 'INSUFFICIENT_BALANCE', overdraft.data);

  const fleetOwner = await req('/auth/register', {
    method: 'POST',
    body: {
      name: 'Test Fleet Owner',
      email: `fleet${stamp}@test.zw`,
      password: 'FleetOwnerPass1!',
      role: 'fleet_owner',
      fleetName: `Test Fleet ${stamp}`,
    },
  });
  check('fleet owner registers', fleetOwner.status === 201 && fleetOwner.data?.user?.role === 'fleet_owner', fleetOwner.data);
  const publicSuperAdmin = await req('/auth/register', {
    method: 'POST',
    body: {
      name: 'Public Super Admin Attempt',
      email: `superadmin${stamp}@test.zw`,
      password: 'FleetOwnerPass1!',
      role: 'superadmin',
    },
  });
  check('public registration cannot create super-admin accounts', publicSuperAdmin.status === 400, publicSuperAdmin.data);

  const unrelatedFleetDashboard = await req('/fleet/dashboard', { token: client.data.token });
  check('clients cannot access fleet dashboards', unrelatedFleetDashboard.status === 403, unrelatedFleetDashboard.data);
  const nonSuperAdminOverview = await req('/admin/overview', { token: fleetOwner.data?.token });
  check('fleet owners cannot access the super-admin overview', nonSuperAdminOverview.status === 403, nonSuperAdminOverview.data);

  const bike = await req('/fleet/bikes', {
    method: 'POST',
    token: fleetOwner.data?.token,
    body: {
      label: `Test motorcycle ${stamp}`,
      registration: `TST${stamp}`.slice(-30),
      vehicleType: 'motorcycle',
      carrierCapacityKg: 8,
      hasInsulatedBox: true,
    },
  });
  check('fleet owner adds a bike', bike.status === 201 && bike.data?.vehicle?.isActive, bike.data);

  const invitation = await req('/fleet/invitations', {
    method: 'POST',
    token: fleetOwner.data?.token,
    body: {
      name: 'Test Fleet Rider',
      email: `fleetrider${stamp}@test.zw`,
      phone: '0775550101',
      vehicleId: bike.data?.vehicle?._id,
    },
  });
  const invitationPath = invitation.data?.invitation?.inviteUrl
    ? new URL(invitation.data.invitation.inviteUrl, 'http://localhost').pathname
    : '';
  const invitationToken = invitationPath.split('/').pop();
  check('fleet owner creates a rider invitation', invitation.status === 201 && Boolean(invitationToken), invitation.data);

  const invitationPreview = await req(`/fleet/invitations/${invitationToken}`);
  check(
    'one-time invitation preview exposes assigned fleet and bike',
    invitationPreview.status === 200 &&
      invitationPreview.data?.invitation?.fleetName === `Test Fleet ${stamp}` &&
      invitationPreview.data?.invitation?.vehicle?.label === `Test motorcycle ${stamp}`,
    invitationPreview.data
  );

  const fleetRider = await req(`/fleet/invitations/${invitationToken}/accept`, {
    method: 'POST',
    body: { password: `FleetRiderPass-${stamp}!` },
  });
  check(
    'invited rider creates an account and assigned bike profile',
    fleetRider.status === 201 &&
      fleetRider.data?.user?.role === 'rider' &&
      String(fleetRider.data.user.fleetVehicle) === String(bike.data?.vehicle?._id) &&
      fleetRider.data.user.carrierCapacityKg === 8 &&
      fleetRider.data.user.hasInsulatedBox,
    fleetRider.data
  );

  const duplicateInvitation = await req(`/fleet/invitations/${invitationToken}/accept`, {
    method: 'POST',
    body: { password: `FleetRiderPass-${stamp}!` },
  });
  check('accepted rider invitations cannot be reused', duplicateInvitation.status === 404, duplicateInvitation.data);

  const availableFleetRider = await req('/auth/me', {
    method: 'PATCH',
    token: fleetRider.data?.token,
    body: { isAvailable: true },
  });
  check('invited rider can sign in and set availability', availableFleetRider.status === 200 && availableFleetRider.data?.user?.isAvailable, availableFleetRider.data);

  const fleetJob = await req('/deliveries', {
    method: 'POST',
    token: client.data.token,
    body: {
      title: `Fleet test delivery ${stamp}`,
      parcelCategory: 'document',
      weightKg: 1,
      pickup: stop('Harare CBD fleet test pickup', -17.83, 31.05),
      dropoff: stop('Belgravia fleet test dropoff', -17.81, 31.04),
    },
  });
  const fleetJobId = fleetJob.data?.delivery?._id;
  check('client posts a fleet test delivery', fleetJob.status === 201 && Boolean(fleetJobId), fleetJob.data);

  const fleetBid = await req(`/deliveries/${fleetJobId}/bids`, {
    method: 'POST',
    token: fleetRider.data?.token,
    body: { amount: 3, etaMinutes: 20 },
  });
  check('fleet rider submits an offer', fleetBid.status === 201, fleetBid.data);

  const clientNotifications = await req('/notifications', { token: client.data.token });
  check(
    'client receives persisted notification for a new rider bid',
    clientNotifications.status === 200 && clientNotifications.data?.notifications?.some((item) => item.type === 'new_bid'),
    clientNotifications.data
  );

  const acceptedFleetBid = await req(`/deliveries/${fleetJobId}/bids/${fleetBid.data?.bid?._id}/accept`, {
    method: 'POST',
    token: client.data.token,
  });
  check('client accepts fleet rider offer', acceptedFleetBid.status === 200 && acceptedFleetBid.data?.delivery?.status === 'assigned', acceptedFleetBid.data);

  const riderNotifications = await req('/notifications', { token: fleetRider.data?.token });
  check(
    'fleet rider receives persisted offer notification',
    riderNotifications.status === 200 && riderNotifications.data?.notifications?.some((item) => item.type === 'offer_accepted'),
    riderNotifications.data
  );

  const blockedDeactivation = await req(`/fleet/riders/${fleetRider.data?.user?._id}`, {
    method: 'PATCH',
    token: fleetOwner.data?.token,
    body: { active: false },
  });
  check(
    'fleet owner cannot deactivate a rider with an active delivery',
    blockedDeactivation.status === 409 && blockedDeactivation.data?.error === 'RIDER_ON_DELIVERY',
    blockedDeactivation.data
  );

  const fleetPickup = await req(`/deliveries/${fleetJobId}/status`, {
    method: 'POST',
    token: fleetRider.data?.token,
    body: { status: 'picked_up' },
  });
  check('fleet rider advances delivery to picked up', fleetPickup.data?.delivery?.status === 'picked_up', fleetPickup.data);
  const fleetTransit = await req(`/deliveries/${fleetJobId}/status`, {
    method: 'POST',
    token: fleetRider.data?.token,
    body: { status: 'in_transit' },
  });
  check('fleet rider advances delivery in transit', fleetTransit.data?.delivery?.status === 'in_transit', fleetTransit.data);
  const fleetComplete = await req(`/deliveries/${fleetJobId}/status`, {
    method: 'POST',
    token: fleetRider.data?.token,
    body: { status: 'delivered', otp: acceptedFleetBid.data?.delivery?.otp },
  });
  check('fleet rider completes delivery with handover code', fleetComplete.data?.delivery?.status === 'delivered', fleetComplete.data);

  const fleetDashboard = await req('/fleet/dashboard', { token: fleetOwner.data?.token });
  const fleetRiderActivity = fleetDashboard.data?.riders?.find(
    (item) => String(item._id) === String(fleetRider.data?.user?._id)
  );
  check(
    'fleet dashboard reports its bike, rider, and completed delivery',
    fleetDashboard.status === 200 &&
      fleetDashboard.data?.stats?.totalBikes === 1 &&
      fleetRiderActivity?.activity?.completed === 1,
    fleetDashboard.data?.stats
  );

  const deactivated = await req(`/fleet/riders/${fleetRider.data?.user?._id}`, {
    method: 'PATCH',
    token: fleetOwner.data?.token,
    body: { active: false },
  });
  check('fleet owner can deactivate an idle rider', deactivated.status === 200 && deactivated.data?.rider?.fleetStatus === 'inactive', deactivated.data);
  const deactivatedLogin = await req('/auth/login', {
    method: 'POST',
    body: { email: `fleetrider${stamp}@test.zw`, password: `FleetRiderPass-${stamp}!` },
  });
  check(
    'deactivated rider cannot sign in while history is retained',
    deactivatedLogin.status === 403 && deactivatedLogin.data?.error === 'FLEET_DEACTIVATED',
    deactivatedLogin.data
  );
  const deactivatedAccess = await req('/auth/me', { token: fleetRider.data?.token });
  check(
    'deactivated rider access tokens stop working',
    [401, 403].includes(deactivatedAccess.status),
    deactivatedAccess.data
  );
  const preservedActivity = await req('/fleet/dashboard', { token: fleetOwner.data?.token });
  const preservedRider = preservedActivity.data?.riders?.find(
    (item) => String(item._id) === String(fleetRider.data?.user?._id)
  );
  check(
    'deactivated rider activity remains visible to the fleet owner',
    preservedRider?.fleetStatus === 'inactive' && preservedRider?.activity?.completed === 1,
    preservedRider?.activity
  );

  const refreshedClient = await req('/auth/refresh', {
    method: 'POST',
    body: { refreshToken: client.data?.refreshToken },
  });
  check('client session refresh keeps the user signed in', refreshedClient.status === 200 && refreshedClient.data?.user?.role === 'client', refreshedClient.data);
  const signedOutClient = await req('/auth/logout', {
    method: 'POST',
    body: { refreshToken: client.data?.refreshToken },
  });
  const revokedClientSession = await req('/auth/refresh', {
    method: 'POST',
    body: { refreshToken: client.data?.refreshToken },
  });
  check('client sign-out revokes refresh session', signedOutClient.status === 200 && revokedClientSession.status === 401, revokedClientSession.data);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
};

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
