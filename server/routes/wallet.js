const express = require('express');
const Payment = require('../models/Payment');
const wallet = require('../services/wallet');
const payments = require('../services/payments');
const paynow = require('../services/paynow');
const { fees } = require('../config/fees');
const { auth } = require('../middleware/auth');

const router = express.Router();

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
