const express = require('express');
const User = require('../models/User');
const DeliveryRequest = require('../models/DeliveryRequest');
const Wallet = require('../models/Wallet');
const WalletTransaction = require('../models/WalletTransaction');
const Bid = require('../models/Bid');
const wallet = require('../services/wallet');
const marketplacePricing = require('../services/marketplacePricing');
const { notifyUsers } = require('../services/notifications');
const Fleet = require('../models/Fleet');
const SafetyEvent = require('../models/SafetyEvent');
const AuthSession = require('../models/AuthSession');
const NotificationSubscription = require('../models/NotificationSubscription');
const Media = require('../models/Media');
const FleetVehicle = require('../models/FleetVehicle');
const { auth } = require('../middleware/auth');
const { toAmount } = require('../services/money');

const router = express.Router();

router.use(auth('admin', 'superadmin'));

router.get('/overview', auth('superadmin'), async (req, res, next) => {
  try {
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const [
      clients,
      riders,
      fleetOwners,
      activeRiders,
      fleets,
      deliveries,
      recentDeliveries,
      recentUsers,
      recentTransactions,
      openSos,
      revenueRows,
      weeklyUsers,
      weeklyDeliveries,
      bids,
      walletRows,
    ] = await Promise.all([
      User.countDocuments({ role: 'client' }),
      User.countDocuments({ role: 'rider' }),
      User.countDocuments({ role: 'fleet_owner' }),
      User.countDocuments({
        role: 'rider',
        isAvailable: true,
        isBlocked: false,
        'riderVerification.status': 'verified',
      }),
      Fleet.countDocuments({}),
      DeliveryRequest.aggregate([
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 },
            grossFare: {
              $sum: {
                $cond: [{ $eq: ['$status', 'delivered'] }, { $ifNull: ['$finalAmount', 0] }, 0],
              },
            },
          },
        },
      ]),
      DeliveryRequest.find({})
        .populate('client', 'name')
        .populate('assignedRider', 'name')
        .sort({ updatedAt: -1 })
        .limit(10)
        .select('title status finalAmount createdAt updatedAt'),
      User.find({ role: { $in: ['client', 'rider', 'fleet_owner'] } })
        .sort({ createdAt: -1 })
        .limit(8)
        .select('name email role createdAt isBlocked'),
      WalletTransaction.find({})
        .sort({ createdAt: -1 })
        .limit(8)
        .populate('user', 'name email role')
        .select('amount type description createdAt user'),
      SafetyEvent.countDocuments({ status: 'open' }),
      WalletTransaction.aggregate([
        { $match: { type: { $in: ['bid_fee', 'unlock_fee', 'commission'] } } },
        { $group: { _id: null, total: { $sum: { $multiply: ['$amount', -1] } } } },
      ]),
      User.countDocuments({ createdAt: { $gte: since } }),
      DeliveryRequest.countDocuments({ createdAt: { $gte: since } }),
      Bid.countDocuments({}),
      Wallet.aggregate([{ $group: { _id: null, total: { $sum: '$balance' } } }]),
    ]);

    const statusCounts = Object.fromEntries(deliveries.map((row) => [row._id, row.count]));
    res.json({
      kpis: {
        clients,
        riders,
        fleetOwners,
        activeRiders,
        fleets,
        deliveries: Object.values(statusCounts).reduce((sum, count) => sum + count, 0),
        openDeliveries: statusCounts.bidding || 0,
        activeDeliveries:
          (statusCounts.assigned || 0) + (statusCounts.picked_up || 0) + (statusCounts.in_transit || 0),
        completedDeliveries: statusCounts.delivered || 0,
        cancelledDeliveries: statusCounts.cancelled || 0,
        grossDeliveredFare: deliveries.find((row) => row._id === 'delivered')?.grossFare || 0,
        feeRevenue: revenueRows[0]?.total || 0,
        bids,
        walletFloat: walletRows[0]?.total || 0,
        openSos,
        newUsers7d: weeklyUsers,
        newDeliveries7d: weeklyDeliveries,
      },
      recentDeliveries: recentDeliveries.map((job) => ({
        _id: job._id,
        title: job.title,
        status: job.status,
        finalAmount: job.finalAmount ?? null,
        createdAt: job.createdAt,
        updatedAt: job.updatedAt,
        clientName: job.client?.name || 'Client',
        riderName: job.assignedRider?.name || null,
      })),
      recentUsers: recentUsers.map((user) => ({
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        isBlocked: user.isBlocked,
        createdAt: user.createdAt,
      })),
      recentTransactions: recentTransactions.map((transaction) => ({
        _id: transaction._id,
        amount: transaction.amount,
        type: transaction.type,
        description: transaction.description,
        createdAt: transaction.createdAt,
        userName: transaction.user?.name || 'Account',
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/stats', async (req, res, next) => {
  try {
    const [clients, riders, deliveries, openJobs, bids, feeRows, wallets] = await Promise.all([
      User.countDocuments({ role: 'client' }),
      User.countDocuments({ role: 'rider' }),
      DeliveryRequest.countDocuments({}),
      DeliveryRequest.countDocuments({ status: 'bidding' }),
      Bid.countDocuments({}),
      WalletTransaction.aggregate([
        { $match: { type: { $in: ['bid_fee', 'unlock_fee', 'commission'] } } },
        { $group: { _id: null, total: { $sum: { $multiply: ['$amount', -1] } } } },
      ]),
      Wallet.aggregate([{ $group: { _id: null, total: { $sum: '$balance' } } }]),
    ]);

    res.json({
      clients,
      riders,
      deliveries,
      openJobs,
      bids,
      feeRevenue: Math.round((feeRows[0]?.total || 0) * 100) / 100,
      walletFloat: Math.round((wallets[0]?.total || 0) * 100) / 100,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/pricing', async (req, res, next) => {
  try {
    res.json({ pricing: await marketplacePricing.getPricing() });
  } catch (err) {
    next(err);
  }
});

router.put('/pricing', async (req, res, next) => {
  try {
    res.json({ pricing: await marketplacePricing.updatePricing(req.body) });
  } catch (err) {
    next(err);
  }
});

router.get('/users', async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.role) filter.role = req.query.role;
    if (req.user.role !== 'superadmin') {
      if (req.query.role === 'superadmin') {
        return res.status(403).json({ error: 'FORBIDDEN', message: 'Only the super administrator can view that account.' });
      }
      filter.role = filter.role ? filter.role : { $ne: 'superadmin' };
    }
    if (req.query.q) {
      const term = new RegExp(String(req.query.q).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ name: term }, { email: term }, { phone: term }];
    }

    const users = await User.find(filter).sort({ createdAt: -1 }).limit(100);
    const wallets = await Wallet.find({ user: { $in: users.map((user) => user._id) } });
    const balanceByUser = new Map(wallets.map((row) => [String(row.user), row.balance]));

    res.json({
      users: users.map((user) => ({
        ...user.toPublic(),
        balance: balanceByUser.get(String(user._id)) || 0,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/rider-verifications', async (req, res, next) => {
  try {
    const riders = await User.find({
      role: 'rider',
      'riderVerification.status': 'pending',
    })
      .select(
        'name email phone vehicleType riderVerification.vehicleRegistration riderVerification.idNumber riderVerification.bikeDetails riderVerification.bikeFeatures riderVerification.profilePhoto riderVerification.bikePhoto riderVerification.submittedAt'
      )
      .select('+riderVerification.idNumber')
      .populate('riderVerification.profilePhoto', '_id kind')
      .populate('riderVerification.bikePhoto', '_id kind')
      .sort({ 'riderVerification.submittedAt': 1 })
      .limit(100);

    res.json({
      riders: riders.map((rider) => ({
        _id: rider._id,
        name: rider.name,
        email: rider.email,
        phone: rider.phone || '',
        vehicleType: rider.vehicleType || null,
        idNumber: rider.riderVerification?.idNumber || '',
        vehicleRegistration: rider.riderVerification?.vehicleRegistration || '',
        bikeDetails: rider.riderVerification?.bikeDetails || '',
        bikeFeatures: rider.riderVerification?.bikeFeatures || [],
        profilePhoto: rider.riderVerification?.profilePhoto?._id || null,
        bikePhoto: rider.riderVerification?.bikePhoto?._id || null,
        submittedAt: rider.riderVerification?.submittedAt || null,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/rider-verifications/:id', async (req, res, next) => {
  try {
    const status = String(req.body.status || '');
    if (!['verified', 'rejected'].includes(status)) {
      return res.status(400).json({
        error: 'BAD_STATUS',
        message: 'Choose whether to verify or reject this rider.',
      });
    }

    const rider = await User.findOne({ _id: req.params.id, role: 'rider' }).select(
      '+riderVerification.idNumber'
    );
    if (!rider) return res.status(404).json({ error: 'NOT_FOUND', message: 'Rider not found.' });
    if (rider.riderVerification?.status !== 'pending') {
      return res.status(409).json({
        error: 'NOT_PENDING',
        message: 'This rider no longer has a pending verification request.',
      });
    }

    const rejectionReason = String(req.body.reason || '').trim();
    if (status === 'rejected' && rejectionReason.length < 3) {
      return res.status(400).json({
        error: 'REASON_REQUIRED',
        message: 'Enter a short reason so the rider knows what to correct.',
      });
    }

    if (status === 'verified') {
      const verification = rider.riderVerification;
      const managedVehicle =
        rider.fleet && rider.fleetVehicle && rider.fleetStatus === 'active'
          ? await FleetVehicle.findOne({
              _id: rider.fleetVehicle,
              fleet: rider.fleet,
              assignedRider: rider._id,
              isActive: true,
            }).select('registration vehicleType')
          : null;
      if (rider.fleet && rider.fleetVehicle && rider.fleetStatus === 'active' && !managedVehicle) {
        return res.status(409).json({
          error: 'FLEET_VEHICLE_UNAVAILABLE',
          message: 'The fleet-assigned bike is no longer active. Ask the rider to resubmit after reassignment.',
        });
      }
      const photoExists = await Media.exists({
        _id: verification.profilePhoto,
        owner: rider._id,
        kind: 'rider_photo',
        delivery: null,
      });
      if (
        !verification.idNumber ||
        !verification.profilePhoto ||
        !photoExists ||
        (managedVehicle
          ? managedVehicle.vehicleType !== 'bicycle' &&
            verification.vehicleRegistration !== managedVehicle.registration
          : rider.vehicleType !== 'bicycle' && !verification.vehicleRegistration)
      ) {
        return res.status(409).json({
          error: 'INCOMPLETE_VERIFICATION',
          message: 'The rider must provide an ID number, rider photo, and bike registration before approval.',
        });
      }
    } else {
      rider.isAvailable = false;
    }

    rider.riderVerification.status = status;
    rider.riderVerification.reviewedAt = new Date();
    rider.riderVerification.reviewedBy = req.user._id;
    rider.riderVerification.rejectionReason = status === 'rejected' ? rejectionReason : '';
    await rider.save();

    res.json({ user: rider.toPublic() });
  } catch (err) {
    next(err);
  }
});

router.patch('/users/:id', async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'NOT_FOUND', message: 'User not found.' });
    if (user.role === 'superadmin') {
      return res.status(403).json({ error: 'PROTECTED_ACCOUNT', message: 'The super-administrator account cannot be blocked here.' });
    }

    if (req.body.isBlocked !== undefined) {
      user.isBlocked = Boolean(req.body.isBlocked);
    }
    await user.save();
    if (user.isBlocked) {
      await Promise.all([
        AuthSession.updateMany({ user: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } }),
        NotificationSubscription.deleteMany({ user: user._id }),
      ]);
    }
    res.json({ user: user.toPublic() });
  } catch (err) {
    next(err);
  }
});

// Manual wallet adjustment (positive credits, negative debits).
router.post('/users/:id/credit', async (req, res, next) => {
  try {
    const amount = toAmount(req.body.amount);
    if (!amount) {
      return res.status(400).json({ error: 'BAD_AMOUNT', message: 'Enter an amount to adjust.' });
    }

    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'NOT_FOUND', message: 'User not found.' });

    const note = String(req.body.note || '').trim() || 'Adjusted by admin';
    const account =
      amount > 0
        ? await wallet.credit(user._id, amount, 'adjustment', {
            description: note,
            provider: 'admin',
            reference: String(req.user._id),
          })
        : await wallet.debit(user._id, Math.abs(amount), 'adjustment', {
            description: note,
            provider: 'admin',
            reference: String(req.user._id),
          });

    res.json({ wallet: { balance: account.balance, currency: account.currency } });
  } catch (err) {
    next(err);
  }
});

router.get('/deliveries', async (req, res, next) => {
  try {
    const filter = req.query.status ? { status: req.query.status } : {};
    const jobs = await DeliveryRequest.find(filter)
      .populate('client', 'name rating phone')
      .populate('assignedRider', 'name phone vehicleType')
      .sort({ createdAt: -1 })
      .limit(100);

    res.json({
      deliveries: jobs.map((job) => ({
        ...job.toPublic({ unlocked: true, viewer: req.user }),
        assignedRider: job.assignedRider
          ? {
              _id: job.assignedRider._id,
              name: job.assignedRider.name,
              phone: job.assignedRider.phone,
              vehicleType: job.assignedRider.vehicleType,
            }
          : null,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/deliveries/:id/cancel', async (req, res, next) => {
  try {
    const job = await DeliveryRequest.findById(req.params.id);
    if (!job) return res.status(404).json({ error: 'NOT_FOUND', message: 'Delivery not found.' });
    if (['delivered', 'cancelled'].includes(job.status)) {
      return res.status(409).json({ error: 'LOCKED', message: 'This delivery is already closed.' });
    }

    const pendingBids = await Bid.find({ deliveryRequest: job._id, status: 'pending' }).select('rider');
    job.status = 'cancelled';
    job.cancelledAt = new Date();
    await job.save();
    await Bid.updateMany({ deliveryRequest: job._id, status: 'pending' }, { $set: { status: 'rejected' } });
    await notifyUsers(pendingBids.map((bid) => bid.rider), {
      type: 'delivery_cancelled',
      title: 'Delivery cancelled',
      body: `Operations cancelled "${job.title}".`,
      url: `/rider/jobs/${job._id}`,
      data: { deliveryId: String(job._id) },
    });
    await job.populate('client', 'name rating phone');

    res.json({ delivery: job.toPublic({ unlocked: true, viewer: req.user }) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
