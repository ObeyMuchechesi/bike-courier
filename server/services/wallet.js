const Wallet = require('../models/Wallet');
const WalletTransaction = require('../models/WalletTransaction');
const { round2 } = require('./money');

const httpError = (status, code, message) => {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
};

const currencyOf = () => process.env.CURRENCY || 'USD';

const ensureWallet = async (userId) =>
  Wallet.findOneAndUpdate(
    { user: userId },
    { $setOnInsert: { balance: 0, currency: currencyOf() } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

/**
 * Atomic debit. The $gte guard means concurrent requests can never take the
 * balance below zero; rounding happens inside the update so the stored value
 * never drifts by floating point cents.
 */
const debit = async (userId, amount, type, { reference, description, provider = 'system' } = {}) => {
  const value = round2(amount);
  await ensureWallet(userId);
  if (value <= 0) return ensureWallet(userId);

  const wallet = await Wallet.findOneAndUpdate(
    { user: userId, balance: { $gte: value } },
    [
      {
        $set: {
          balance: { $round: [{ $subtract: ['$balance', value] }, 2] },
          updatedAt: '$$NOW',
        },
      },
    ],
    { new: true }
  );

  if (!wallet) {
    throw httpError(402, 'INSUFFICIENT_BALANCE', 'Your wallet balance is too low. Top up to continue.');
  }

  await WalletTransaction.create({
    wallet: wallet._id,
    user: userId,
    amount: -value,
    type,
    balanceAfter: wallet.balance,
    reference,
    description,
    provider,
  });

  return wallet;
};

const credit = async (userId, amount, type, { reference, description, provider = 'system' } = {}) => {
  const value = round2(amount);
  if (!(value > 0)) return ensureWallet(userId);

  const wallet = await Wallet.findOneAndUpdate(
    { user: userId },
    [
      {
        $set: {
          balance: { $round: [{ $add: [{ $ifNull: ['$balance', 0] }, value] }, 2] },
          currency: { $ifNull: ['$currency', currencyOf()] },
          updatedAt: '$$NOW',
        },
      },
    ],
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  await WalletTransaction.create({
    wallet: wallet._id,
    user: userId,
    amount: value,
    type,
    balanceAfter: wallet.balance,
    reference,
    description,
    provider,
  });

  return wallet;
};

const balanceOf = async (userId) => {
  const wallet = await ensureWallet(userId);
  return wallet.balance;
};

/**
 * Platform charges that may take the balance below zero (e.g. the commission on
 * a completed delivery). Ordinary purchases must use debit(), which refuses.
 */
const charge = async (userId, amount, type, { reference, description, provider = 'system' } = {}) => {
  const value = round2(amount);
  if (!(value > 0)) return ensureWallet(userId);

  const wallet = await Wallet.findOneAndUpdate(
    { user: userId },
    [
      {
        $set: {
          balance: { $round: [{ $subtract: [{ $ifNull: ['$balance', 0] }, value] }, 2] },
          currency: { $ifNull: ['$currency', currencyOf()] },
          updatedAt: '$$NOW',
        },
      },
    ],
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  await WalletTransaction.create({
    wallet: wallet._id,
    user: userId,
    amount: -value,
    type,
    balanceAfter: wallet.balance,
    reference,
    description,
    provider,
  });

  return wallet;
};

const history = async (userId, limit = 100) =>
  WalletTransaction.find({ user: userId }).sort({ createdAt: -1 }).limit(limit);

module.exports = { ensureWallet, debit, charge, credit, balanceOf, history, httpError };
