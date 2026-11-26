const express = require('express');
const DeliveryRequest = require('../models/DeliveryRequest');
const Bid = require('../models/Bid');
const User = require('../models/User');
const Unlock = require('../models/Unlock');
const wallet = require('../services/wallet');
const geo = require('../services/geo');
const { fees } = require('../config/fees');
const { auth } = require('../middleware/auth');
const { toAmount } = require('../services/money');

const router = express.Router();

const fail = (status, code, message) => {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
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
  if (address.length < 5) throw fail(400, 'BAD_ADDRESS', `Enter the ${label} address.`);
  if (!coordinates) {
    throw fail(400, 'BAD_COORDINATES', `Pick the ${label} address from the search results so riders can see it on the map.`);
  }
  return {
    address,
    coordinates,
    contactName: String(value?.contactName || '').trim() || undefined,
    contactPhone: String(value?.contactPhone || '').trim() || undefined,
  };
};

const bidView = (bid) => (bid ? { _id: bid._id, amount: bid.amount, status: bid.status } : null);

/** Riders only see exact addresses after spending an unlock. */
const unlockedFor = async (riderId, deliveryIds) => {
  if (!riderId || !deliveryIds.length) return new Set();
  const rows = await Unlock.find({ rider: riderId, deliveryRequest: { $in: deliveryIds } }).select(
    'deliveryRequest'
  );
  return new Set(rows.map((row) => String(row.deliveryRequest)));
};

// Post a delivery (clients).
router.post('/', auth('client'), async (req, res, next) => {
  try {
    const { title, description, weight, dimensions, pickup, dropoff, offeredAmount, biddingMinutes } =
      req.body || {};

    const cleanTitle = String(title || '').trim();
    if (cleanTitle.length < 3) throw fail(400, 'BAD_TITLE', 'Give the delivery a short title.');

    const from = parseStop(pickup, 'pickup');
    const to = parseStop(dropoff, 'dropoff');
    const window = Math.min(
      24 * 60,
      Math.max(5, Number(biddingMinutes) || fees().biddingWindowMinutes)
    );

    const delivery = await DeliveryRequest.create({
      client: req.user._id,
      title: cleanTitle,
      description: String(description || '').trim().slice(0, 1000),
      weight: String(weight || '').trim(),
      dimensions: String(dimensions || '').trim(),
      pickup: from,
      dropoff: to,
      distanceKm: geo.haversineKm(from.coordinates, to.coordinates),
      offeredAmount: toAmount(offeredAmount) || undefined,
      status: 'bidding',
      biddingEndsAt: new Date(Date.now() + window * 60000),
    });

    await delivery.populate('client', 'name rating phone');
    res.status(201).json({ delivery: delivery.toPublic({ viewer: req.user }) });
  } catch (err) {
    next(err);
  }
});

// Job feed: bidding jobs near the rider (or all live jobs without a location).
router.get('/nearby', auth('rider'), async (req, res, next) => {
  try {
    const point = parsePoint(req.query);
    const radius = Math.min(100, Math.max(1, Number(req.query.radiusKm) || fees().defaultRadiusKm));
    const live = { status: 'bidding', biddingEndsAt: { $gt: new Date() } };

    const query = point
      ? {
          ...live,
          'pickup.coordinates': {
            $near: { $geometry: { type: 'Point', coordinates: point }, $maxDistance: radius * 1000 },
          },
        }
      : live;

    const jobs = await DeliveryRequest.find(query)
      .populate('client', 'name rating phone')
      .sort(point ? undefined : { createdAt: -1 })
      .limit(60);

    const ids = jobs.map((job) => job._id);
    const [unlocked, myBids] = await Promise.all([
      unlockedFor(req.user._id, ids),
      Bid.find({ rider: req.user._id, deliveryRequest: { $in: ids } }).select(
        'deliveryRequest amount status'
      ),
    ]);
    const bidByJob = new Map(myBids.map((bid) => [String(bid.deliveryRequest), bid]));

    res.json({
      radiusKm: radius,
      located: Boolean(point),
      deliveries: jobs.map((job) => ({
        ...job.toPublic({ unlocked: unlocked.has(String(job._id)), viewer: req.user }),
        distanceFromRiderKm: point ? geo.haversineKm(point, job.pickup.coordinates) : null,
        myBid: bidView(bidByJob.get(String(job._id))),
      })),
    });
  } catch (err) {
    next(err);
  }
});

// My deliveries (client: posted; rider: bid on or assigned; admin: recent).
router.get('/', auth(), async (req, res, next) => {
  try {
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
        'deliveryRequest amount status'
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
    const job = await DeliveryRequest.findById(req.params.id)
      .populate('client', 'name rating phone')
      .populate('assignedRider', 'name phone vehicleType rating');
    if (!job) throw fail(404, 'NOT_FOUND', 'That delivery no longer exists.');

    const user = req.user;
    const isOwner = String(job.client?._id) === String(user._id);
    const isRider = user.role === 'rider';
    const isAssigned = job.assignedRider && String(job.assignedRider) === String(user._id);
    if (!isOwner && user.role !== 'admin' && !isRider) {
      throw fail(403, 'FORBIDDEN', 'You cannot view this delivery.');
    }
    if (isRider && job.status !== 'bidding' && !isAssigned) {
      throw fail(403, 'FORBIDDEN', 'Bidding has closed on this delivery.');
    }

    const unlocked = (await unlockedFor(isRider ? user._id : null, [job._id])).has(String(job._id));
    const myBid = isRider ? await Bid.findOne({ deliveryRequest: job._id, rider: user._id }) : null;

    res.json({ delivery: job.toPublic({ unlocked, viewer: user }), myBid: bidView(myBid) });
  } catch (err) {
    next(err);
  }
});

// Clients edit or cancel a delivery while it is still taking bids.
router.patch('/:id', auth('client'), async (req, res, next) => {
  try {
    const job = await DeliveryRequest.findOne({ _id: req.params.id, client: req.user._id });
    if (!job) throw fail(404, 'NOT_FOUND', 'That delivery no longer exists.');
    if (job.status !== 'bidding') {
      throw fail(409, 'LOCKED', 'Only deliveries still taking bids can be changed.');
    }

    if (req.body.status === 'cancelled') {
      job.status = 'cancelled';
      job.cancelledAt = new Date();
      await job.save();
      await Bid.updateMany(
        { deliveryRequest: job._id, status: 'pending' },
        { $set: { status: 'rejected' } }
      );
    }

    await job.populate('client', 'name rating phone');
    res.json({ delivery: job.toPublic({ viewer: req.user }) });
  } catch (err) {
    next(err);
  }
});

// Pay to reveal the exact addresses and contact numbers.
router.post('/:id/unlock', auth('rider'), async (req, res, next) => {
  try {
    const job = await DeliveryRequest.findById(req.params.id).populate('client', 'name rating phone');
    if (!job) throw fail(404, 'NOT_FOUND', 'That delivery no longer exists.');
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

// Place a bid. The rider pays the bid fee first; a failed bid is refunded.
router.post('/:id/bids', auth('rider'), async (req, res, next) => {
  try {
    const job = await DeliveryRequest.findById(req.params.id);
    if (!job) throw fail(404, 'NOT_FOUND', 'That delivery no longer exists.');
    if (job.status !== 'bidding' || job.biddingEndsAt <= new Date()) {
      throw fail(409, 'BIDDING_CLOSED', 'Bidding has closed on this delivery.');
    }

    const amount = toAmount(req.body.amount);
    if (!amount || amount <= 0 || amount > 10000) {
      throw fail(400, 'BAD_AMOUNT', 'Enter a bid between $0.01 and $10,000.');
    }

    if (await Bid.exists({ deliveryRequest: job._id, rider: req.user._id })) {
      throw fail(409, 'ALREADY_BID', 'You already bid on this delivery.');
    }

    const fee = fees().bid;
    if (fee > 0) {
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
        message: String(req.body.message || '').trim().slice(0, 400),
      });
    } catch (err) {
      if (fee > 0) {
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
    await bid.populate('rider', 'name rating totalDeliveries vehicleType phone');

    const balance = await wallet.balanceOf(req.user._id);
    res.status(201).json({
      bid: bid.toPublic(),
      wallet: { balance },
      delivery: { _id: job._id, bidCount: job.bidCount },
    });
  } catch (err) {
    next(err);
  }
});

// Rider withdraws a pending bid (the fee is not refunded).
router.delete('/:id/bids/:bidId', auth('rider'), async (req, res, next) => {
  try {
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
    const filter = req.user.role === 'admin' ? { _id: req.params.id } : { _id: req.params.id, client: req.user._id };
    const job = await DeliveryRequest.findOne(filter).populate('client', 'name rating phone');
    if (!job) throw fail(404, 'NOT_FOUND', 'That delivery no longer exists.');

    const bids = await Bid.find({ deliveryRequest: job._id })
      .populate('rider', 'name rating totalDeliveries vehicleType phone')
      .sort({ amount: 1 });

    res.json({ bids: bids.map((bid) => bid.toPublic()), delivery: job.toPublic({ viewer: req.user }) });
  } catch (err) {
    next(err);
  }
});

// Client accepts a bid: conditional update makes the award race-safe.
router.post('/:id/bids/:bidId/accept', auth('client'), async (req, res, next) => {
  try {
    const job = await DeliveryRequest.findOne({ _id: req.params.id, client: req.user._id });
    if (!job) throw fail(404, 'NOT_FOUND', 'That delivery no longer exists.');
    if (job.status !== 'bidding') throw fail(409, 'LOCKED', 'This delivery is already assigned.');

    const bid = await Bid.findOne({
      _id: req.params.bidId,
      deliveryRequest: job._id,
      status: 'pending',
    }).populate('rider', 'name rating totalDeliveries vehicleType phone');
    if (!bid) throw fail(404, 'NOT_FOUND', 'That bid is no longer available.');

    const awarded = await DeliveryRequest.findOneAndUpdate(
      { _id: job._id, status: 'bidding', assignedRider: null },
      { $set: { status: 'assigned', assignedRider: bid.rider._id, acceptedBid: bid._id } },
      { new: true }
    );
    if (!awarded) throw fail(409, 'LOCKED', 'Another bid was accepted first.');

    await Bid.updateOne({ _id: bid._id }, { $set: { status: 'accepted' } });
    await Bid.updateMany(
      { deliveryRequest: job._id, _id: { $ne: bid._id }, status: 'pending' },
      { $set: { status: 'rejected' } }
    );

    await awarded.populate('client', 'name rating phone');
    await awarded.populate('assignedRider', 'name phone vehicleType rating');
    res.json({
      delivery: awarded.toPublic({ viewer: req.user }),
      bid: { ...bid.toPublic(), status: 'accepted' },
    });
  } catch (err) {
    next(err);
  }
});

// Rider advances the delivery: assigned -> in_transit -> delivered.
router.post('/:id/status', auth('rider'), async (req, res, next) => {
  try {
    const next_ = String(req.body.status || '');
    if (!['in_transit', 'delivered'].includes(next_)) {
      throw fail(400, 'BAD_STATUS', 'Riders can mark a delivery in transit or delivered.');
    }

    const job = await DeliveryRequest.findOne({ _id: req.params.id, assignedRider: req.user._id });
    if (!job) throw fail(404, 'NOT_FOUND', 'That delivery is not assigned to you.');

    if (next_ === 'in_transit' && job.status !== 'assigned') {
      throw fail(409, 'BAD_TRANSITION', 'This delivery is not ready to start.');
    }
    if (next_ === 'delivered' && !['in_transit', 'assigned'].includes(job.status)) {
      throw fail(409, 'BAD_TRANSITION', 'This delivery cannot be completed from its current state.');
    }

    job.status = next_;
    if (next_ === 'delivered') {
      job.deliveredAt = new Date();
      await User.updateOne({ _id: req.user._id }, { $inc: { totalDeliveries: 1 } });
    }
    await job.save();
    await job.populate('client', 'name rating phone');

    res.json({ delivery: job.toPublic({ unlocked: true, viewer: req.user }) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
