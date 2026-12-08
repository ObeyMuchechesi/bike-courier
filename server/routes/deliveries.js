const express = require('express');
const mongoose = require('mongoose');
const DeliveryRequest = require('../models/DeliveryRequest');
const Bid = require('../models/Bid');
const User = require('../models/User');
const Unlock = require('../models/Unlock');
const Media = require('../models/Media');
const wallet = require('../services/wallet');
const geo = require('../services/geo');
const routing = require('../services/routing');
const otp = require('../services/otp');
const { CATEGORIES, calculateFare } = require('../services/pricing');
const marketplacePricing = require('../services/marketplacePricing');
const Fleet = require('../models/Fleet');
const { notifyUsers } = require('../services/notifications');
const { fees } = require('../config/fees');
const { auth } = require('../middleware/auth');
const { toAmount, round2, normalizePhone } = require('../services/money');
const { isVerifiedRider } = require('../services/riderVerification');
const { deliveryWeight, isWeightHidden } = require('../services/deliveryWeight');

const router = express.Router();

const MAX_WEIGHT_KG = DeliveryRequest.MAX_WEIGHT_KG;
const MAX_PHOTO_BYTES = 400 * 1024;
const MAX_LIVE_LOCATION_AGE_MS = 2 * 60 * 1000;
const RETURN_TRIP_KM = 3;
const BID_SLIDE_SECONDS = 30;
const BID_WINDOW_MS = 15 * 60 * 1000;
const RIDER_NOTIFICATION_MAX_RADIUS_KM = 50;
const RECENT_RIDER_LOCATION_MS = 15 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_LOCK_MS = 5 * 60 * 1000;
const URGENCY_LEVELS = ['standard', 'urgent', 'express'];
let lastBidExpiryCheck = 0;

const fail = (status, code, message) => {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
};

const requireVerifiedRider = (user) => {
  if (!isVerifiedRider(user)) {
    throw fail(403, 'RIDER_VERIFICATION_REQUIRED', 'Complete rider verification before viewing or bidding on jobs.');
  }
};

const isBiddingOpen = (delivery, now = Date.now()) => {
  const deadline = delivery.biddingEndsAt
    ? new Date(delivery.biddingEndsAt).getTime()
    : new Date(delivery.createdAt).getTime() + BID_WINDOW_MS;
  return Number.isFinite(deadline) && deadline > now;
};

const expireBiddingRequests = async () => {
  const nowMs = Date.now();
  if (nowMs - lastBidExpiryCheck < 30000) return;
  lastBidExpiryCheck = nowMs;

  const now = new Date(nowMs);
  const cutoff = new Date(nowMs - BID_WINDOW_MS);
  const expired = await DeliveryRequest.find({
    status: 'bidding',
    $or: [
      { biddingEndsAt: { $lte: now } },
      { biddingEndsAt: { $exists: false }, createdAt: { $lte: cutoff } },
    ],
  }).select('_id').lean();
  if (!expired.length) return;

  const ids = expired.map((delivery) => delivery._id);
  await DeliveryRequest.updateMany(
    { _id: { $in: ids }, status: 'bidding' },
    { $set: { status: 'expired', expiredAt: now } }
  );
  await Bid.updateMany(
    { deliveryRequest: { $in: ids }, status: 'pending' },
    { $set: { status: 'rejected' } }
  );
};

const expireDeliveryIfNeeded = async (delivery) => {
  if (delivery.status !== 'bidding' || isBiddingOpen(delivery)) return false;
  const now = new Date();
  const expired = await DeliveryRequest.findOneAndUpdate(
    { _id: delivery._id, status: 'bidding' },
    { $set: { status: 'expired', expiredAt: now } },
    { new: true }
  );
  if (!expired) return delivery.status !== 'bidding';
  await Bid.updateMany(
    { deliveryRequest: delivery._id, status: 'pending' },
    { $set: { status: 'rejected' } }
  );
  delivery.status = 'expired';
  delivery.expiredAt = now;
  return true;
};

const parsePoint = (value) => {
  const lat = Number(value?.lat);
  const lng = Number(value?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return [lng, lat];
};

const parseStop = (value, label) => {
  const address = String(value?.address || '').trim();
  const coordinates = parsePoint(value?.coordinates || value);
  const contactPhone = normalizePhone(value?.contactPhone);
  if (address.length < 5) throw fail(400, 'BAD_ADDRESS', `Enter the ${label} address.`);
  if (!coordinates) {
    throw fail(400, 'BAD_COORDINATES', `Pick the ${label} address from the search results so riders can see it on the map.`);
  }
  if (contactPhone.length < 10) {
    throw fail(400, 'BAD_CONTACT_PHONE', `Enter a phone number for the ${label} contact.`);
  }
  return {
    address,
    coordinates,
    contactName: String(value?.contactName || '').trim() || undefined,
    contactPhone,
  };
};

const parseDimensions = (value) => {
  if (!value) return undefined;
  const dims = {};
  const keys = [
    ['lengthCm', 'length'],
    ['widthCm', 'width'],
    ['heightCm', 'height'],
  ];
  for (const [field, label] of keys) {
    if (value[field] === undefined || value[field] === null || value[field] === '') continue;
    const size = Number(value[field]);
    if (!Number.isFinite(size) || size < 1 || size > 200) {
      throw fail(400, 'BAD_DIMENSIONS', `Enter the ${label} in centimetres (1–200).`);
    }
    dims[field] = Math.round(size);
  }
  return Object.keys(dims).length ? dims : undefined;
};

const bidView = (bid) => {
  if (!bid) return null;
  const presentedAt = bid.presentedAt || null;
  const canReshow =
    bid.status === 'pending' &&
    !bid.skipped &&
    !bid.reshowCount &&
    (bid.viewedCount || 0) > 0 &&
    presentedAt &&
    Date.now() - new Date(presentedAt).getTime() >= BID_SLIDE_SECONDS * 1000;
  return {
    _id: bid._id,
    amount: bid.amount,
    etaMinutes: bid.etaMinutes ?? null,
    status: bid.status,
    presentedAt,
    viewedCount: bid.viewedCount || 0,
    reshowCount: bid.reshowCount || 0,
    requeuedAt: bid.requeuedAt || null,
    canReshow: Boolean(canReshow),
  };
};

const clientBid = async (deliveryId, bidId, clientId) => {
  const job = await DeliveryRequest.findOne({ _id: deliveryId, client: clientId });
  if (!job) throw fail(404, 'NOT_FOUND', 'That delivery no longer exists.');
  if (await expireDeliveryIfNeeded(job)) throw fail(409, 'BIDDING_CLOSED', 'Bidding has closed on this delivery.');
  if (job.status !== 'bidding' || !isBiddingOpen(job)) {
    throw fail(409, 'BIDDING_CLOSED', 'This delivery is no longer taking offers.');
  }
  const bid = await Bid.findOne({ _id: bidId, deliveryRequest: deliveryId, status: 'pending' });
  if (!bid) throw fail(404, 'NOT_FOUND', 'That bid is no longer available.');
  return bid;
};

const notifyEligibleRidersOfDelivery = async (delivery) => {
  const capacityFilter = [
    { carrierCapacityKg: { $gte: delivery.weightKg } },
    { carrierCapacityKg: { $exists: false } },
  ];
  const riders = await User.find({
    role: 'rider',
    isAvailable: true,
    isBlocked: { $ne: true },
    fleetStatus: { $ne: 'inactive' },
    'riderVerification.status': 'verified',
    $and: [
      { $or: capacityFilter },
      ...(delivery.requiresInsulatedBag ? [{ hasInsulatedBox: true }] : []),
    ],
  })
    .select('_id location lastLocationUpdate')
    .lean();

  const pickup = delivery.pickup.coordinates;
  const now = Date.now();
  const recipients = riders.filter((rider) => {
    const locationTime = rider.lastLocationUpdate ? new Date(rider.lastLocationUpdate).getTime() : 0;
    const recent = now - locationTime >= 0 && now - locationTime < RECENT_RIDER_LOCATION_MS;
    const coordinates = rider.location?.coordinates;
    if (!recent || !Array.isArray(coordinates) || coordinates.length !== 2) return true;
    const distance = geo.haversineKm(coordinates, pickup);
    return distance == null || distance <= RIDER_NOTIFICATION_MAX_RADIUS_KM;
  });

  await notifyUsers(
    recipients.map((rider) => rider._id),
    {
      type: 'new_delivery',
      title: 'New delivery available',
      body: `A ${delivery.parcelCategory} delivery was posted in ${DeliveryRequest.areaOf(delivery.pickup.address)}. Tap to review and bid.`,
      url: `/rider/jobs/${delivery._id}`,
      data: { deliveryId: String(delivery._id) },
    }
  );
};

/** Riders only see exact addresses after spending an unlock. */
const unlockedFor = async (riderId, deliveryIds) => {
  if (!riderId || !deliveryIds.length) return new Set();
  const rows = await Unlock.find({ rider: riderId, deliveryRequest: { $in: deliveryIds } }).select(
    'deliveryRequest'
  );
  return new Set(rows.map((row) => String(row.deliveryRequest)));
};

// Distance-based starting fare quote, before posting.
router.get('/quote', auth('client'), async (req, res, next) => {
  try {
    const from = parsePoint({ lat: req.query.pickupLat, lng: req.query.pickupLng });
    const to = parsePoint({ lat: req.query.dropoffLat, lng: req.query.dropoffLng });
    if (!from || !to) throw fail(400, 'BAD_COORDINATES', 'Pick both addresses before asking for a quote.');
    const category = CATEGORIES.includes(String(req.query.category)) ? String(req.query.category) : 'small_parcel';
    const urgency = String(req.query.urgency || 'standard');
    if (!URGENCY_LEVELS.includes(urgency)) {
      throw fail(400, 'BAD_URGENCY', 'Choose a valid delivery urgency.');
    }
    const route = await routing.route(from, to);
    const pricing = await marketplacePricing.getPricing();
    const fare = calculateFare(route.distanceKm, urgency, pricing);
    res.json({
      category,
      urgency,
      distanceKm: route.distanceKm,
      minutes: route.minutes,
      source: route.source,
      ...fare,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/bids/:bidId/decline', auth('client'), async (req, res, next) => {
  try {
    const bid = await clientBid(req.params.id, req.params.bidId, req.user._id);
    const declined = await Bid.findOneAndUpdate(
      { _id: bid._id, deliveryRequest: req.params.id, status: 'pending' },
      { $set: { status: 'rejected', skipped: true } },
      { new: true }
    );
    if (!declined) throw fail(409, 'BID_CHANGED', 'That bid is no longer available.');
    await DeliveryRequest.updateOne(
      { _id: req.params.id, bidCount: { $gt: 0 } },
      { $inc: { bidCount: -1 } }
    );
    await notifyUsers([declined.rider], {
      type: 'bid_declined',
      title: 'Client passed on your offer',
      body: 'The client declined your offer. You can continue browsing other deliveries.',
      url: `/rider/jobs/${req.params.id}`,
      data: { deliveryId: String(req.params.id), bidId: String(declined._id) },
    });
    res.json({ bid: { _id: declined._id, status: declined.status } });
  } catch (err) {
    next(err);
  }
});

// Post a delivery (clients).
router.post('/', auth('client'), async (req, res, next) => {
  try {
    const {
      title,
      description,
      parcelCategory,
      weightKg,
      dimensions,
      isFragile,
      requiresInsulatedBag,
      urgency,
      foodOrderMode,
      foodOutletName,
      foodItems,
    } =
      req.body || {};
    const { pickup, dropoff } = req.body || {};

    const cleanTitle = String(title || '').trim();
    if (cleanTitle.length < 3) throw fail(400, 'BAD_TITLE', 'Give the delivery a short title.');

    const category = String(parcelCategory || '');
    if (!CATEGORIES.includes(category)) {
      throw fail(400, 'BAD_CATEGORY', 'Choose what you are sending.');
    }
    const urgencyLevel = String(urgency || 'standard');
    if (!URGENCY_LEVELS.includes(urgencyLevel)) {
      throw fail(400, 'BAD_URGENCY', 'Choose a valid delivery urgency.');
    }

    const weightIsFixed = isWeightHidden(category);
    const weight = deliveryWeight(category, weightKg);
    if (!weightIsFixed && (!Number.isFinite(weight) || weight <= 0)) {
      throw fail(400, 'BAD_WEIGHT', 'Enter the parcel weight in kilograms.');
    }
    if (weight > MAX_WEIGHT_KG) {
      throw fail(400, 'TOO_HEAVY', `Bikes carry up to ${MAX_WEIGHT_KG} kg. Split the load or use a van.`);
    }

    const from = parseStop(pickup, 'pickup');
    const to = parseStop(dropoff, 'dropoff');
    const dims = parseDimensions(dimensions);
    const outletName = String(foodOutletName || '').trim();
    const items = String(foodItems || '').trim();
    const orderMode = String(foodOrderMode || 'ready_pickup');
    if (category === 'food') {
      if (!['ready_pickup', 'rider_purchase'].includes(orderMode)) {
        throw fail(400, 'BAD_FOOD_ORDER_MODE', 'Choose a valid food order type.');
      }
      if (outletName.length < 2) throw fail(400, 'FOOD_OUTLET_REQUIRED', 'Choose or enter a food outlet.');
      if (orderMode === 'rider_purchase' && items.length < 2) {
        throw fail(400, 'FOOD_ITEMS_REQUIRED', 'List the food items the rider should buy.');
      }
    }
    const insulated = Boolean(requiresInsulatedBag) || category === 'food';

    const route = await routing.route(from.coordinates, to.coordinates);
    const pricing = await marketplacePricing.getPricing();
    const fare = calculateFare(route.distanceKm, urgencyLevel, pricing);

    const delivery = await DeliveryRequest.create({
      client: req.user._id,
      title: cleanTitle,
      description: String(description || '').trim().slice(0, 1000),
      parcelCategory: category,
      urgency: urgencyLevel,
      startingFare: fare.startingFare,
      foodOrderMode: category === 'food' ? orderMode : 'ready_pickup',
      foodOutletName: category === 'food' ? outletName : undefined,
      foodItems: category === 'food' ? items : undefined,
      weightKg: round2(weight),
      dimensions: dims,
      isFragile: Boolean(isFragile) || category === 'fragile' || category === 'electronics',
      requiresInsulatedBag: insulated,
      pickup: from,
      dropoff: to,
      distanceKm: route.distanceKm,
      estimatedMinutes: route.minutes,
      distanceSource: route.source,
      status: 'bidding',
      biddingEndsAt: new Date(Date.now() + BID_WINDOW_MS),
    });

    await delivery.populate('client', 'name rating phone');
    await notifyEligibleRidersOfDelivery(delivery);
    res.status(201).json({
      delivery: delivery.toPublic({ viewer: req.user }),
      pricing: fare,
    });
  } catch (err) {
    next(err);
  }
});

// Job feed: bidding jobs the rider can actually carry, near the rider.
router.get('/nearby', auth('rider'), async (req, res, next) => {
  try {
    requireVerifiedRider(req.user);
    await expireBiddingRequests();
    const point = parsePoint(req.query);
    const radius = Math.min(50, Math.max(1, Number(req.query.radiusKm) || fees().defaultRadiusKm));
    const rider = req.user;
    const capacity = rider.carrierCapacityKg || 5;

    const now = new Date();
    const live = {
      status: 'bidding',
      $or: [
        { biddingEndsAt: { $gt: now } },
        { biddingEndsAt: { $exists: false }, createdAt: { $gt: new Date(now.getTime() - BID_WINDOW_MS) } },
      ],
    };
    const capable = [
      { $or: [{ weightKg: { $exists: false } }, { weightKg: { $lte: capacity } }] },
    ];
    if (!rider.hasInsulatedBox) {
      capable.push({ $or: [{ requiresInsulatedBag: { $ne: true } }, { requiresInsulatedBag: { $exists: false } }] });
    }

    const near = point
      ? {
          'pickup.coordinates': {
            $near: { $geometry: { type: 'Point', coordinates: point }, $maxDistance: radius * 1000 },
          },
        }
      : {};

    const base = { $and: [live, ...capable] };

    // Return-trip matching: while a delivery is in hand, also show pickups near its drop-off.
    const active = rider.returnTripEnabled
      ? await DeliveryRequest.findOne({
          assignedRider: rider._id,
          status: { $in: ['assigned', 'picked_up', 'in_transit'] },
        })
          .sort({ updatedAt: -1 })
          .select('title dropoff')
      : null;

    let jobs = point
      ? await DeliveryRequest.find({ ...base, ...near })
          .populate('client', 'name rating phone')
          .limit(60)
      : await DeliveryRequest.find(base)
          .populate('client', 'name rating phone')
          .sort({ createdAt: -1 })
          .limit(60);

    if (active?.dropoff?.coordinates?.length === 2) {
      const seen = new Set(jobs.map((job) => String(job._id)));
      const extras = await DeliveryRequest.find({
        ...base,
        _id: { $nin: [...seen] },
        'pickup.coordinates': {
          $near: {
            $geometry: { type: 'Point', coordinates: active.dropoff.coordinates },
            $maxDistance: RETURN_TRIP_KM * 1000,
          },
        },
      })
        .populate('client', 'name rating phone')
        .limit(20);
      jobs = jobs.concat(extras.filter((job) => !seen.has(String(job._id))));
    }

    const ids = jobs.map((job) => job._id);
    const [unlocked, myBids] = await Promise.all([
      unlockedFor(rider._id, ids),
      Bid.find({ rider: rider._id, deliveryRequest: { $in: ids } }).select(
        'deliveryRequest amount etaMinutes status presentedAt viewedCount reshowCount requeuedAt skipped'
      ),
    ]);
    const bidByJob = new Map(myBids.map((bid) => [String(bid.deliveryRequest), bid]));

    res.json({
      radiusKm: radius,
      located: Boolean(point),
      capability: { capacityKg: capacity, hasInsulatedBox: Boolean(rider.hasInsulatedBox) },
      returnTrip: {
        enabled: Boolean(rider.returnTripEnabled),
        detourKm: RETURN_TRIP_KM,
        activeDelivery: active
          ? { _id: active._id, title: active.title, area: DeliveryRequest.areaOf(active.dropoff.address) }
          : null,
      },
      deliveries: jobs.map((job) => ({
        ...job.toPublic({ unlocked: unlocked.has(String(job._id)), viewer: rider }),
        distanceFromRiderKm: point ? geo.haversineKm(point, job.pickup.coordinates) : null,
        myBid: bidView(bidByJob.get(String(job._id))),
      })),
    });
  } catch (err) {
    next(err);
  }
});

// The delivery the rider is working on right now (for the "continue delivery" card).
router.get('/active/mine', auth('rider'), async (req, res, next) => {
  try {
    const job = await DeliveryRequest.findOne({
      assignedRider: req.user._id,
      status: { $in: ['assigned', 'picked_up', 'in_transit'] },
    })
      .sort({ updatedAt: -1 })
      .populate('client', 'name rating phone');

    res.json({ delivery: job ? job.toPublic({ viewer: req.user }) : null });
  } catch (err) {
    next(err);
  }
});

// My deliveries (client: posted; rider: bid on or assigned; admin: recent).
router.get('/', auth(), async (req, res, next) => {
  try {
    await expireBiddingRequests();
    const user = req.user;
    let filter = {};

    if (user.role === 'client') filter = { client: user._id };
    if (user.role === 'admin') filter = {};
    if (user.role === 'rider') {
      const myBids = await Bid.find({ rider: user._id }).select('deliveryRequest');
      filter = {
        $or: [
          { assignedRider: user._id },
          { _id: { $in: myBids.map((bid) => bid.deliveryRequest) } },
        ],
      };
    }

    if (req.query.status) filter = { ...filter, status: req.query.status };

    const jobs = await DeliveryRequest.find(filter)
      .populate('client', 'name rating phone')
      .sort({ createdAt: -1 })
      .limit(100);

    const ids = jobs.map((job) => job._id);
    const [unlocked, myBids] = await Promise.all([
      unlockedFor(user.role === 'rider' ? user._id : null, ids),
      Bid.find({ rider: user._id, deliveryRequest: { $in: ids } }).select(
        'deliveryRequest amount etaMinutes status'
      ),
    ]);
    const bidByJob = new Map(myBids.map((bid) => [String(bid.deliveryRequest), bid]));
    const isClient = user.role === 'client';

    res.json({
      deliveries: jobs.map((job) => ({
        ...job.toPublic({ unlocked: unlocked.has(String(job._id)), viewer: user }),
        myBid: bidView(bidByJob.get(String(job._id))),
        bidsVisible: isClient && job.bidCount > 0,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', auth(), async (req, res, next) => {
  try {
    await expireBiddingRequests();
    const job = await DeliveryRequest.findById(req.params.id)
      .populate('client', 'name rating phone')
      .populate(
        'assignedRider',
        'name phone vehicleType rating totalDeliveries riderVerification.status riderVerification.profilePhoto riderVerification.vehicleRegistration riderVerification.bikeFeatures'
      );
    if (!job) throw fail(404, 'NOT_FOUND', 'That delivery no longer exists.');
    await expireDeliveryIfNeeded(job);

    const user = req.user;
    const isOwner = String(job.client?._id) === String(user._id);
    const isRider = user.role === 'rider';
    const isAssigned = job.assignedRider && String(job.assignedRider?._id || job.assignedRider) === String(user._id);
    if (!isOwner && user.role !== 'admin' && !isRider) {
      throw fail(403, 'FORBIDDEN', 'You cannot view this delivery.');
    }
    if (isRider && job.status !== 'bidding' && !isAssigned) {
      throw fail(403, 'FORBIDDEN', 'Bidding has closed on this delivery.');
    }
    if (isRider && job.status === 'bidding') requireVerifiedRider(user);

    const unlocked = (await unlockedFor(isRider ? user._id : null, [job._id])).has(String(job._id));
    const myBid = isRider ? await Bid.findOne({ deliveryRequest: job._id, rider: user._id }) : null;
    const publicDelivery = job.toPublic({ unlocked, viewer: user });
    if (publicDelivery.startingFare == null) {
      const pricing = await marketplacePricing.getPricing();
      publicDelivery.startingFare = calculateFare(
        job.distanceKm,
        job.urgency || 'standard',
        pricing
      ).startingFare;
    }

    res.json({
      delivery: publicDelivery,
      myBid: bidView(myBid),
    });
  } catch (err) {
    next(err);
  }
});

// Route geometry is only available to the delivery owner and assigned rider.
router.get('/:id/route', auth('client', 'rider'), async (req, res, next) => {
  try {
    const job = await DeliveryRequest.findById(req.params.id);
    if (!job) throw fail(404, 'NOT_FOUND', 'That delivery no longer exists.');

    const clientIsOwner = req.user.role === 'client' && String(job.client) === String(req.user._id);
    const riderIsAssigned =
      req.user.role === 'rider' && String(job.assignedRider || '') === String(req.user._id);
    if (!clientIsOwner && !riderIsAssigned) {
      throw fail(403, 'FORBIDDEN', 'Only the client or assigned rider can view this route.');
    }
    if (!['assigned', 'picked_up', 'in_transit', 'delivered'].includes(job.status)) {
      throw fail(409, 'NOT_ACTIVE', 'Route navigation is available after a rider is assigned.');
    }

    let from = job.pickup.coordinates;
    let to = job.dropoff.coordinates;
    let destination = 'dropoff';

    if (riderIsAssigned && job.status !== 'delivered') {
      const lastLocation = job.lastRiderLocation;
      const lastLocationAge = lastLocation?.at ? Date.now() - new Date(lastLocation.at).getTime() : Infinity;
      from =
        parsePoint(req.query) ||
        (lastLocation?.coordinates?.length === 2 &&
        lastLocationAge >= 0 &&
        lastLocationAge <= MAX_LIVE_LOCATION_AGE_MS
          ? lastLocation.coordinates
          : null);
      if (!from) throw fail(409, 'LOCATION_REQUIRED', 'Share your location to plan a live route.');
      if (job.status === 'assigned') {
        to = job.pickup.coordinates;
        destination = 'pickup';
      }
    }

    const route = await routing.navigationRoute(from, to);
    res.json({ route: { ...route, destination } });
  } catch (err) {
    next(err);
  }
});

// Clients edit or cancel a delivery while it is still taking bids.
router.patch('/:id', auth('client'), async (req, res, next) => {
  let session;
  try {
    const job = await DeliveryRequest.findOne({ _id: req.params.id, client: req.user._id });
    if (!job) throw fail(404, 'NOT_FOUND', 'That delivery no longer exists.');
    await expireDeliveryIfNeeded(job);

    if (req.body.status === 'cancelled') {
      if (!['bidding', 'assigned'].includes(job.status)) {
        throw fail(409, 'LOCKED', 'A delivery can only be cancelled before the rider picks it up.');
      }
      session = await mongoose.startSession();
      let activeBids = [];
      let cancelled;
      await session.withTransaction(async () => {
        activeBids = await Bid.find({
          deliveryRequest: job._id,
          status: { $in: ['pending', 'accepted'] },
        })
          .select('rider')
          .session(session);
        cancelled = await DeliveryRequest.findOneAndUpdate(
          { _id: job._id, client: req.user._id, status: { $in: ['bidding', 'assigned'] } },
          {
            $set: {
              status: 'cancelled',
              cancelledAt: new Date(),
              lastRiderLocation: null,
              bidCount: 0,
            },
          },
          { new: true, session }
        );
        if (!cancelled) {
          throw fail(409, 'DELIVERY_CHANGED', 'This delivery changed. Refresh and try again.');
        }
        await Bid.updateMany(
          { deliveryRequest: job._id, status: { $in: ['pending', 'accepted'] } },
          { $set: { status: 'rejected' } },
          { session }
        );
      });
      await notifyUsers(activeBids.map((bid) => bid.rider), {
        type: 'delivery_cancelled',
        title: 'Delivery cancelled',
        body: `The client cancelled "${job.title}" before pickup.`,
        url: `/rider/jobs/${job._id}`,
        data: { deliveryId: String(job._id) },
      });
      await cancelled.populate('client', 'name rating phone');
      return res.json({ delivery: cancelled.toPublic({ viewer: req.user }) });
    }

    if (job.status !== 'bidding') {
      throw fail(409, 'LOCKED', 'Only deliveries still taking bids can be changed.');
    }
    throw fail(400, 'BAD_UPDATE', 'Choose a supported delivery action.');
  } catch (err) {
    next(err);
  } finally {
    if (session) await session.endSession();
  }
});

// Pay to reveal the exact addresses and contact numbers.
router.post('/:id/unlock', auth('rider'), async (req, res, next) => {
  try {
    requireVerifiedRider(req.user);
    const job = await DeliveryRequest.findById(req.params.id).populate('client', 'name rating phone');
    if (!job) throw fail(404, 'NOT_FOUND', 'That delivery no longer exists.');
    await expireDeliveryIfNeeded(job);
    if (!['bidding', 'assigned'].includes(job.status)) {
      throw fail(409, 'CLOSED', 'This delivery is no longer open.');
    }

    const fee = fees().unlock;
    let unlocked = true;

    if (!(await Unlock.exists({ deliveryRequest: job._id, rider: req.user._id }))) {
      if (fee > 0) {
        await wallet.debit(req.user._id, fee, 'unlock_fee', {
          reference: String(job._id),
          description: `Unlocked addresses for "${job.title}"`,
        });
      }
      try {
        await Unlock.create({ deliveryRequest: job._id, rider: req.user._id, fee });
      } catch (err) {
        if (err.code === 11000) {
          if (fee > 0) {
            await wallet.credit(req.user._id, fee, 'refund', {
              reference: String(job._id),
              description: 'Unlock was already paid',
            });
          }
        } else {
          if (fee > 0) {
            await wallet.credit(req.user._id, fee, 'refund', {
              reference: String(job._id),
              description: 'Unlock could not be saved',
            });
          }
          unlocked = false;
          throw err;
        }
      }
    }

    const balance = await wallet.balanceOf(req.user._id);
    res.json({
      delivery: job.toPublic({ unlocked, viewer: req.user }),
      wallet: { balance },
    });
  } catch (err) {
    next(err);
  }
});

// Place a bid. New riders get their first bids free; after that the fee is debited first.
router.post('/:id/bids', auth('rider'), async (req, res, next) => {
  try {
    requireVerifiedRider(req.user);
    if (!req.user.isAvailable) {
      throw fail(409, 'RIDER_OFFLINE', 'Go online before sending an offer.');
    }
    const job = await DeliveryRequest.findById(req.params.id);
    if (!job) throw fail(404, 'NOT_FOUND', 'That delivery no longer exists.');
    await expireDeliveryIfNeeded(job);
    if (job.status !== 'bidding') {
      throw fail(409, 'BIDDING_CLOSED', 'Bidding has closed on this delivery.');
    }

    if (job.weightKg > (req.user.carrierCapacityKg || 5)) {
      throw fail(400, 'TOO_HEAVY', 'That parcel is heavier than your carrier capacity.');
    }
    if (job.requiresInsulatedBag && !req.user.hasInsulatedBox) {
      throw fail(400, 'NEEDS_INSULATED_BOX', 'This parcel needs an insulated delivery box.');
    }

    const amount = toAmount(req.body.amount);
    if (!amount || amount <= 0 || amount > 10000) {
      throw fail(400, 'BAD_AMOUNT', 'Enter a bid between $0.01 and $10,000.');
    }

    if (await Bid.exists({ deliveryRequest: job._id, rider: req.user._id })) {
      throw fail(409, 'ALREADY_BID', 'You already bid on this delivery.');
    }

    const eta = Number(req.body.etaMinutes);
    const etaMinutes = Number.isFinite(eta) && eta >= 1 && eta <= 600 ? Math.round(eta) : undefined;

    const fee = fees().bid;
    const freeBidsUsed = req.user.totalBids || 0;
    const free = fee > 0 && freeBidsUsed < fees().freeBids;
    if (!free && fee > 0) {
      await wallet.debit(req.user._id, fee, 'bid_fee', {
        reference: String(job._id),
        description: `Bid fee for "${job.title}"`,
      });
    }

    let bid;
    try {
      bid = await Bid.create({
        deliveryRequest: job._id,
        rider: req.user._id,
        amount,
        etaMinutes,
        message: String(req.body.message || '').trim().slice(0, 400),
      });
    } catch (err) {
      if (!free && fee > 0) {
        await wallet.credit(req.user._id, fee, 'refund', {
          reference: String(job._id),
          description: 'Bid could not be saved',
        });
      }
      if (err.code === 11000) throw fail(409, 'ALREADY_BID', 'You already bid on this delivery.');
      throw err;
    }

    job.bidCount = (job.bidCount || 0) + 1;
    await job.save();
    await User.updateOne({ _id: req.user._id }, { $inc: { totalBids: 1 } });
    await bid.populate(
      'rider',
      'name rating ratingCount totalDeliveries vehicleType carrierCapacityKg hasInsulatedBox phone riderVerification.status riderVerification.profilePhoto riderVerification.bikePhoto riderVerification.vehicleRegistration riderVerification.bikeFeatures'
    );
    await notifyUsers([job.client], {
      type: 'new_bid',
      title: 'New rider offer',
      body: `${bid.rider.name} sent an offer for "${job.title}".`,
      url: `/bids/${job._id}`,
      data: { deliveryId: String(job._id), bidId: String(bid._id) },
    });

    const balance = await wallet.balanceOf(req.user._id);
    res.status(201).json({
      bid: bid.toPublic(),
      wallet: { balance },
      charging: { free, fee: free ? 0 : fee, freeBidsUsed: freeBidsUsed + 1, freeBids: fees().freeBids },
      delivery: { _id: job._id, bidCount: job.bidCount },
    });
  } catch (err) {
    next(err);
  }
});

router.put('/:id/bids/:bidId', auth('rider'), async (req, res, next) => {
  try {
    requireVerifiedRider(req.user);
    if (!req.user.isAvailable) {
      throw fail(409, 'RIDER_OFFLINE', 'Go online before updating an offer.');
    }
    const job = await DeliveryRequest.findById(req.params.id);
    if (!job) throw fail(404, 'NOT_FOUND', 'That delivery no longer exists.');
    await expireDeliveryIfNeeded(job);
    if (job.status !== 'bidding') {
      throw fail(409, 'BIDDING_CLOSED', 'This delivery is no longer accepting offer changes.');
    }

    const bid = await Bid.findOne({
      _id: req.params.bidId,
      deliveryRequest: job._id,
      rider: req.user._id,
      status: 'pending',
    });
    if (!bid) throw fail(404, 'NOT_FOUND', 'That offer can no longer be changed.');
    if (job.weightKg > (req.user.carrierCapacityKg || 5)) {
      throw fail(400, 'TOO_HEAVY', 'That parcel is heavier than your carrier capacity.');
    }
    if (job.requiresInsulatedBag && !req.user.hasInsulatedBox) {
      throw fail(400, 'NEEDS_INSULATED_BOX', 'This parcel needs an insulated delivery box.');
    }

    const amount = toAmount(req.body.amount);
    if (!amount || amount <= 0 || amount > 10000) {
      throw fail(400, 'BAD_AMOUNT', 'Enter an offer between $0.01 and $10,000.');
    }
    const eta = Number(req.body.etaMinutes);
    bid.amount = amount;
    bid.etaMinutes = Number.isFinite(eta) && eta >= 1 && eta <= 600 ? Math.round(eta) : undefined;
    bid.message = String(req.body.message || '').trim().slice(0, 400);
    bid.skipped = false;
    bid.presentedAt = null;
    bid.viewedCount = 0;
    bid.requeuedAt = null;
    await bid.save();
    await bid.populate(
      'rider',
      'name rating ratingCount totalDeliveries vehicleType carrierCapacityKg hasInsulatedBox phone riderVerification.status riderVerification.profilePhoto riderVerification.bikePhoto riderVerification.vehicleRegistration riderVerification.bikeFeatures'
    );

    res.json({
      bid: bid.toPublic(),
      charging: { fee: 0, revised: true },
      delivery: { _id: job._id, bidCount: job.bidCount },
    });
  } catch (err) {
    next(err);
  }
});

// Rider withdraws a pending bid (the fee is not refunded).
router.delete('/:id/bids/:bidId', auth('rider'), async (req, res, next) => {
  try {
    requireVerifiedRider(req.user);
    const bid = await Bid.findOneAndUpdate(
      {
        _id: req.params.bidId,
        deliveryRequest: req.params.id,
        rider: req.user._id,
        status: 'pending',
      },
      { $set: { status: 'withdrawn' } },
      { new: true }
    );
    if (!bid) throw fail(404, 'NOT_FOUND', 'That bid cannot be withdrawn.');

    await DeliveryRequest.updateOne(
      { _id: req.params.id, bidCount: { $gt: 0 } },
      { $inc: { bidCount: -1 } }
    );
    res.json({ bid: { _id: bid._id, status: bid.status } });
  } catch (err) {
    next(err);
  }
});

// Client reviews every bid on their delivery.
router.get('/:id/bids', auth('client', 'admin'), async (req, res, next) => {
  try {
    await expireBiddingRequests();
    const filter = req.user.role === 'admin' ? { _id: req.params.id } : { _id: req.params.id, client: req.user._id };
    const job = await DeliveryRequest.findOne(filter).populate('client', 'name rating phone');
    if (!job) throw fail(404, 'NOT_FOUND', 'That delivery no longer exists.');

    const bids = await Bid.find({ deliveryRequest: job._id })
      .populate({
        path: 'rider',
        select:
          'name rating ratingCount totalDeliveries vehicleType carrierCapacityKg hasInsulatedBox phone riderVerification.status riderVerification.profilePhoto riderVerification.bikePhoto riderVerification.vehicleRegistration riderVerification.bikeFeatures',
        match: req.user.role === 'client' ? { 'riderVerification.status': 'verified' } : {},
      })
      .sort({ amount: 1 });

    res.json({
      bids: bids.filter((bid) => bid.rider).map((bid) => bid.toPublic()),
      delivery: job.toPublic({ viewer: req.user }),
    });
  } catch (err) {
    next(err);
  }
});

// FIFO presentation queue for the client's 30-second rider carousel.
router.get('/:id/queue', auth('client'), async (req, res, next) => {
  try {
    await expireBiddingRequests();
    const job = await DeliveryRequest.findOne({ _id: req.params.id, client: req.user._id });
    if (!job) throw fail(404, 'NOT_FOUND', 'That delivery no longer exists.');

    const bids = await Bid.find({ deliveryRequest: job._id, status: 'pending' })
      .populate({
        path: 'rider',
        select:
          'name rating ratingCount totalDeliveries vehicleType carrierCapacityKg hasInsulatedBox phone riderVerification.status riderVerification.profilePhoto riderVerification.bikePhoto riderVerification.vehicleRegistration riderVerification.bikeFeatures',
        match: { 'riderVerification.status': 'verified' },
      })
      .sort({ requeuedAt: -1, createdAt: 1 });

    res.json({
      delivery: job.toPublic({ viewer: req.user }),
      bids: bids.filter((bid) => bid.rider).map((bid) => bid.toPublic()),
      slideSeconds: BID_SLIDE_SECONDS,
      cycleStartedAt: Date.now(),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/bids/:bidId/presented', auth('client'), async (req, res, next) => {
  try {
    await clientBid(req.params.id, req.params.bidId, req.user._id);
    const bid = await Bid.findByIdAndUpdate(
      req.params.bidId,
      { $max: { presentedAt: new Date() }, $inc: { viewedCount: 1 } },
      { new: true }
    );
    res.json({
      ok: true,
      bid: {
        _id: bid._id,
        presentedAt: bid.presentedAt,
        viewedCount: bid.viewedCount,
        skipped: Boolean(bid.skipped),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/bids/:bidId/skip', auth('client'), async (req, res, next) => {
  try {
    await clientBid(req.params.id, req.params.bidId, req.user._id);
    await Bid.updateOne({ _id: req.params.bidId }, { $set: { skipped: true } });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Client accepts a bid: conditional update makes the award race-safe.
router.post('/:id/bids/:bidId/accept', auth('client'), async (req, res, next) => {
  try {
    await expireBiddingRequests();
    const job = await DeliveryRequest.findOne({ _id: req.params.id, client: req.user._id });
    if (!job) throw fail(404, 'NOT_FOUND', 'That delivery no longer exists.');
    await expireDeliveryIfNeeded(job);
    if (job.status !== 'bidding') throw fail(409, 'LOCKED', 'This delivery is already assigned.');
    if (!isBiddingOpen(job)) throw fail(409, 'BIDDING_CLOSED', 'The bidding window has expired.');

    const bid = await Bid.findOne({
      _id: req.params.bidId,
      deliveryRequest: job._id,
      status: 'pending',
    }).populate(
      'rider',
      'role name rating ratingCount totalDeliveries vehicleType carrierCapacityKg hasInsulatedBox phone fleet fleetVehicle fleetStatus isBlocked riderVerification.status riderVerification.profilePhoto riderVerification.bikePhoto riderVerification.vehicleRegistration riderVerification.bikeFeatures'
    );
    if (!bid) throw fail(404, 'NOT_FOUND', 'That bid is no longer available.');
    if (
      !bid.rider ||
      bid.rider.isBlocked ||
      !isVerifiedRider(bid.rider) ||
      (bid.rider.fleet && bid.rider.fleetStatus !== 'active')
    ) {
      await Bid.updateOne({ _id: bid._id, status: 'pending' }, { $set: { status: 'withdrawn' } });
      throw fail(409, 'RIDER_UNAVAILABLE', 'That rider is no longer available. Choose another offer.');
    }
    const session = await mongoose.startSession();
    let otherBids = [];
    let awarded;
    try {
      await session.withTransaction(async () => {
        otherBids = await Bid.find({
          deliveryRequest: job._id,
          _id: { $ne: bid._id },
          status: 'pending',
        })
          .select('rider')
          .session(session);
        awarded = await DeliveryRequest.findOneAndUpdate(
          { _id: job._id, status: 'bidding', assignedRider: null },
          {
            $set: {
              status: 'assigned',
              assignedRider: bid.rider._id,
              assignedFleet: bid.rider.fleetStatus === 'active' ? bid.rider.fleet : null,
              assignedVehicle: bid.rider.fleetStatus === 'active' ? bid.rider.fleetVehicle : null,
              acceptedBid: bid._id,
              finalAmount: bid.amount,
              otpIssuedAt: new Date(),
            },
          },
          { new: true, session }
        );
        if (!awarded) throw fail(409, 'LOCKED', 'Another bid was accepted first.');

        const accepted = await Bid.findOneAndUpdate(
          { _id: bid._id, deliveryRequest: job._id, status: 'pending' },
          { $set: { status: 'accepted' } },
          { new: true, session }
        );
        if (!accepted) throw fail(409, 'BID_CHANGED', 'That offer is no longer available.');
        await Bid.updateMany(
          { deliveryRequest: job._id, _id: { $ne: bid._id }, status: 'pending' },
          { $set: { status: 'rejected' } },
          { session }
        );
      });
    } finally {
      await session.endSession();
    }

    const recipientIds = [bid.rider._id];
    if (awarded.assignedFleet) {
      const fleet = await Fleet.findById(awarded.assignedFleet).select('owner');
      if (fleet) recipientIds.push(fleet.owner);
    }
    await notifyUsers(recipientIds, {
      type: 'offer_accepted',
      title: 'Your offer was accepted',
      body: `The client accepted your offer for "${job.title}".`,
      url: `/rider/jobs/${job._id}`,
      data: { deliveryId: String(job._id) },
    });
    await notifyUsers(otherBids.map((item) => item.rider), {
      type: 'offer_not_selected',
      title: 'Delivery assigned',
      body: `The client selected another offer for "${job.title}".`,
      url: `/rider/jobs/${job._id}`,
      data: { deliveryId: String(job._id) },
    });

    await awarded.populate('client', 'name rating phone');
    await awarded.populate(
      'assignedRider',
      'name phone vehicleType rating totalDeliveries riderVerification.status riderVerification.profilePhoto riderVerification.vehicleRegistration riderVerification.bikeFeatures'
    );
    res.json({
      delivery: awarded.toPublic({ viewer: req.user }),
      bid: { ...bid.toPublic(), status: 'accepted' },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/bids/:bidId/reshow', auth('rider'), async (req, res, next) => {
  try {
    requireVerifiedRider(req.user);
    if (!req.user.isAvailable) throw fail(409, 'RIDER_OFFLINE', 'Go online before asking to be shown again.');

    const job = await DeliveryRequest.findById(req.params.id);
    if (!job) throw fail(404, 'NOT_FOUND', 'That delivery no longer exists.');
    await expireDeliveryIfNeeded(job);
    if (job.status !== 'bidding' || !isBiddingOpen(job)) {
      throw fail(409, 'BIDDING_CLOSED', 'This delivery is no longer taking offers.');
    }

    const eligibleBefore = new Date(Date.now() - BID_SLIDE_SECONDS * 1000);
    const bid = await Bid.findOneAndUpdate(
      {
        _id: req.params.bidId,
        deliveryRequest: job._id,
        rider: req.user._id,
        status: 'pending',
        skipped: { $ne: true },
        reshowCount: 0,
        viewedCount: { $gt: 0 },
        presentedAt: { $lte: eligibleBefore },
      },
      { $set: { reshowCount: 1, requeuedAt: new Date() } },
      { new: true }
    );
    if (!bid) {
      throw fail(409, 'RESHOW_UNAVAILABLE', 'Your offer has not had a full 30-second display, or it was already shown again.');
    }

    await notifyUsers([job.client], {
      type: 'bid_reshown',
      title: 'Rider is still available',
      body: `${req.user.name} would still like to deliver "${job.title}".`,
      url: `/bids/${job._id}`,
      data: { deliveryId: String(job._id), bidId: String(bid._id) },
    });
    res.json({ bid: bidView(bid), requeuedAt: bid.requeuedAt });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/cancel-assignment', auth('rider'), async (req, res, next) => {
  let session;
  let reopened;
  let restoredRiders = [];
  let assignedFleet = null;
  try {
    session = await mongoose.startSession();
    requireVerifiedRider(req.user);
    await session.withTransaction(async () => {
      const job = await DeliveryRequest.findOne({
        _id: req.params.id,
        assignedRider: req.user._id,
        status: 'assigned',
      }).session(session);
      if (!job) {
        throw fail(409, 'CANNOT_CANCEL_ASSIGNMENT', 'You can only cancel an accepted delivery before pickup.');
      }
      assignedFleet = job.assignedFleet || null;

      reopened = await DeliveryRequest.findOneAndUpdate(
        { _id: job._id, assignedRider: req.user._id, status: 'assigned' },
        {
          $set: {
            status: 'bidding',
            assignedRider: null,
            assignedFleet: null,
            assignedVehicle: null,
            acceptedBid: null,
            finalAmount: null,
            biddingEndsAt: new Date(Date.now() + BID_WINDOW_MS),
            otpIssuedAt: null,
            otpConfirmedAt: null,
            otpAttempts: 0,
            otpLockedUntil: null,
            lastRiderLocation: null,
            pickupPhoto: null,
            dropoffPhoto: null,
          },
          $unset: { expiredAt: 1 },
        },
        { new: true, session }
      );
      if (!reopened) throw fail(409, 'DELIVERY_CHANGED', 'This delivery changed. Refresh and try again.');

      const accepted = await Bid.findOneAndUpdate(
        {
          _id: job.acceptedBid,
          deliveryRequest: job._id,
          rider: req.user._id,
          status: 'accepted',
        },
        { $set: { status: 'withdrawn' } },
        { new: true, session }
      );
      if (!accepted) throw fail(409, 'BID_CHANGED', 'Your accepted bid could not be withdrawn.');

      const candidates = await Bid.find({
        deliveryRequest: job._id,
        status: 'rejected',
        skipped: { $ne: true },
      })
        .select('rider')
        .session(session);
      if (candidates.length) {
        await Bid.updateMany(
          {
            deliveryRequest: job._id,
            status: 'rejected',
            skipped: { $ne: true },
          },
          {
            $set: {
              status: 'pending',
              presentedAt: null,
              viewedCount: 0,
              requeuedAt: null,
            },
          },
          { session }
        );
      }
      restoredRiders = candidates.map((bid) => bid.rider);
      const bidCount = await Bid.countDocuments({
        deliveryRequest: job._id,
        status: 'pending',
      }).session(session);
      await DeliveryRequest.updateOne({ _id: job._id }, { $set: { bidCount } }, { session });
    });

    const fleet = assignedFleet ? await Fleet.findById(assignedFleet).select('owner') : null;
    await notifyUsers([reopened.client], {
      type: 'delivery_reopened',
      title: 'Delivery is taking offers again',
      body: `The rider cancelled before pickup. "${reopened.title}" is open for offers again.`,
      url: `/bids/${reopened._id}`,
      data: { deliveryId: String(reopened._id) },
    });
    await notifyUsers(
      [...restoredRiders, fleet?.owner].filter((id) => String(id || '') !== String(req.user._id)),
      {
        type: 'delivery_reopened',
        title: 'Delivery is taking offers again',
        body: `A delivery you bid on is open again after the assigned rider cancelled.`,
        url: `/rider/jobs/${reopened._id}`,
        data: { deliveryId: String(reopened._id) },
      }
    );
    await reopened.populate('client', 'name rating phone');
    res.json({ delivery: reopened.toPublic({ viewer: req.user }) });
  } catch (err) {
    next(err);
  } finally {
    if (session) await session.endSession();
  }
});

// Rider advances the delivery: assigned -> picked_up -> in_transit -> delivered (OTP).
router.post('/:id/status', auth('rider'), async (req, res, next) => {
  try {
    const next_ = String(req.body.status || '');
    if (!['picked_up', 'in_transit', 'delivered'].includes(next_)) {
      throw fail(400, 'BAD_STATUS', 'Riders can mark a parcel picked up, in transit or delivered.');
    }

    const job = await DeliveryRequest.findOne({ _id: req.params.id, assignedRider: req.user._id });
    if (!job) throw fail(404, 'NOT_FOUND', 'That delivery is not assigned to you.');

    if (next_ === 'picked_up' && job.status !== 'assigned') {
      throw fail(409, 'BAD_TRANSITION', 'This delivery is not ready for pickup.');
    }
    if (next_ === 'in_transit' && job.status !== 'picked_up') {
      throw fail(409, 'BAD_TRANSITION', 'This delivery is not ready to start.');
    }
    if (next_ === 'delivered' && job.status !== 'in_transit') {
      throw fail(409, 'BAD_TRANSITION', 'This delivery cannot be completed from its current state.');
    }

    if (next_ === 'delivered') {
      const now = new Date();
      if (job.otpLockedUntil && job.otpLockedUntil > now) {
        throw fail(429, 'OTP_LOCKED', 'Too many incorrect codes. Try again in a few minutes.');
      }
      if (!otp.verify(job._id, req.body.otp)) {
        const expiredLock = {
          $and: [
            { $ne: [{ $ifNull: ['$otpLockedUntil', null] }, null] },
            { $lte: ['$otpLockedUntil', now] },
          ],
        };
        const nextAttempts = {
          $add: [
            { $cond: [expiredLock, 0, { $ifNull: ['$otpAttempts', 0] }] },
            1,
          ],
        };
        const recorded = await DeliveryRequest.findOneAndUpdate(
          {
            _id: job._id,
            assignedRider: req.user._id,
            status: job.status,
            $or: [{ otpLockedUntil: null }, { otpLockedUntil: { $lte: now } }],
          },
          [
            { $set: { otpAttempts: nextAttempts } },
            {
              $set: {
                otpLockedUntil: {
                  $cond: [
                    { $gte: ['$otpAttempts', OTP_MAX_ATTEMPTS] },
                    new Date(now.getTime() + OTP_LOCK_MS),
                    { $cond: [expiredLock, null, '$otpLockedUntil'] },
                  ],
                },
              },
            },
          ],
          { new: true }
        );
        if (!recorded) {
          const current = await DeliveryRequest.findById(job._id).select('otpLockedUntil status');
          if (current?.otpLockedUntil > now) {
            throw fail(429, 'OTP_LOCKED', 'Too many incorrect codes. Try again in a few minutes.');
          }
          throw fail(409, 'DELIVERY_CHANGED', 'This delivery changed state. Refresh and try again.');
        }
        if (recorded.otpLockedUntil > now) {
          throw fail(429, 'OTP_LOCKED', 'Too many incorrect codes. Try again in a few minutes.');
        }
        throw fail(400, 'BAD_OTP', 'Enter the 4-digit handover code from the client.');
      }
      job.otpConfirmedAt = new Date();
      job.otpAttempts = 0;
      job.otpLockedUntil = undefined;
    }

    job.status = next_;

    let commission = 0;
    if (next_ === 'delivered') {
      job.lastRiderLocation = undefined;
      job.deliveredAt = new Date();
      const fare = round2(job.finalAmount || job.offeredAmount || 0);
      commission = round2(fare * fees().commissionRate);
      if (commission > 0) {
        await wallet.charge(req.user._id, commission, 'commission', {
          reference: String(job._id),
          description: `${Math.round(fees().commissionRate * 100)}% commission on "${job.title}"`,
        });
      }
      job.commissionCharged = commission;
      await User.updateOne({ _id: req.user._id }, { $inc: { totalDeliveries: 1 } });
    }
    await job.save();
    await job.populate('client', 'name rating phone');

    const fleet = job.assignedFleet ? await Fleet.findById(job.assignedFleet).select('owner') : null;
    await notifyUsers([job.client, fleet?.owner], {
      type: 'delivery_status',
      title: `Delivery ${next_.replace('_', ' ')}`,
      body: `"${job.title}" is now ${next_.replace('_', ' ')}.`,
      url: `/deliveries/${job._id}`,
      data: { deliveryId: String(job._id), status: next_ },
    });

    const balance = await wallet.balanceOf(req.user._id);
    res.json({
      delivery: job.toPublic({ unlocked: true, viewer: req.user }),
      wallet: { balance },
      charging: { commission },
    });
  } catch (err) {
    next(err);
  }
});

// Live tracking: the assigned rider pings while on the job.
router.post('/:id/location', auth('rider'), async (req, res, next) => {
  try {
    const point = parsePoint(req.body);
    if (!point) throw fail(400, 'BAD_COORDINATES', 'That location could not be read.');
    const accuracyMeters =
      req.body.accuracyMeters === undefined ? null : Number(req.body.accuracyMeters);
    if (
      accuracyMeters !== null &&
      (!Number.isFinite(accuracyMeters) || accuracyMeters < 0 || accuracyMeters > 100000)
    ) {
      throw fail(400, 'BAD_ACCURACY', 'That GPS accuracy value could not be read.');
    }

    const job = await DeliveryRequest.findOne({ _id: req.params.id, assignedRider: req.user._id });
    if (!job) throw fail(404, 'NOT_FOUND', 'That delivery is not assigned to you.');
    if (!['assigned', 'picked_up', 'in_transit'].includes(job.status)) {
      throw fail(409, 'CLOSED', 'Tracking has ended for this delivery.');
    }

    const at = new Date();
    job.lastRiderLocation = { coordinates: point, accuracyMeters, at };
    await job.save();

    res.json({ tracking: { lat: point[1], lng: point[0], accuracyMeters, at } });
  } catch (err) {
    next(err);
  }
});

// Proof photos at pickup and drop-off.
router.post('/:id/photos', auth(), async (req, res, next) => {
  try {
    const kind = String(req.body.kind || '');
    if (!['pickup', 'dropoff'].includes(kind)) {
      throw fail(400, 'BAD_KIND', 'Photo must be a pickup or dropoff proof.');
    }

    const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
      String(req.body.dataUrl || '')
    );
    if (!match) throw fail(400, 'BAD_PHOTO', 'Capture the photo again in JPEG, PNG or WebP.');
    const bytes = Math.floor((match[2].length * 3) / 4);
    if (bytes > MAX_PHOTO_BYTES) {
      throw fail(413, 'PHOTO_TOO_LARGE', 'That photo is too large — retake it at a lower quality.');
    }

    const job = await DeliveryRequest.findById(req.params.id);
    if (!job) throw fail(404, 'NOT_FOUND', 'That delivery no longer exists.');

    const isOwner = String(job.client) === String(req.user._id);
    const isAssigned = String(job.assignedRider || '') === String(req.user._id);
    if (!isOwner && !isAssigned && req.user.role !== 'admin') {
      throw fail(403, 'FORBIDDEN', 'Only the client or assigned rider can add proof photos.');
    }
    if (['cancelled'].includes(job.status)) throw fail(409, 'CLOSED', 'This delivery was cancelled.');

    const media = await Media.create({
      owner: req.user._id,
      delivery: job._id,
      kind,
      mime: match[1],
      bytes,
      data: match[2],
    });

    job[kind === 'pickup' ? 'pickupPhoto' : 'dropoffPhoto'] = media._id;
    await job.save();
    await job.populate('client', 'name rating phone');
    await job.populate('assignedRider', 'name phone vehicleType rating totalDeliveries');

    res.status(201).json({
      photo: { _id: media._id, kind, bytes },
      delivery: job.toPublic({ unlocked: true, viewer: req.user }),
    });
  } catch (err) {
    next(err);
  }
});

// Two-way rating once the delivery is done: the client rates the rider, the rider rates the client.
router.post('/:id/rate', auth('client', 'rider'), async (req, res, next) => {
  try {
    const score = Number(req.body.score ?? req.body.stars);
    if (!Number.isInteger(score) || score < 1 || score > 5) {
      throw fail(400, 'BAD_SCORE', 'Pick a rating from 1 to 5 stars.');
    }

    const isRider = req.user.role === 'rider';
    const job = await DeliveryRequest.findOne({
      _id: req.params.id,
      ...(isRider ? { assignedRider: req.user._id } : { client: req.user._id }),
    });
    if (!job) throw fail(404, 'NOT_FOUND', 'That delivery no longer exists.');
    if (job.status !== 'delivered') throw fail(409, 'NOT_DELIVERED', 'You can rate once the delivery is complete.');

    const field = isRider ? 'clientRating' : 'rating';
    if (job[field]?.score) throw fail(409, 'ALREADY_RATED', 'You already rated this delivery.');

    const comment = String(req.body.comment || '').trim().slice(0, 300);
    job[field] = { score, comment, ratedAt: new Date() };
    await job.save();

    const targetId = isRider ? job.client : job.assignedRider;
    if (targetId) {
      const target = await User.findById(targetId).select('rating ratingCount');
      if (target) {
        const count = (target.ratingCount || 0) + 1;
        target.rating =
          Math.round((((target.rating ?? 5) * (target.ratingCount || 0) + score) / count) * 100) / 100;
        target.ratingCount = count;
        await target.save();
      }
    }

    res.json({ delivery: job.toPublic({ viewer: req.user }) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
