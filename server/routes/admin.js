const express = require('express');
const User = require('../models/User');
const DeliveryRequest = require('../models/DeliveryRequest');
const Wallet = require('../models/Wallet');
const WalletTransaction = require('../models/WalletTransaction');
const Bid = require('../models/Bid');
const wallet = require('../services/wallet');
const marketplacePricing = require('../services/marketplacePricing');
const { auth } = require('../middleware/auth');
const { toAmount } = require('../services/money');

const router = express.Router();

router.use(auth('admin'));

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

router.patch('/users/:id', async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'NOT_FOUND', message: 'User not found.' });

    if (req.body.isBlocked !== undefined) user.isBlocked = Boolean(req.body.isBlocked);
    await user.save();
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

    job.status = 'cancelled';
    job.cancelledAt = new Date();
    await job.save();
    await Bid.updateMany({ deliveryRequest: job._id, status: 'pending' }, { $set: { status: 'rejected' } });
    await job.populate('client', 'name rating phone');

    res.json({ delivery: job.toPublic({ unlocked: true, viewer: req.user }) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
