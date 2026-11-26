const express = require('express');
const Payment = require('../models/Payment');
const DeliveryRequest = require('../models/DeliveryRequest');
const wallet = require('../services/wallet');
const payments = require('../services/payments');
const paynow = require('../services/paynow');
const { fees } = require('../config/fees');
const { auth } = require('../middleware/auth');
const { round2 } = require('../services/money');

const router = express.Router();

const summarise = (rows) => {
  const gross = rows.reduce((sum, row) => sum + (row.finalAmount ?? row.offeredAmount ?? 0), 0);
  const commission = rows.reduce((sum, row) => sum + (row.commissionCharged || 0), 0);
  return {
    trips: rows.length,
    gross: round2(gross),
    commission: round2(commission),
    earnings: round2(
      rows.reduce(
        (sum, row) => sum + Math.max(0, (row.finalAmount ?? row.offeredAmount ?? 0) - (row.commissionCharged || 0)),
        0
      )
    ),
  };
};

// Rider earnings: money made from completed deliveries, separate from the fee wallet.
router.get('/summary', auth('rider'), async (req, res, next) => {
  try {
    const dayStart = new Date();
    dayStart.setHours(0, 0, 0, 0);
    const weekStart = new Date(dayStart);
    weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));

    const [delivered, account, transactions] = await Promise.all([
      DeliveryRequest.find({
        assignedRider: req.user._id,
        status: 'delivered',
        deliveredAt: { $gte: weekStart },
      })
        .select('title finalAmount offeredAmount commissionCharged deliveredAt')
        .sort({ deliveredAt: -1 }),
      wallet.ensureWallet(req.user._id),
      wallet.history(req.user._id, 12),
    ]);

    const today = delivered.filter((row) => row.deliveredAt >= dayStart);

    res.json({
      wallet: { balance: account.balance, currency: account.currency },
      today: summarise(today),
      week: summarise(delivered),
      recent: delivered.slice(0, 6).map((row) => ({
        _id: row._id,
        title: row.title,
        amount: round2((row.finalAmount ?? row.offeredAmount ?? 0) - (row.commissionCharged || 0)),
        commission: row.commissionCharged || 0,
        deliveredAt: row.deliveredAt,
      })),
      transactions: transactions.map((tx) => tx.toPublic()),
      fees: fees(),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/', auth(), async (req, res, next) => {
  try {
    const [account, transactions] = await Promise.all([
      wallet.ensureWallet(req.user._id),
      wallet.history(req.user._id),
    ]);
    res.json({
      wallet: { balance: account.balance, currency: account.currency },
      transactions: transactions.map((tx) => tx.toPublic()),
      fees: fees(),
      payments: {
        paynow: paynow.isConfigured(),
        min: payments.MIN_TOPUP,
        max: payments.MAX_TOPUP,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/topup', auth('rider'), async (req, res, next) => {
  try {
    const { amount, method, phone } = req.body || {};
    const result = await payments.createTopup({ user: req.user, amount, method, phone });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/payments', auth('rider'), async (req, res, next) => {
  try {
    const rows = await Payment.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(15);
    const refreshed = await Promise.all(
      rows.filter((row) => row.status === 'pending').map((row) => payments.refreshPayment(row))
    );
    const byId = new Map(refreshed.map((row) => [String(row._id), row]));

    res.json({
      payments: rows.map((row) => (byId.get(String(row._id)) || row).toPublic()),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/payments/:reference', auth('rider'), async (req, res, next) => {
  try {
    const payment = await Payment.findOne({ reference: req.params.reference, user: req.user._id });
    if (!payment) {
      const error = new Error('That payment was not found.');
      error.status = 404;
      error.code = 'NOT_FOUND';
      throw error;
    }

    const fresh = await payments.refreshPayment(payment);
    const account = await wallet.ensureWallet(req.user._id);
    res.json({
      payment: fresh.toPublic(),
      wallet: { balance: account.balance, currency: account.currency },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
